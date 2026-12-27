# AnaForward — MVP data model

Status: initial schema applied on 2026-12-18; 12 integrity checks passed. Publication operation, final access policies and Storage integration remain separate implementation work. Requirements: [MVP scope](requirements.md).

## Design

Nine application tables. A project has a stable identity and at most three content versions (working, live and one private recovery copy). This is necessary for REQ-006; it is not a revision-history system. All public queries read only the live version of a published project. Media relations use foreign keys so references can be checked reliably.

```mermaid
erDiagram
  PROJECTS ||--o{ PROJECT_VERSIONS : has
  CATEGORIES o|--o{ PROJECT_VERSIONS : classifies
  MEDIA o|--o{ PROJECT_VERSIONS : cover
  PROJECT_VERSIONS ||--o{ VERSION_TAGS : has
  TAGS ||--o{ VERSION_TAGS : labels
  PROJECT_VERSIONS ||--o{ CONTENT_BLOCKS : contains
  CONTENT_BLOCKS ||--o{ BLOCK_IMAGES : contains
  MEDIA ||--o{ BLOCK_IMAGES : referenced_by
  MEDIA o|--o{ SITE_CONTENT : about_photo
```

## Tables and fields

UUID primary keys unless stated otherwise. Timestamps use timestamptz; position fields are non-negative integers. Required refers to database persistence; publishing adds completeness checks.

| Table | Fields | Purpose |
|---|---|---|
| projects | id, slug (nullable until first publication, unique), status (draft/published/unpublished), created_at, first_published_at, last_published_at | Stable project identity, lifecycle and URL. |
| project_versions | id, project_id FK, kind (working/live/recovery), revision UUID, title, category_id FK nullable, cover_media_id FK nullable, cover_alt, year nullable, short_description, client, credits, external_url, selected_for_work, updated_at | Unique (project_id, kind). Maximum three versions. |
| categories | id, name, slug, position | Editable primary categories; unique normalized name and slug. |
| tags | id, name, slug | Reusable tags; unique normalized name and slug. |
| version_tags | version_id FK, tag_id FK | Composite PK; distinct tags per version. |
| content_blocks | id, version_id FK, position, type, rich_text JSONB nullable | Ordered blocks; unique (version_id, position). Type is one of rich_text, full_image, framed_image, diptych, image_text, gallery. |
| block_images | id, block_id FK, media_id FK, position, alt_text, decorative, caption, credits | Ordered images inside a block, including usage-specific accessibility and credits. Unique (block_id, position). |
| media | id, object_path (unique), display_name, mime_type, byte_size, width, height, created_at | Reusable immutable image assets and technical validation data; no GPS data extracted into DB. Use sanitized filenames intended for display; no secrets or local paths. |
| site_content | singleton id, biography JSONB, photo_media_id FK nullable, photo_alt, contact_email, social_links JSONB, is_published, updated_at | Fixed About and Contact fields in one row. Explicit save/publish action; initially private. No general-purpose page builder. |

Administrative access is infrastructure, not an editorial entity: bind the one permitted Auth user UUID in an unexposed allowlist or equivalent trusted database configuration. Never use user-editable metadata to grant admin status. No admin is provisioned yet.

## Publication and integrity

- Create a project and working version; incomplete drafts allowed. Publish in one database transaction using an authorization-checked, security-invoker operation. Validate nonblank title, valid category, existing cover, suitable cover alternative text and all block requirements before replacing live data. Copy tags, block order, images and metadata together. Only then change status to published. A failure leaves the old public snapshot unchanged.
- Unpublish changes status to unpublished, retains the content and removes the project from both public sections. Republish uses the working copy. There is no historical revision archive.
- Work filters live versions by selected_for_work; Archive includes all live published projects. Default ordering is latest first publication first, with stable ID tie-breaker. Category ordering is manually editable.
- Generate stable unique slugs when publishing; do not silently change URLs when a title is edited. Validate external and social URLs with an HTTPS/HTTP allowlist and reject executable URLs. Render only validated TipTap document nodes and marks.
- Block cardinality: rich_text has text and zero images; full_image/framed_image have one image; diptych has two; image_text has one image and text; gallery has at least two. Validate on publication. Informative images require nonblank alternative text; explicitly decorative images may have empty alt text. Cover and About photo are informative by default.
- Category deletion is restricted while any working, live or recovery version references it. Tag removal requires explicit confirmation, removes associations from all versions, and never deletes projects. Shared category/tag renames are global changes and may immediately affect public labels.
- Delete project only after confirmation, cascading dependent versions, tags and blocks but retaining reusable media. Do not cascade delete media files. Restrict deletion of a media record while referenced by a cover, block or About photo (working, live or recovery). Treat storage object contents as immutable; replacing an image creates a new asset rather than overwriting a published file. Implement guarded storage deletion and recover safely from partial failures.
- About and Contact share a simple settings row. Saving/publishing explicitly updates the public page; no separate page-version system in MVP.
- Initial upload limits and accepted raster formats to be enforced on client and Storage; proposed baseline JPEG, PNG and WebP, max 5 MB per file. No SVG upload or automatic image transformation in MVP. Warn if image is too small for selected presentation. A published asset may be shared across projects.

## Access model and media implementation

Enable RLS on every exposed application table. Explicitly grant only required SQL privileges to anon and authenticated roles. Public reads follow the live published relationship all the way through projects, versions, blocks, tags and image metadata; do not expose draft-only categories, tags or assets. Administrator access requires both exact configured user UUID and JWT AAL2. Authenticated alone is never sufficient. No public registration, and no secret/service_role key in client code. Use a fail-closed configuration until the admin UUID is registered.

Recommended implementation detail: one private Storage bucket, with RLS permitting anonymous read of an object only while referenced by at least one currently published project version or published About page. Admin with MFA can read and upload private assets. Use the Supabase SDK to retrieve authorized images; short-lived signed URLs if needed. Avoid separate public/private copies and non-atomic file moves. A previously issued signed URL remains usable until expiry, and downloaded copies cannot be recalled. No public bucket URLs are exposed. A storage policy must resolve visibility without recursive RLS dependencies; test this explicitly. Do not grant public listing of unreferenced objects or allow overwrite of existing assets.

This is a technical refinement of the earlier two-bucket concept, preserving the public/private access requirement while avoiding redundant files and publication races. See [Supabase Storage access control](https://supabase.com/docs/guides/storage/security/access-control) and [RLS](https://supabase.com/docs/guides/database/postgres/row-level-security).

## Acceptance before deployment

- Validate database constraints, working/live isolation, publication rollback, ordering and referenced-media deletion restrictions.
- Run API tests under anon, non-admin authenticated, correct admin AAL1 and AAL2; verify returned data and persistent state.
- Test direct Storage access before publication, after publication, after withdrawal, and for media shared with a second published project; document signed URL expiry behavior.
- Verify no draft content leaks via category, tag, image metadata or nested API joins.
- Run database security advisors and check generated frontend for privileged keys.
- See [security test matrix](security.md). Do not mark any test as passed before executing it.

### Publication transaction (M06, hosted and tested in isolation)

The private invoker routines in [the migration](../supabase/migrations/20261226185711_portfolio_publication.sql) require the allowlisted identity and AAL2. Browser roles have no execution or mutation grants. Future authorized editing operations must lock the parent project before modifying working rows. Keep privileged credentials off the client.

- `private.publish_project(uuid)` locks the project and working version, replaces the live graph within one transaction and checks the copied blocks and referenced assets before updating status. Let errors abort the transaction. The first slug uses a normalized title prefix plus the project UUID. Republishing preserves that slug and first-publication time.
- `private.unpublish_project(uuid)` withdraws a published project by status. All versions remain. Existing read policies hide all project-only references.
- The initial document allowlist supports paragraphs, text, bold and italic. Render text as text. Extend validation and rendering together before enabling further editor features.
- The private bucket name is `portfolio`. Storage catalog checks cover object presence, MIME and size. Verify actual bytes during upload and coordinate deletions with the same media locks. Shared taxonomy and media remain references.
- Run `bash supabase/tests/run-api.sh` in a disposable local environment. The test uploads real PNGs through Storage and simulates administrator claims under the database owner. The suite also exercises the editing endpoint with temporary administrator and non-administrator TOTP sessions.

### CMS project commands (isolated rollout)

The [editing migration](../supabase/migrations/20261226213914_cms_project_access.sql) exposes `edit_project(operation, target, payload)` through an invoker wrapper. Its private implementation checks the exact administrator identity and AAL2 before any operation. All commands return the project UUID.

- `save` with a null target and `{"changes":[]}` creates an incomplete draft. For an existing target pass the exact working revision from the form and an ordered array of commands. Each edit locks the project and checks the revision before making changes. No full-document replacement is accepted.
- `fields` takes named editorial fields only. `add_tag` and `remove_tag` take a tag ID. `add_block` takes type, position, optional rich_text and images. `edit_block` takes a block ID and named fields. `add_image` takes a block ID and placement fields including position. `edit_image` takes the placement ID and changed fields. `remove_block` and `remove_image` require specific IDs belonging to the current working version. Positions are zero-based and unique within the parent after the batch.
- `clear_blocks` preserves project fields and tags. `clear` resets the draft. Both require the current revision and boolean `confirm_clear: true`. `restore`, `publish` and `unpublish` take only the working revision. Restore exchanges working and recovery with fresh revisions. Publication is independent.
- [Draft safety cases and client obligations](draft-safety.md) include handling conflicts and unknown outcomes. For example, a title edit sends the following payload.

```json
{"revision":"<working UUID revision>","changes":[{"op":"fields","fields":{"title":"Aurora II"}}]}
```

- Direct table mutations stay closed. A Storage SELECT policy on the private `portfolio` bucket follows the caller's media visibility. Bucket provisioning via the Storage API is separate. Upload, replacement and deletion by browser roles remain closed pending server-side validation and deletion coordination.
