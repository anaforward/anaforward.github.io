# Draft safety · Project Aurora

**One step back.** After a changed save, the previous draft is available until the next changed save. Restore exchanges the two private copies. Visitors see the existing live snapshot until an explicit publication or withdrawal.

## Walkthrough

Imagine three galleries among 15 blocks. You change the title, leave for lunch, and come back to an older tab.

| What you do | Working draft | Recovery copy | Visitors see |
|---|---|---|---|
| Start with a published project | Aurora · 15 blocks | — | Aurora · 15 blocks |
| Save the title in tab A | Aurora II · 15 | Aurora · 15 | Aurora · 15 |
| Save from stale tab B | **Conflict** · Aurora II · 15 | Aurora · 15 | Aurora · 15 |
| Reload and accidentally submit an empty form | **Rejected** · Aurora II · 15 | Aurora · 15 | Aurora · 15 |
| Confirm Clear blocks | Aurora II · 0 | Aurora II · 15 | Aurora · 15 |
| Restore previous draft | **Aurora II · 15** | Aurora II · 0 | Aurora · 15 |

An unchanged autosave does not consume the recovery slot. A second real change replaces the older backup. Permanent project deletion still removes every version. A recovery copy cannot recover unsaved typing.

## Acceptance checklist

Run `bash supabase/tests/run-api.sh` from the repository root in an isolated environment with Docker, Node 22+, npm and psql. The [automated suite](../supabase/tests/reads.mjs) creates its own users, MFA factors and private images. Never run fixtures against hosted data. Repeat the browser scenarios during M08 and M09.

| ID | Try this | Expected result | Coverage |
|---|---|---|---|
| DS-01 | Submit an empty form over 15 blocks or remove every block without confirmation | All 15 and the previous backup survive | API |
| DS-02 | Omit a gallery from a three-gallery form, then save only a new title | Reject the incomplete replacement. A title edit preserves every gallery | API |
| DS-03 | Save different titles from two tabs at the same revision | Exactly one succeeds. The other receives 409 and keeps its unsent edits for review | API race. Browser retention pending |
| DS-04 | Interrupt a save after an edit, then disconnect the network during another save | Reject failed batches atomically. After a lost response, reload and reconcile before retrying. Keep local edits while offline | Database rollback covered. Browser disconnect and local retry pending |
| DS-05 | Remove a gallery and click Undo | Restore the gallery in its original position, including captions | Browser Undo pending |
| DS-06 | Save an unwanted change, then restore | Restore fields, labels, ordered blocks and image placements. The displaced draft is now recoverable | API |
| DS-07 | Clear a populated draft with and without confirmation | Only an explicit confirmed command succeeds. Restore returns all 15 blocks | API. Confirmation dialog pending |
| DS-08 | Edit and restore a published project | The entire public response stays identical. No recovery rows appear to visitors or non-admins | API |
| DS-09 | Close the browser while offline and reopen on the same device | Offer to review or recover unsent work after authentication. Check sign-out isolation | Browser storage and privacy review pending |
| DS-10 | Delete an image used only by recovery | Block deletion for covers and block images. Allow removal once no references remain | API and Storage |
| DS-11 | Create an incomplete draft | Save without a title, cover, category or initial backup | API |
| DS-12 | Remove one placement of a photograph used twice | Preserve the other placement, captions, order and original file | API |

## CMS integration rules

Read the working version and its nested content in one request. Keep its revision with the form. Never fetch a fresh revision to force a stale save through. Submit only intentional changes. Never infer removals from missing form items. Do not generate clear commands during autosave. Show a separate confirmation for clearing all blocks or the entire draft.

Wait for the result before sending the next save. After success, reload the saved version and reconcile edits made during the request. If the result is unknown, fetch the stored draft before retrying. Do not retry creation blindly. Following a conflict, keep the local form available for review. After restore, refresh all IDs. Preserve pending local edits separately from server recovery.
