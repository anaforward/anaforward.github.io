# AnaForward — Project state

**Last updated:** 2026-12-29
**Current milestone:** M06 — Security, authentication and Storage (in progress)
**Last completed milestone:** M05 — Database implementation (2026-12-18)
**Target launch:** 2027-02-05 (planning estimate; not a commitment)

## Resume here

Start each new development conversation by reading this file from the default branch and the relevant source files below. Confirm the live database and repository state before making changes. Do not rely on conversation memory alone.

**Next action:** Plan a hosted [media upload test](docs/media-handler.md) with a synthetic image, a fresh MFA session and an approved cleanup plan. Keep the existing browser origin restriction. Ask before using Safari, making potentially destructive changes or adding costs.

## Product and working agreements

- Ana is Product Owner, creative director and functional QA tester. The development assistant handles technical analysis, implementation and verification.
- Single-administrator graphic design portfolio; English public website and technical documentation. Public navigation: Work, Archive, About, Contact.
- Original experimental editorial direction: modernist/brutalist/avant-garde influences, strong typography, asymmetrical layout, neutral paper/ink palette with mineral and oxide accents, responsive compositions suitable for images of varying quality. The CMS edits content only, not the design system.
- All 12 MVP requirements approved; avoid scope creep, unnecessary approval rounds and overengineering. Ask Ana only about material functionality, visual design, security risk or cost trade-offs. Do not introduce paid services without explicit approval.
- Keep secrets out of the public GitHub repository and frontend. Use only a publishable client key; do not request passwords, MFA codes or service-role credentials in chat.
- Verify changes before marking work complete; commit migrations, code and relevant documentation. Update this file after significant work, and update the roadmap when a milestone meets its acceptance criteria.

## Source of truth

Repository: [anaforward/anaforward.github.io](https://github.com/anaforward/anaforward.github.io), branch `main`.

| Source | Purpose |
|---|---|
| [README](README.md) | Product overview and architecture. |
| [Approved requirements](docs/requirements.md) | REQ-001 through REQ-012, acceptance criteria and deferred scope. |
| [Data model](docs/data-model.md) | ERD, entities, publication rules, media design. |
| [Security requirements](docs/security.md) | SEC-01–09 and QA-SEC-01–12. Check the recorded test environment before treating a requirement as verified. |
| [Roadmap](docs/milestones.md) | Milestones, planned dates and completed dates. |
| [Initial schema migration](supabase/migrations/20261218182317_initial_portfolio_schema.sql) | Actual relational schema and integrity rules. |
| [Read-access migration](supabase/migrations/20261218182812_portfolio_read_access.sql) | Actual initial RLS policies and identity/MFA gate. |

Stack: React + TypeScript, TipTap, GitHub Pages, Supabase PostgreSQL/Auth/Storage. Supabase project `anaforward`, Paris region (eu-west-3), project ref `sinshywyegswgwudovrl`. [Dashboard](https://supabase.com/dashboard/project/sinshywyegswgwudovrl). Provisioned on the free tier. [GitHub Pages deployed](https://github.com/anaforward/anaforward.github.io/actions/runs/50547577211) on 2026-12-19. The portfolio frontend and launch checks remain pending.

## Milestones

| ID | Milestone | Status |
|---|---|---|
| M01 | Artistic direction and visual architecture | Complete |
| M02 | GitHub and Supabase infrastructure | Complete; portfolio launch is M10 |
| M03 | Requirements and complexity review | Complete |
| M04 | Data model documented | Complete |
| M05 | Database implemented | Complete 2026-12-18 |
| M06 | Security, authentication and Storage | In progress; target 2026-12-30 |
| M07 | Responsive frontend | Planned 2027-01-08 |
| M08 | Integrated CMS | Planned 2027-01-22 |
| M09 | Functional, security and accessibility testing | Planned 2027-01-29 |
| M10 | Launch | Planned 2027-02-05 |

Five of ten milestones are complete; this does not represent 50% of total development effort.

## Confirmed decisions

- One main category and optional multiple tags per project. Editable categories and simple hybrid tag management, without automatic merging or advanced analytics.
- Archive = all published projects; Work = curated subset of published projects. Default ordering: most recently first-published first. Stable unique URLs.
- States: draft, published, unpublished. One working copy, one optional private recovery copy and at most one live snapshot. No revision archive, scheduling or translation management.
- Required at publication: title, cover, category; informative cover alt text also enforced by schema. Drafts may be incomplete. Optional: tags, year, description, client, credits, blocks, external URL.
- Blocks: rich text, full-width image, framed image, diptych, image + text, gallery; ordered and controlled by fixed layout templates.
- About and Contact editable through a single settings row, without a page builder or separate page history.
- Reusable media library with deletion protection for referenced assets. Only JPEG (.jpg/.jpeg), PNG (.png) and WebP (.webp), max 5,000,000 bytes (5 MB) per image. Ana explicitly confirmed keeping these formats. No SVG, GIF, automatic conversion, compression, upscaling or duplicate detection in MVP. Warn about low resolution; preserve aspect ratio and support accessible alt text, captions and credits.
- Ana approved permanent project deletion after explicit confirmation (hard delete). Dependent versions, blocks and junction records cascade; categories, tags and reusable media remain. Unpublish is the reversible alternative. No recycle bin.
- Private Storage bucket `portfolio` with access determined by published references, not duplicate public copies. No overwrite of assets. Previously downloaded files and unexpired signed URLs cannot be recalled.

## Implementation and evidence

**M05 — complete:** nine public application tables: projects, project_versions, categories, tags, version_tags, content_blocks, block_images, media, site_content. Constraints, FKs, uniqueness, cascade/restrict rules, timestamp triggers, RLS enabled. Migration applied and committed as `64c77a296833140148f44516ef431b70564b31b9`.

On 2026-12-18, a rollback-isolated SQL test block ran without error: DB-01 incomplete draft accepted; DB-02 invalid status rejected; DB-03 orphan FK rejected; DB-04 duplicate working version rejected; DB-05 incomplete live version rejected; DB-06 duplicate normalized category rejected; DB-07 oversized media metadata rejected; DB-08 referenced category protected; DB-09 referenced media protected; DB-10 dependent records cascaded; DB-11 shared assets and second project preserved; DB-12 test fixtures rolled back. Follow-up row counts confirmed no test content remained, except the expected initial site_content singleton. Test script has not yet been committed. These were database integrity checks, not API or end-to-end tests.

**M06 — partial:** read-access migration applied and committed as `c1baa2b1ec3d272f498dd701dd6e51c5a00c462f`. It grants SELECT on all nine application tables to anon/authenticated, applies separate public and administrator read policies, and creates a private singleton admin allowlist and identity + JWT AAL2 helper. No client mutation grants have been introduced. Live verification on 2026-12-18 confirmed both migrations registered, 9 public_read policies, 9 admin_read policies, 0 enrolled administrators, 0 projects and 0 Storage buckets.

On 2026-12-19 both migrations and 9+9 read policies were confirmed, with zero Auth users, administrators or buckets. [Read regression test](supabase/tests/portfolio_read_access.sql) (1726ef43) passed on Supabase under simulated anon and non-admin AAL1/AAL2 claims with site publication off and on. All nine tables enforced RLS with no table-level client mutation grants. Nested reads returned the published live version, taxonomy, cover and block image. Working, draft, unpublished and unused assets stayed hidden. Site photo visibility followed publication. Rollback verified empty tables except the unpublished site singleton. Preliminary SQL evidence only.

## Remaining M06 work (in dependency order)

- [x] Run rollback-isolated SQL read matrix and verify cleanup.
- [x] [Disposable API run](https://github.com/anaforward/anaforward.github.io/actions/runs/50547579515) passed 2026-12-19 at `560ea35`. Anonymous and signed-in non-admin reads passed with site publication off and on across all nine tables, including known draft ID, nested relationships and media. Logs confirmed shutdown with the runner configured for no backup. Run `bash supabase/tests/run-api.sh` with Docker, Node 22+, npm and psql. This run excluded hosted Auth.
- [x] [Private publication migration](supabase/migrations/20261226185711_portfolio_publication.sql) applied to hosted Supabase as `20261226185711` on 2026-12-26. Filename aligned to the hosted version with unchanged SQL. Both operations rejected calls without administrator claims. Verified 18 read policies, nine RLS tables, no client table writes and no execute grants on the three new functions for anon, authenticated or service_role. [Disposable run](https://github.com/anaforward/anaforward.github.io/actions/runs/51986131732) passed 2026-12-26 at `95d3fd4` after switching image registries. Real Storage uploads and public API reads verified working-copy isolation, unchanged public snapshots after six rejected updates (title, URL, diptych, rich text, alt text, missing object), withdrawal, hidden media, republication and stable slug/first publication time. Client execute grants denied. Administrator claims simulated under database owner. Stack stopped.
- [x] [Project commands](docs/data-model.md#cms-project-commands-hosted) and private Storage reads tested in isolation at `71cd212` on 2026-12-26. [Actions run](https://github.com/anaforward/anaforward.github.io/actions/runs/52012674763) passed with real temporary TOTP sessions. Anonymous, administrator AAL1 and non-admin AAL2 calls denied. Allowlisted AAL2 could create, replace, publish and withdraw. Invalid saves preserved content. Private PNG downloads followed publication. Direct project status edits and browser Storage writes remained closed. Disposable stack stopped.
- [x] [Media lifecycle](supabase/migrations/20261227233406_media_lifecycle.sql) and [server handler](supabase/media/handler.mjs) tested in isolation at `f68f769` on 2026-12-27. [Actions run](https://github.com/anaforward/anaforward.github.io/actions/runs/52108973931) passed MFA checks, format and byte boundaries, original JPEG/PNG/WebP round trips, draft/live/withdrawn/block/site deletion protection, failed metadata commit cleanup and Storage removal retry. Stack stopped. Test invoked the handler in process.
- [x] M06 database draft safeguards at `017f06f`. [Isolated run](https://github.com/anaforward/anaforward.github.io/actions/runs/52163465033) passed 2026-12-27. Explicit changes, stale-save rejection, confirmation for clears, atomic rollback, one reversible recovery slot, no-op protection, media retention and live isolation verified. The revised file supersedes the earlier uninstalled editing migration. [DS-01–12](docs/draft-safety.md) records browser and offline cases still pending M08/M09.
- [x] Hosted [editing](supabase/migrations/20261227233356_cms_project_access.sql) and [media](supabase/migrations/20261227233406_media_lifecycle.sql) migrations applied 2026-12-27. SQL identical to approved commit `017f06f`. Filenames aligned to assigned versions. All eight function bodies matched. Rollback-only checks preserved an earlier draft during an edit, exercised reservation/cancellation/cleanup and denied six commands to a simulated AAL2 non-admin. Public API reads succeeded, recovery rows stayed hidden and anonymous calls to all three new RPCs returned 401.
- [x] Public registration and anonymous sign-ins confirmed off 2026-12-27. TOTP enabled for the project.
- [x] Verified the active, email-confirmed Auth account and its exact match to the sole private administrator entry. Hosted checks with simulated claims denied the administrator at AAL1 and an unlisted identity at AAL2, and allowed the administrator at AAL2.
- [x] [MFA enrollment and cleanup](docs/security.md#temporary-mfa-enrollment) completed 2026-12-29. A fresh hosted sign-in passed the administrator check. One verified TOTP factor, none pending. Local server stopped and setup files removed outside Git.
- [x] [Media hosting](docs/media-handler.md) on existing Supabase Free plan. New upload-only Edge Function `media-upload` v1 active 2026-12-27 at `c350d31`, gateway JWT verification on. [Isolated suite](https://github.com/anaforward/anaforward.github.io/actions/runs/52190181207) passed with the WebAssembly decoder. Hosted allowed-origin preflight 204, unrelated origin 403 and unauthenticated POST 401. No hosted file mutations. Deletion endpoint withheld.
- [x] Created private `portfolio` on 2026-12-27. Verified STANDARD, public=false, 5,000,000 bytes, image/jpeg, image/png and image/webp. Zero objects. Object RLS enabled, only portfolio_asset_read SELECT. Anonymous bucket listing and object listing returned zero entries. Anonymous bucket lookup returned Bucket not found. No file test or policy change.
- [ ] Verify hosted reads by live reference and admin identity, MFA uploads, replacement denial and referenced-file protection. Keep deletion disabled pending explicit approval. Implement A1 metadata warnings, B1 usage warnings and C1 deletion confirmation in the CMS. Verify actual binary type/size handling, not metadata alone. Do not mutate Storage object rows directly. Test shared assets, signed URL expiry and unpublication.
- [ ] Run security advisors and QA-SEC acceptance tests as applicable; record evidence, defects, outstanding client-side tests and commit migrations. Verify no privileged keys in repository or builds. Update milestones only after acceptance criteria are met.

The [post-deployment regression run](https://github.com/anaforward/anaforward.github.io/actions/runs/52189002635) passed in an isolated stack using the migration filenames aligned with hosted Supabase at `b348532`.

## Known gaps / release blockers

- Authenticated hosted Storage tests remain pending. The upload endpoint accepts browser requests only from the GitHub Pages origin.
- Hosted baseline after rollback on 2026-12-27: five migrations, nine RLS-enabled public tables, 18 read policies, one Storage SELECT policy, no client table mutation grants. Zero projects, versions, media, pending objects, users or admins. The private bucket was created after this check. Administrator provisioning and MFA verification followed this baseline.
- Hosted denial checks for password-only and unlisted users used simulated claims. Real-session denial tests remain open.
- The portfolio frontend, CMS UI and launch are pending. Full accessibility and end-to-end tests are pending.
- Security advisor 2026-12-27 reported only two informational findings. RLS without direct access policies is intentional for private.portfolio_admin and private.media_pending.

## Maintenance rule

Keep this file short and current rather than repeating requirements and SQL. Record what changed, the verification performed, unresolved blockers, the immediate next action and relevant commit/migration references. If the file and live state disagree, verify the live state and correct the documentation before continuing.
