-- Pending migration. Existing working/live rows remain in place.
-- Keep at most one recovery version. Statement-end uniqueness permits an atomic swap.
alter table public.project_versions
  drop constraint project_versions_kind_check,
  add constraint project_versions_kind_check check (kind in ('working','live','recovery')),
  drop constraint project_versions_project_id_kind_key,
  add constraint project_versions_project_id_kind_key unique(project_id,kind) deferrable initially immediate,
  add column revision uuid not null default gen_random_uuid();

-- A private copy has its own IDs, but shares references to the original assets.
-- Existing media and category foreign keys protect those references.
create function private.backup_draft(src public.project_versions) returns void
language plpgsql security invoker set search_path = '' as $$
declare
  backup uuid;
  b public.content_blocks;
  dest uuid;
begin
  delete from public.project_versions where project_id=src.project_id and kind='recovery';
  insert into public.project_versions(project_id,kind,title,category_id,cover_media_id,cover_alt,
    year,short_description,client,credits,external_url,selected_for_work)
  values(src.project_id,'recovery',src.title,src.category_id,src.cover_media_id,src.cover_alt,
    src.year,src.short_description,src.client,src.credits,src.external_url,src.selected_for_work)
  returning id into backup;
  insert into public.version_tags(version_id,tag_id)
    select backup,tag_id from public.version_tags where version_id=src.id;
  for b in select * from public.content_blocks where version_id=src.id loop
    insert into public.content_blocks(version_id,position,type,rich_text)
      values(backup,b.position,b.type,b.rich_text) returning id into dest;
    insert into public.block_images(block_id,position,media_id,alt_text,decorative,caption,credits)
      select dest,position,media_id,alt_text,decorative,caption,credits
      from public.block_images where block_id=b.id;
  end loop;
end $$;

-- Compare actual draft content, ignoring timestamps, to preserve recovery on no-op saves.
create function private.draft_content(v uuid) returns jsonb
language sql stable security invoker set search_path = '' as $$
  select jsonb_build_object(
    'fields',to_jsonb(p)-'updated_at'-'revision',
    'tags',(select jsonb_agg(tag_id order by tag_id) from public.version_tags where version_id=v),
    'blocks',(select jsonb_agg(to_jsonb(b) || jsonb_build_object('images',
      (select jsonb_agg(i order by i.position) from public.block_images i where i.block_id=b.id))
      order by b.position) from public.content_blocks b where b.version_id=v))
  from public.project_versions p where p.id=v
$$;

-- Each change names a single item. Omitted values stay as they were.
create function private.patch_draft(v uuid, change jsonb) returns void
language plpgsql security invoker set search_path = '' as $$
declare
  op text := change->>'op';
  item uuid := (change->>'id')::uuid;
  fields jsonb := change->'fields';
  row_data public.project_versions;
  parent uuid;
  img jsonb;
  pos integer;
begin
  if jsonb_typeof(change) is distinct from 'object' or
     change - array['op','id','fields'] <> '{}' then raise exception 'Invalid change'; end if;
  if op in ('remove_block','remove_image','remove_tag','add_tag') then
    if item is null or change ? 'fields' then raise exception 'Expected only an item ID'; end if;
    if op='remove_block' then
      delete from public.content_blocks where id=item and version_id=v;
    elsif op='remove_image' then
      delete from public.block_images i using public.content_blocks b
        where i.id=item and b.id=i.block_id and b.version_id=v;
    elsif op='remove_tag' then
      delete from public.version_tags where version_id=v and tag_id=item;
    else
      insert into public.version_tags(version_id,tag_id) values(v,item);
    end if;
    if not found then raise exception 'Unknown draft item'; end if;
    return;
  end if;
  if jsonb_typeof(fields) is distinct from 'object' or fields='{}' then
    raise exception 'Expected named fields';
  end if;
  if op='fields' then
    if item is not null or fields - array['title','category_id','cover_media_id','cover_alt','year',
      'short_description','client','credits','external_url','selected_for_work'] <> '{}' then
      raise exception 'Unexpected project field';
    end if;
    select * into strict row_data from public.project_versions where id=v;
    row_data := jsonb_populate_record(row_data,fields);
    update public.project_versions set title=row_data.title,category_id=row_data.category_id,
      cover_media_id=row_data.cover_media_id,cover_alt=row_data.cover_alt,year=row_data.year,
      short_description=row_data.short_description,client=row_data.client,credits=row_data.credits,
      external_url=row_data.external_url,selected_for_work=row_data.selected_for_work where id=v;
  elsif op='add_block' then
    if item is not null or fields - array['type','position','rich_text','images'] <> '{}'
      or jsonb_typeof(fields->'images') is distinct from 'array' then raise exception 'Invalid block'; end if;
    insert into public.content_blocks(version_id,position,type,rich_text)
      values(v,(fields->>'position')::integer,fields->>'type',nullif(fields->'rich_text','null'::jsonb))
      returning id into parent;
    pos := 0;
    for img in select jsonb_array_elements(fields->'images') loop
      perform private.patch_draft(v,jsonb_build_object('op','add_image','id',parent,
        'fields',img || jsonb_build_object('position',pos)));
      pos := pos+1;
    end loop;
  elsif op='edit_block' then
    if fields - array['position','type','rich_text'] <> '{}' then raise exception 'Invalid block edit'; end if;
    update public.content_blocks b set (position,type,rich_text)=
      (select t.position,t.type,t.rich_text from jsonb_populate_record(b,fields) t)
      where b.id=item and b.version_id=v;
    if not found then raise exception 'Unknown block'; end if;
  elsif op in ('add_image','edit_image') then
    if fields - array['position','media_id','alt_text','decorative','caption','credits'] <> '{}' then
      raise exception 'Invalid image fields';
    end if;
    if op='add_image' then
      insert into public.block_images(block_id,position,media_id,alt_text,decorative,caption,credits)
        select b.id,(fields->>'position')::integer,(fields->>'media_id')::uuid,
          coalesce(fields->>'alt_text',''),coalesce((fields->>'decorative')::boolean,false),
          fields->>'caption',fields->>'credits' from public.content_blocks b
          where b.id=item and b.version_id=v;
    else
      update public.block_images i set (position,media_id,alt_text,decorative,caption,credits)=
        (select t.position,t.media_id,t.alt_text,t.decorative,t.caption,t.credits
         from jsonb_populate_record(i,fields) t)
        from public.content_blocks b where b.id=i.block_id and b.version_id=v and i.id=item;
    end if;
    if not found then raise exception 'Unknown image or block'; end if;
  else
    raise exception 'Unknown draft change';
  end if;
end $$;

create function private.edit_project(operation text, target uuid, payload jsonb)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  src public.project_versions;
  prior jsonb;
  change jsonb;
  creating boolean := target is null;
begin
  if private.is_portfolio_admin() is not true then
    raise insufficient_privilege using message='Administrator MFA required';
  end if;
  if jsonb_typeof(payload) is distinct from 'object' then raise exception 'Missing payload'; end if;
  if creating then
    if operation is distinct from 'save' or payload ? 'revision' then raise exception 'Invalid creation'; end if;
    insert into public.projects default values returning id into target;
    insert into public.project_versions(project_id,kind) values(target,'working') returning * into src;
  else
    perform 1 from public.projects where id=target for update;
    if not found then raise exception 'Unknown project'; end if;
    select * into strict src from public.project_versions where project_id=target and kind='working' for update;
    if payload->>'revision' is distinct from src.revision::text then
      raise sqlstate 'PT409' using message='Draft has changed. Keep edits and reload before merging.';
    end if;
  end if;
  if operation in ('publish','unpublish','restore') then
    if payload - 'revision' <> '{}' then raise exception 'Unexpected command fields'; end if;
    if operation='publish' then perform private.publish_project(target);
    elsif operation='unpublish' then perform private.unpublish_project(target);
    else
      if not exists(select from public.project_versions where project_id=target and kind='recovery')
        then raise exception 'No recovery copy'; end if;
      update public.project_versions set kind=case kind when 'working' then 'recovery' else 'working' end,
        revision=gen_random_uuid() where project_id=target and kind in ('working','recovery');
    end if;
    return target;
  end if;
  if operation in ('clear','clear_blocks') then
    if payload - array['revision','confirm_clear'] <> '{}' or
       payload->'confirm_clear' is distinct from 'true'::jsonb then raise exception 'Confirm clear'; end if;
  elsif operation='save' then
    if payload - array['revision','changes'] <> '{}' or
       jsonb_typeof(payload->'changes') is distinct from 'array' then raise exception 'Expected changes'; end if;
  else raise exception 'Unknown operation';
  end if;

  begin
    prior := private.draft_content(src.id);
    if not creating then perform private.backup_draft(src); end if;
    if operation in ('clear','clear_blocks') then
      delete from public.content_blocks where version_id=src.id;
    end if;
    if operation='clear' then
      delete from public.version_tags where version_id=src.id;
      update public.project_versions set title='',category_id=null,cover_media_id=null,cover_alt='',
        year=null,short_description=null,client=null,credits=null,external_url=null,selected_for_work=false
        where id=src.id;
    elsif operation='save' then
      set constraints public.content_blocks_version_id_position_key, public.block_images_block_id_position_key deferred;
      for change in select jsonb_array_elements(payload->'changes') loop
        perform private.patch_draft(src.id,change);
      end loop;
      set constraints public.content_blocks_version_id_position_key, public.block_images_block_id_position_key immediate;
      if not creating and prior<>private.draft_content(src.id) and exists(
        select from public.project_versions p where p.id=src.id
          and concat(p.title,p.cover_alt,p.short_description,p.client,p.credits,p.external_url) !~ '[^[:space:]]'
          and p.category_id is null and p.cover_media_id is null and p.year is null and not p.selected_for_work
          and not exists(select from public.version_tags where version_id=p.id)
          and not exists(select from public.content_blocks where version_id=p.id)) then
        raise exception 'Clearing the draft requires confirmation';
      end if;
      if prior->'blocks' <> 'null'::jsonb and not exists(
        select from public.content_blocks where version_id=src.id) then
        raise exception 'Removing all blocks requires confirmation';
      end if;
    end if;
    if not creating and prior=private.draft_content(src.id) then
      raise sqlstate 'ZX002' using message='Discard no-op backup';
    end if;
    update public.project_versions set revision=gen_random_uuid() where id=src.id;
  exception when sqlstate 'ZX002' then null;
  end;
  return target;
end $$;

revoke all on function private.backup_draft(public.project_versions), private.draft_content(uuid),
  private.patch_draft(uuid,jsonb) from public, anon, authenticated, service_role;
create function public.edit_project(operation text, target uuid, payload jsonb)
returns uuid language sql security invoker set search_path = '' as $$
  select private.edit_project(operation,target,payload);
$$;
revoke all on function private.edit_project(text,uuid,jsonb), public.edit_project(text,uuid,jsonb)
  from public, anon, authenticated, service_role;
grant execute on function private.edit_project(text,uuid,jsonb), public.edit_project(text,uuid,jsonb)
  to authenticated;

create policy portfolio_asset_read on storage.objects for select to anon,authenticated
  using (bucket_id='portfolio' and exists(
    select 1 from public.media m where m.object_path=storage.objects.name
  ));
