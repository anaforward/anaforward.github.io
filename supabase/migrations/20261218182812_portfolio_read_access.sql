-- Read access and administrator identity gate. Write access remains closed
-- until the publication workflow and admin enrollment are ready.
create schema if not exists private;
revoke all on schema private from public, anon, authenticated;
grant usage on schema private to authenticated;
create table private.portfolio_admin (
 singleton boolean primary key default true check(singleton),
 user_id uuid not null unique references auth.users(id) on delete cascade
);
alter table private.portfolio_admin enable row level security;
revoke all on private.portfolio_admin from public, anon, authenticated;
create function private.is_portfolio_admin() returns boolean
language sql stable security definer set search_path = '' as $$
 select coalesce((select auth.jwt()->>'aal') = 'aal2',false)
 and (select auth.uid()) is not null
 and exists(select 1 from private.portfolio_admin a where a.user_id=(select auth.uid()));
$$;
revoke all on function private.is_portfolio_admin() from public, anon, authenticated;
grant execute on function private.is_portfolio_admin() to authenticated;

do $$ declare t text; begin
 foreach t in array array['projects','project_versions','categories','tags','version_tags','content_blocks','block_images','media','site_content'] loop
  execute format('grant select on public.%I to anon, authenticated',t);
  execute format('create policy admin_read on public.%I for select to authenticated using ((select private.is_portfolio_admin()))',t);
 end loop;
end $$;

create policy public_read on public.projects for select to anon,authenticated
using (status='published');
create policy public_read on public.project_versions for select to anon,authenticated
using (kind='live' and exists(select 1 from public.projects p where p.id=project_id and p.status='published'));
create policy public_read on public.content_blocks for select to anon,authenticated
using (exists(select 1 from public.project_versions v join public.projects p on p.id=v.project_id where v.id=version_id and v.kind='live' and p.status='published'));
create policy public_read on public.block_images for select to anon,authenticated
using (exists(select 1 from public.content_blocks b join public.project_versions v on v.id=b.version_id join public.projects p on p.id=v.project_id where b.id=block_id and v.kind='live' and p.status='published'));
create policy public_read on public.version_tags for select to anon,authenticated
using (exists(select 1 from public.project_versions v join public.projects p on p.id=v.project_id where v.id=version_id and v.kind='live' and p.status='published'));
create policy public_read on public.categories for select to anon,authenticated
using (exists(select 1 from public.project_versions v join public.projects p on p.id=v.project_id where v.category_id=categories.id and v.kind='live' and p.status='published'));
create policy public_read on public.tags for select to anon,authenticated
using (exists(select 1 from public.version_tags vt join public.project_versions v on v.id=vt.version_id join public.projects p on p.id=v.project_id where vt.tag_id=tags.id and v.kind='live' and p.status='published'));
create policy public_read on public.site_content for select to anon,authenticated using (is_published);
create policy public_read on public.media for select to anon,authenticated
using (
 exists(select 1 from public.project_versions v join public.projects p on p.id=v.project_id where v.cover_media_id=media.id and v.kind='live' and p.status='published')
 or exists(select 1 from public.block_images bi join public.content_blocks b on b.id=bi.block_id join public.project_versions v on v.id=b.version_id join public.projects p on p.id=v.project_id where bi.media_id=media.id and v.kind='live' and p.status='published')
 or exists(select 1 from public.site_content sc where sc.photo_media_id=media.id and sc.is_published)
);
