# AnaForward

Independent creative portfolio with a secure content management system.

## Project status

**M06 — Security, authentication and Storage is in progress.** All five database migrations are installed on hosted Supabase. The [isolated regression suite](https://github.com/anaforward/anaforward.github.io/actions/runs/52189002635) passed, including draft recovery, publication, MFA and image handling. See [project state](PROJECT_STATE.md) for hosted checks and remaining work.

## Product scope

- Public portfolio: Work, Archive, About and Contact.
- Individual projects with a cover, category, optional year, description, formatted text, images, galleries and credits.
- Single-administrator CMS for content only; the site's design system is fixed.
- Drafts, preview, publication, featured projects and ordering of content blocks.
- Responsive, accessible editorial design with original visual assets and compositions adapted to image quality.

## Planned architecture

React + TypeScript, TipTap editor, GitHub Pages hosting, Supabase PostgreSQL, Auth and Storage. Public access is read-only; administration is protected by identity-specific Row Level Security and MFA. No privileged backend key is shipped to the browser.

## Documentation

- [Approved MVP requirements](docs/requirements.md)
- [Data model and publication design](docs/data-model.md)
- [Security requirements and acceptance tests](docs/security.md)

## Next milestones

1. Set up media hosting, private Storage and the administrator account. Verify MFA and media operations on hosted Supabase.
2. Build the responsive portfolio and mobile-first prototype.
3. Integrate the CMS and validate access control.
4. Test functionality, accessibility, responsive layouts and deployment before production.

The design, source code and portfolio assets are not offered under an open-source license. Third-party dependencies retain their respective licenses.
