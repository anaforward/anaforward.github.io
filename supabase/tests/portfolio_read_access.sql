-- Run as postgres against an empty, migrated portfolio. No Auth or Storage changes.
-- A deliberate exception rolls back all fixtures. Other errors propagate.
do $test$
declare
  mode text;
  visible boolean;
  person uuid := gen_random_uuid();
  pub uuid;
  draft uuid;
  hidden uuid;
  v uuid;
  c uuid;
  t uuid;
  b uuid;
  m uuid[] := '{}';
  i int;
  rel text;
begin
  if exists(select from public.projects)
     or exists(select from public.project_versions)
     or exists(select from public.categories)
     or exists(select from public.tags)
     or exists(select from public.version_tags)
     or exists(select from public.content_blocks)
     or exists(select from public.block_images)
     or exists(select from public.media)
     or not exists(select from public.site_content where id=1 and not is_published)
  then raise exception 'Expected empty portfolio and unpublished singleton'; end if;

  for i in 1..10 loop
    m[i] := gen_random_uuid();
    insert into public.media(id,object_path,display_name,mime_type,byte_size,width,height)
      values(m[i],'rls-'||i||'.png','fixture','image/png',100,10,10);
  end loop;
  insert into public.projects(slug,status,first_published_at,last_published_at)
    values('rls-public','published',now(),now()) returning id into pub;
  insert into public.projects default values returning id into draft;
  insert into public.projects(slug,status,first_published_at,last_published_at)
    values('rls-hidden','unpublished',now(),now()) returning id into hidden;

  -- Distinct taxonomy, cover and block image for each version.
  for i in 1..4 loop
    insert into public.categories(name,slug) values('cat'||i,'cat'||i) returning id into c;
    insert into public.tags(name,slug) values('tag'||i,'tag'||i) returning id into t;
    insert into public.project_versions(project_id,kind,title,category_id,cover_media_id,cover_alt)
      values(case i when 3 then draft when 4 then hidden else pub end,
             case when i in (1,4) then 'live' else 'working' end,'title'||i,c,m[i],'Cover')
      returning id into v;
    insert into public.version_tags(version_id,tag_id) values(v,t);
    insert into public.content_blocks(version_id,position,type) values(v,0,'full_image') returning id into b;
    insert into public.block_images(block_id,position,media_id,alt_text) values(b,0,m[i+4],'Image');
  end loop;

  foreach visible in array array[false,true] loop
    update public.site_content set photo_media_id=m[9],photo_alt='Portrait',is_published=visible where id=1;
    foreach mode in array array['anon','aal1','aal2'] loop
      perform set_config('request.jwt.claims',case when mode='anon' then '{"role":"anon"}'
        else jsonb_build_object('role','authenticated','sub',person,'aal',mode)::text end,true);
      if mode='anon' then set local role anon; else set local role authenticated; end if;
      if (mode='anon' and auth.uid() is not null) or
         (mode<>'anon' and (auth.uid() is distinct from person or auth.jwt()->>'aal' is distinct from mode))
      then raise exception 'Invalid simulated identity %',mode; end if;
      for rel in select unnest(array['projects','project_versions','categories','tags','version_tags','content_blocks','block_images','media','site_content']) loop
        if not row_security_active(('public.'||rel)::regclass)
           or has_table_privilege('public.'||rel,'INSERT,UPDATE,DELETE,TRUNCATE')
        then raise exception 'Unexpected permissions % %',mode,rel; end if;
        execute format('select count(*) from public.%I',rel) into i;
        if i <> (case rel when 'site_content' then visible::int when 'media' then 2+visible::int else 1 end)
        then raise exception 'Unexpected count % % % site=%',mode,rel,i,visible; end if;
      end loop;
      if exists(select from public.projects where id in (draft,hidden))
        or not exists(
          select from public.projects p
          join public.project_versions pv on pv.project_id=p.id
          join public.categories cat on cat.id=pv.category_id
          join public.version_tags vt on vt.version_id=pv.id
          join public.tags tag on tag.id=vt.tag_id
          join public.content_blocks cb on cb.version_id=pv.id
          join public.block_images bi on bi.block_id=cb.id
          join public.media cover on cover.id=pv.cover_media_id
          join public.media img on img.id=bi.media_id
          where p.id=pub and pv.kind='live' and cat.slug='cat1' and tag.slug='tag1'
            and cover.id=m[1] and img.id=m[5])
        or visible <> exists(select from public.site_content sc join public.media photo
          on photo.id=sc.photo_media_id where photo.id=m[9])
      then raise exception 'Visibility mismatch % site=%',mode,visible; end if;
      reset role;
    end loop;
  end loop;
  raise sqlstate 'ZX001' using message='Rollback fixtures';
exception when sqlstate 'ZX001' then null;
end
$test$;
