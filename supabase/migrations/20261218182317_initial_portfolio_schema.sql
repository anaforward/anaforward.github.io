-- AnaForward MVP schema. Client access remains closed until authorization policies are implemented.
create table public.categories (
 id uuid primary key default gen_random_uuid(),
 name text not null check (btrim(name) <> ''),
 slug text not null unique check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
 position integer not null default 0 check (position >= 0)
);
create unique index categories_normalized_name on public.categories (lower(btrim(name)));
create table public.tags (
 id uuid primary key default gen_random_uuid(),
 name text not null check (btrim(name) <> ''),
 slug text not null unique check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$')
);
create unique index tags_normalized_name on public.tags (lower(btrim(name)));
create table public.media (
 id uuid primary key default gen_random_uuid(),
 object_path text not null unique check (btrim(object_path) <> ''),
 display_name text not null check (btrim(display_name) <> ''),
 mime_type text not null check (mime_type in ('image/jpeg','image/png','image/webp')),
 byte_size bigint not null check (byte_size between 1 and 5000000),
 width integer not null check (width > 0),
 height integer not null check (height > 0),
 created_at timestamptz not null default now()
);
create table public.projects (
 id uuid primary key default gen_random_uuid(),
 slug text unique check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
 status text not null default 'draft' check (status in ('draft','published','unpublished')),
 created_at timestamptz not null default now(),
 first_published_at timestamptz,
 last_published_at timestamptz,
 check ((status = 'draft' and first_published_at is null and last_published_at is null)
 or (status in ('published','unpublished') and slug is not null and first_published_at is not null
 and last_published_at is not null and last_published_at >= first_published_at))
);
create table public.project_versions (
 id uuid primary key default gen_random_uuid(),
 project_id uuid not null references public.projects(id) on delete cascade,
 kind text not null check (kind in ('working','live')),
 title text not null default '',
 category_id uuid references public.categories(id) on delete restrict,
 cover_media_id uuid references public.media(id) on delete restrict,
 cover_alt text not null default '',
 year integer check (year between 1 and 9999),
 short_description text, client text, credits text,
 external_url text check (external_url is null or external_url ~* '^https?://[^[:space:]]+$'),
 selected_for_work boolean not null default false,
 updated_at timestamptz not null default now(),
 unique (project_id, kind),
 check (kind <> 'live' or (btrim(title) <> '' and category_id is not null
 and cover_media_id is not null and btrim(cover_alt) <> ''))
);
create index project_versions_category_idx on public.project_versions(category_id);
create index project_versions_cover_idx on public.project_versions(cover_media_id);
create table public.version_tags (
 version_id uuid not null references public.project_versions(id) on delete cascade,
 tag_id uuid not null references public.tags(id) on delete cascade,
 primary key (version_id,tag_id)
);
create index version_tags_tag_idx on public.version_tags(tag_id);
create table public.content_blocks (
 id uuid primary key default gen_random_uuid(),
 version_id uuid not null references public.project_versions(id) on delete cascade,
 position integer not null check (position >= 0),
 type text not null check (type in ('rich_text','full_image','framed_image','diptych','image_text','gallery')),
 rich_text jsonb check (rich_text is null or jsonb_typeof(rich_text) = 'object'),
 unique (version_id, position) deferrable initially immediate
);
create table public.block_images (
 id uuid primary key default gen_random_uuid(),
 block_id uuid not null references public.content_blocks(id) on delete cascade,
 media_id uuid not null references public.media(id) on delete restrict,
 position integer not null check (position >= 0),
 alt_text text not null default '',
 decorative boolean not null default false,
 caption text, credits text,
 unique (block_id, position) deferrable initially immediate,
 check (not decorative or alt_text = '')
);
create index block_images_media_idx on public.block_images(media_id);
create table public.site_content (
 id smallint primary key default 1 check (id = 1),
 biography jsonb check (biography is null or jsonb_typeof(biography) = 'object'),
 photo_media_id uuid references public.media(id) on delete restrict,
 photo_alt text not null default '',
 contact_email text,
 social_links jsonb not null default '[]'::jsonb check (jsonb_typeof(social_links) = 'array'),
 is_published boolean not null default false,
 updated_at timestamptz not null default now(),
 check (not is_published or photo_media_id is null or btrim(photo_alt) <> '')
);
insert into public.site_content(id) values (1);

create function public.touch_updated_at() returns trigger
language plpgsql security invoker set search_path = '' as $$
begin new.updated_at := now(); return new; end;
$$;
revoke all on function public.touch_updated_at() from public, anon, authenticated;
create trigger project_versions_touch before update on public.project_versions
for each row execute function public.touch_updated_at();
create trigger site_content_touch before update on public.site_content
for each row execute function public.touch_updated_at();

-- No policies or client grants until M06. Do not expose a partially secured schema.
do $$ declare t text; begin
 foreach t in array array['categories','tags','media','projects','project_versions','version_tags','content_blocks','block_images','site_content'] loop
  execute format('alter table public.%I enable row level security',t);
  execute format('revoke all privileges on table public.%I from public, anon, authenticated',t);
 end loop;
end $$;
