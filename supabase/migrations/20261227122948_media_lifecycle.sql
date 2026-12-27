-- Only the trusted media handler may reserve paths or commit validated metadata.
create function public.media_admin() returns boolean language sql stable security invoker
set search_path = '' as $$ select private.is_portfolio_admin() $$;
revoke all on function public.media_admin() from public, anon, service_role;
grant execute on function public.media_admin() to authenticated;

create table private.media_pending (
  id uuid primary key,
  path text not null unique,
  state text not null check (state in ('upload','remove')),
  created_at timestamptz not null default now()
);
alter table private.media_pending enable row level security;
revoke all on private.media_pending from public, anon, authenticated, service_role;

create function private.media_transition(action text, asset uuid, details jsonb)
returns text language plpgsql security definer set search_path = '' as $$
declare
  object_name text;
  mime text;
begin
  if action='reserve' then
    mime := details->>'mime';
    object_name := asset::text || case mime when 'image/jpeg' then '.jpg'
      when 'image/png' then '.png' when 'image/webp' then '.webp' end;
    if exists(select from public.media where id=asset or object_path=object_name)
      or exists(select from storage.objects where bucket_id='portfolio' and name=object_name) then
      raise exception 'Path unavailable';
    end if;
    insert into private.media_pending values(asset,object_name,'upload',now());
  elsif action='commit' then
    delete from private.media_pending where id=asset and state='upload' returning path into strict object_name;
    mime := details->>'mime';
    perform 1 from storage.objects o join storage.buckets b on b.id=o.bucket_id
      where b.id='portfolio' and b.public=false and o.name=object_name
      and o.metadata->>'mimetype'=mime and o.metadata->>'size'=details->>'size' for share of o,b;
    if not found then raise exception 'Stored object mismatch'; end if;
    insert into public.media(id,object_path,display_name,mime_type,byte_size,width,height)
      values(asset,object_name,details->>'name',mime,(details->>'size')::integer,
        (details->>'width')::integer,(details->>'height')::integer);
  elsif action='remove' then
    -- FK restrictions cover working/live versions, block images and site photos.
    -- Deleting the row first prevents new references racing the Storage request.
    delete from public.media where id=asset returning object_path into object_name;
    if found then
      insert into private.media_pending values(asset,object_name,'remove',now());
    else
      select path into object_name from private.media_pending where id=asset and state='remove';
    end if;
  elsif action='cancel' then
    -- A lost commit response must never delete a successfully registered upload.
    update private.media_pending set state='remove' where id=asset and state='upload'
      returning path into object_name;
  elsif action='done' then
    delete from private.media_pending where id=asset and state='remove'
      and not exists(select from storage.objects where bucket_id='portfolio' and name=path)
      returning path into object_name;
  else
    raise exception 'Invalid transition';
  end if;
  return object_name;
end $$;

create function public.media_transition(action text, asset uuid, details jsonb)
returns text language sql security invoker set search_path = '' as $$
  select private.media_transition(action,asset,details)
$$;
revoke all on function private.media_transition(text,uuid,jsonb), public.media_transition(text,uuid,jsonb)
  from public, anon, authenticated;
grant usage on schema private to service_role;
grant execute on function private.media_transition(text,uuid,jsonb), public.media_transition(text,uuid,jsonb)
  to service_role;
