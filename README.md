# AnaForward

Independent creative portfolio with a secure content management system.

## Project status

Architecture and visual direction approved. Implementation is in preparation; no production CMS or Supabase project is connected yet.

## Product scope

- Public portfolio: Work, Archive, About and Contact.
- Individual projects with a cover, category, optional year, description, formatted text, images, galleries and credits.
- Single-administrator CMS for content only; the site's design system is fixed.
- Drafts, preview, publication, featured projects and ordering of content blocks.
- Responsive, accessible editorial design with original visual assets and compositions adapted to image quality.

## Planned architecture

React + TypeScript, TipTap editor, GitHub Pages hosting, Supabase PostgreSQL, Auth and Storage. Public access is read-only; administration is protected by identity-specific Row Level Security and MFA. No privileged backend key is shipped to the browser.

## Documentation

- [Security requirements and acceptance tests](docs/security.md)

## Next milestones

1. Establish the frontend and mobile-first prototype.
2. Configure Supabase and implement database/storage policies.
3. Integrate the CMS and validate access control.
4. Test functionality, accessibility, responsive layouts and deployment before production.

The design, source code and portfolio assets are not offered under an open-source license. Third-party dependencies retain their respective licenses.
