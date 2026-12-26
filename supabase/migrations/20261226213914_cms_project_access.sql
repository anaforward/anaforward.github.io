-- Only the private implementation runs as its owner. No direct table writes.
create function private.edit_project(operation text, target uuid, payload jsonb)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  working uuid;
  block jsonb;
  block_id_new uuid;
  block_position bigint;
begin
  if private.is_portfolio_admin() is not true then
    raise insufficient_privilege using message='Administrator MFA required';
  end if;
  if operation = 'publish' then
    perform private.publish_project(target);
  elsif operation = 'unpublish' then
    perform private.unpublish_project(target);
  elsif operation = 'save' then
    -- Replace the entire working document. Missing optional fields are cleared.
    if jsonb_typeof(payload) is distinct from 'object' or
      payload - array['title','category_id','cover_media_id','cover_alt','year',
        'short_description','client','credits','external_url','selected_for_work','tags','blocks'] <> '{}'
      or jsonb_typeof(payload->'blocks') is distinct from 'array'
      or jsonb_typeof(payload->'tags') is distinct from 'array' then
      raise exception 'Expected complete working document';
    end if;
    if target is null then
      insert into public.projects default values returning id into target;
    else
      perform 1 from public.projects where id=target for update;
      if not found then raise exception 'Unknown project'; end if;
    end if;

    insert into public.project_versions(project_id,kind,title,category_id,cover_media_id,
      cover_alt,year,short_description,client,credits,external_url,selected_for_work)
    values(target,'working',coalesce(payload->>'title',''),(payload->>'category_id')::uuid,
      (payload->>'cover_media_id')::uuid,coalesce(payload->>'cover_alt',''),
      (payload->>'year')::integer,payload->>'short_description',payload->>'client',
      payload->>'credits',payload->>'external_url',coalesce((payload->>'selected_for_work')::boolean,false))
    on conflict(project_id,kind) do update set
      title=excluded.title,category_id=excluded.category_id,cover_media_id=excluded.cover_media_id,
      cover_alt=excluded.cover_alt,year=excluded.year,short_description=excluded.short_description,
      client=excluded.client,credits=excluded.credits,external_url=excluded.external_url,
      selected_for_work=excluded.selected_for_work
    returning id into working;

    delete from public.version_tags where version_id=working;
    insert into public.version_tags(version_id,tag_id)
      select working,value::uuid from jsonb_array_elements_text(payload->'tags');
    delete from public.content_blocks where version_id=working;
    for block,block_position in select value,ordinality from
      jsonb_array_elements(payload->'blocks') with ordinality loop
      if jsonb_typeof(block->'images') is distinct from 'array'
        or block - array['type','rich_text','images'] <> '{}' then
        raise exception 'Invalid block';
      end if;
      insert into public.content_blocks(version_id,position,type,rich_text)
        values(working,block_position-1,block->>'type',nullif(block->'rich_text','null'::jsonb))
        returning id into block_id_new;
      insert into public.block_images(block_id,position,media_id,alt_text,decorative,caption,credits)
        select block_id_new,ordinality-1,(value->>'media_id')::uuid,coalesce(value->>'alt_text',''),
          coalesce((value->>'decorative')::boolean,false),value->>'caption',value->>'credits'
          from jsonb_array_elements(block->'images') with ordinality;
    end loop;
  else
    raise exception 'Unknown project operation';
  end if;
  return target;
end $$;

create function public.edit_project(operation text, target uuid, payload jsonb)
returns uuid language sql security invoker set search_path = '' as $$
  select private.edit_project(operation,target,payload);
$$;
revoke all on function private.edit_project(text,uuid,jsonb), public.edit_project(text,uuid,jsonb)
  from public, anon, authenticated, service_role;
grant execute on function private.edit_project(text,uuid,jsonb), public.edit_project(text,uuid,jsonb)
  to authenticated;

-- The caller's media RLS already handles all live references and admin MFA.
-- No INSERT, UPDATE or DELETE policy. Provision the private bucket via Storage API.
create policy portfolio_asset_read on storage.objects for select to anon,authenticated
  using (bucket_id='portfolio' and exists(
    select 1 from public.media m where m.object_path=storage.objects.name
  ));
