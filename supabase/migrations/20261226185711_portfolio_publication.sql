-- Private invoker routines only. Future editors must lock the project first.
-- Accept a conservative TipTap subset until the editor schema is finalized.
create function private.check_document(doc jsonb) returns void
language plpgsql set search_path = '' as $$
declare
  para jsonb;
  leaf jsonb;
  mark jsonb;
  has_text boolean := false;
begin
  if doc->>'type' is distinct from 'doc' or doc - 'type' - 'content' <> '{}'
     or jsonb_typeof(doc->'content') is distinct from 'array' then
    raise exception 'Invalid document';
  end if;
  for para in select jsonb_array_elements(doc->'content') loop
    if para->>'type' is distinct from 'paragraph' or para - 'type' - 'content' <> '{}'
       or (para ? 'content' and jsonb_typeof(para->'content') <> 'array') then
      raise exception 'Invalid paragraph';
    end if;
    for leaf in select jsonb_array_elements(para->'content') loop
      if leaf->>'type' is distinct from 'text' or jsonb_typeof(leaf->'text') is distinct from 'string'
         or leaf - 'type' - 'text' - 'marks' <> '{}'
         or (leaf ? 'marks' and jsonb_typeof(leaf->'marks') <> 'array') then
        raise exception 'Invalid text node';
      end if;
      has_text := has_text or (leaf->>'text') ~ '[^[:space:]]';
      for mark in select jsonb_array_elements(leaf->'marks') loop
        if mark not in ('{"type":"bold"}'::jsonb,'{"type":"italic"}'::jsonb) then
          raise exception 'Invalid mark';
        end if;
      end loop;
    end loop;
  end loop;
  if not has_text then raise exception 'Text required'; end if;
end $$;

create function private.publish_project(target uuid) returns void
language plpgsql set search_path = '' as $$
declare
  project public.projects;
  src public.project_versions;
  snapshot uuid;
  published_at timestamptz;
  base_slug text;
  block public.content_blocks;
  new_block uuid;
  images integer;
  asset public.media;
begin
  if private.is_portfolio_admin() is not true then
    raise insufficient_privilege using message='Administrator MFA required';
  end if;
  select * into strict project from public.projects where id=target for update;
  select * into strict src from public.project_versions
    where project_id=target and kind='working' for update;
  if src.title !~ '[^[:space:]]' or src.cover_alt !~ '[^[:space:]]'
     or src.category_id is null or src.cover_media_id is null then
    raise exception 'Title, category, cover and cover description required';
  end if;
  if src.external_url is not null and
    (src.external_url !~* '^https?://[a-z0-9]([a-z0-9-]*[a-z0-9])?([.][a-z0-9]([a-z0-9-]*[a-z0-9])?)*(:[0-9]{1,5})?([/?#].*)?$'
     or src.external_url ~ '[[:space:][:cntrl:]]' or strpos(src.external_url,chr(92)) > 0) then
    raise exception 'Invalid external URL';
  end if;

  -- Readers retain the prior snapshot until commit. Any error restores it.
  delete from public.project_versions where project_id=target and kind='live';
  insert into public.project_versions(project_id,kind,title,category_id,cover_media_id,
    cover_alt,year,short_description,client,credits,external_url,selected_for_work)
  values(target,'live',src.title,src.category_id,src.cover_media_id,src.cover_alt,
    src.year,src.short_description,src.client,src.credits,src.external_url,src.selected_for_work)
  returning id into snapshot;
  insert into public.version_tags(version_id,tag_id)
    select snapshot,tag_id from public.version_tags where version_id=src.id;
  for block in select * from public.content_blocks where version_id=src.id order by position for update loop
    if block.type in ('rich_text','image_text') then
      perform private.check_document(block.rich_text);
    elsif block.rich_text is not null then
      raise exception 'Unexpected text in image block';
    end if;
    insert into public.content_blocks(version_id,position,type,rich_text)
      values(snapshot,block.position,block.type,block.rich_text) returning id into new_block;
    insert into public.block_images(block_id,media_id,position,alt_text,decorative,caption,credits)
      select new_block,media_id,position,alt_text,decorative,caption,credits
      from public.block_images where block_id=block.id;
    get diagnostics images = row_count;
    if not (case block.type when 'rich_text' then images=0 when 'gallery' then images>=2
      when 'diptych' then images=2 else images=1 end) then
      raise exception 'Invalid image count for %',block.type;
    end if;
    if exists(select from public.block_images where block_id=new_block
      and not decorative and alt_text !~ '[^[:space:]]') then
      raise exception 'Image description required';
    end if;
  end loop;

  for asset in select m.* from public.media m where m.id=src.cover_media_id or m.id in
    (select i.media_id from public.block_images i join public.content_blocks b on b.id=i.block_id
     where b.version_id=snapshot) order by m.id for share loop
    perform 1 from storage.objects o join storage.buckets b on b.id=o.bucket_id
      where b.id='portfolio' and b.public=false and o.name=asset.object_path
        and o.metadata->>'mimetype'=asset.mime_type and o.metadata->>'size'=asset.byte_size::text
      for share of o,b;
    if not found then raise exception 'Private asset missing or mismatched'; end if;
  end loop;

  published_at := clock_timestamp();
  base_slug := trim(both '-' from regexp_replace(lower(left(src.title,80)),'[^a-z0-9]+','-','g'));
  update public.projects set status='published',
    slug=coalesce(project.slug,coalesce(nullif(base_slug,''),'project')||'-'||target::text),
    first_published_at=coalesce(project.first_published_at,published_at),
    last_published_at=published_at where id=target;
end $$;

create function private.unpublish_project(target uuid) returns void
language plpgsql set search_path = '' as $$
begin
  if private.is_portfolio_admin() is not true then
    raise insufficient_privilege using message='Administrator MFA required';
  end if;
  update public.projects set status='unpublished' where id=target and status='published';
  if not found then raise exception 'Published project required'; end if;
end $$;

revoke all on function private.check_document(jsonb), private.publish_project(uuid),
  private.unpublish_project(uuid) from public, anon, authenticated, service_role;
