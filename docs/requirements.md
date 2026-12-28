# AnaForward — MVP requirements

Status: approved product scope. Implementation and acceptance testing pending.
Audience: public portfolio visitors and a single authenticated administrator.

| ID | Approved requirement | Acceptance criteria |
|---|---|---|
| REQ-001 | One main category and optional multiple tags per project. | A published project has exactly one category; a project may have zero or more distinct tags. |
| REQ-002 | Editable categories. | Administrator can create, rename, reorder and delete unused categories. A referenced category cannot be deleted until its projects are reassigned. |
| REQ-003 | Lightweight hybrid tag management (revised). | Create tags during editing, select existing suggestions, rename and delete tags with explicit confirmation; prevent duplicate normalized names. No automatic merging or advanced analytics in MVP. |
| REQ-004 | Archive and curated Work. | Archive shows every published project; Work shows only the published projects selected for Work. Neither duplicates a project record. |
| REQ-005 | Draft, published and unpublished states. | Only published projects are visible to visitors; withdrawn projects are retained privately. Track creation, first publication and last modification. No scheduling. |
| REQ-006 | Private editing before manual publication (revised). | Keep one working copy and at most one published snapshot per project. Saving a working copy cannot alter the public version. Publish replaces the snapshot atomically. Keep one private [recovery copy](draft-safety.md) of the previous changed draft. Restore exchanges the two private copies. No revision archive. |
| REQ-007 | Simple reusable media library (revised). | Search by name, select existing images, see usage in projects and prevent deletion of referenced assets. Show storage usage with warnings at 80% and 95% of the available allowance (B1). Require explicit confirmation before permanent deletion of unused images (C1). No collections, advanced filters, historical analytics or automatic duplicate detection. |
| REQ-008 | Image validation without automatic transformation (revised). | Validate supported image type and size, display dimensions and warn about inadequate resolution. Detect sensitive embedded metadata locally and warn before upload (A1). Preserve the original file and let the administrator cancel or continue. Preserve aspect ratio. Provide alternative text, captions and credits as applicable. No automatic compression, conversion or upscaling. |
| REQ-009 | Predefined content blocks. | Add, edit, remove and reorder rich text, full-width image, framed image, diptych, image-plus-text and gallery blocks. Templates control layout; responsive stacking is automatic. |
| REQ-010 | Project fields. | Title, cover and primary category are required at publication, not for saving drafts. Optional: tags, year, short description, client, credits, blocks, external URL. Technical IDs, slug and timestamps managed by the system. |
| REQ-011 | Editable About and Contact. | Edit biography, photo, public email and social links through the CMS without editing layout or code. |
| REQ-012 | English. | Public website navigation and editorial content are English; no translation tables or language selector. |

## Non-functional requirements

- Original editorial visual identity, fixed responsive design system, accessible navigation and content.
- Supabase Auth, administrator identity-specific access policies and MFA (AAL2) for protected operations.
- Public visitors may read published information and associated public-facing images only.
- No registration by public visitors, privileged keys in browser code or secrets in Git.
- Validate and sanitize rich-text content, URLs and uploads. See [security requirements](security.md).
- Start within the free service allowance; no paid upgrades without explicit authorization.

## Deferred

Advanced tag merging, media collections and analytics, image processing, scheduled publication, revision history, page builders, translation management and multi-user editorial workflows.
