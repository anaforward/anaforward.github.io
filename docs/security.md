# Security requirements and acceptance tests

M06 checkpoint · 2026-12-29

Hosted checks confirmed closed registration, restricted client permissions and rejection of unauthorized commands. The [isolated suite](https://github.com/anaforward/anaforward.github.io/actions/runs/52189002635) also exercised administrator MFA, media handling and [draft recovery](draft-safety.md). A fresh hosted administrator sign-in passed. Authenticated media tests remain open. See [project state](../PROJECT_STATE.md) for the evidence and remaining checks.

The sole CMS administrator account is active and email-confirmed. Its identity matches the private allowlist. Hosted checks using simulated claims verified the administrator gate.

## Temporary MFA enrollment

On 2026-12-29 the administrator enrolled an authenticator privately, then signed in again with a fresh code. The hosted `media_admin` check returned true. A separate read-only check after cleanup confirmed one allowlisted administrator with one verified TOTP factor and no pending factors.

The setup page ran only on the administrator’s Mac over loopback, outside the repository. With approval, the server was stopped and the temporary files and directory removed. The working tree was clean and GitHub remained at `7138be8` through cleanup. No setup page was deployed.

Future sign-ins use the existing authenticator. Keep credentials, account identifiers, QR codes, enrollment secrets and session tokens out of the repository and logs.

## Access control

| ID | Requirement |
| --- | --- |
| SEC-01 | Disable public user registration. Provision only the intended administrator account. |
| SEC-02 | Require verified MFA (AAL2) for administrator-only reads and mutations. |
| SEC-03 | Enable RLS on every exposed application table. Anonymous visitors may read published content only. |
| SEC-04 | Administrator policies must match the intended authenticated user UUID, not merely the authenticated role. Apply USING and WITH CHECK as appropriate for each operation. |
| SEC-05 | Store unpublished images in a private bucket. Access requires authorized identity and MFA; public images can be read by anyone. Restrict all upload, update and deletion operations to the administrator with MFA. |
| SEC-06 | Publication and unpublication must maintain consistency between project state and image visibility; handle failures and shared assets. Previously downloaded files or cached copies cannot be recalled. |
| SEC-07 | Only the Supabase publishable key and project URL may appear in client configuration. Never include secret/service_role keys, passwords, session tokens or private assets in Git or frontend bundles. |
| SEC-08 | Validate uploads by allowed image type and size; sanitize rich-text rendering, restrict unsafe URLs and do not render untrusted HTML directly. |
| SEC-09 | Use HTTPS, provide a logout mechanism and avoid logging credentials or authentication tokens. |

## API and storage acceptance tests

| ID | Scenario | Expected result |
| --- | --- | --- |
| QA-SEC-01 | Anonymous SELECT on projects | Only published records returned. |
| QA-SEC-02 | Anonymous SELECT by known draft ID | No draft data returned. |
| QA-SEC-03 | Anonymous INSERT, UPDATE, DELETE | No unauthorized changes; verify persisted data independently. |
| QA-SEC-04 | Authenticated non-admin attempts private reads or writes | No protected data or changes. |
| QA-SEC-05 | Administrator session at AAL1 | No admin-only reads or writes. |
| QA-SEC-06 | Correct administrator at AAL2 | Authorized CRUD and draft reads succeed. |
| QA-SEC-07 | Direct anonymous request to a private image | No image returned. |
| QA-SEC-08 | Anonymous or non-admin upload, replacement or deletion | No storage mutation. |
| QA-SEC-09 | Public image read | Published asset available. |
| QA-SEC-10 | Publish, unpublish and simulate partial failure | Project and asset visibility remain consistent or safely recoverable. |
| QA-SEC-11 | Inspect public repository and built JavaScript | No privileged keys or credentials present. |
| QA-SEC-12 | Submit unsafe rich-text markup or invalid upload | Rejected or safely sanitized; no script execution. |

Test the API directly with anonymous, non-admin, admin AAL1 and admin AAL2 sessions. A hidden frontend control or an HTTP success code alone does not establish correct authorization. Verify response bodies and actual persisted state. Run negative tests in a dedicated non-production environment.
