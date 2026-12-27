# Media handler

This server-only Node module is exercised by `bash supabase/tests/run-api.sh` in a disposable stack. It has no hosted endpoint yet. GitHub Pages cannot run it. Before rollout, choose a trusted Node runtime with native Sharp support, HTTPS, request limits, restricted origins and server-only secrets. Never bundle the handler or its configuration into the CMS.

Create the private `portfolio` bucket through the Storage API with a 5,000,000-byte limit and only image/jpeg, image/png and image/webp. The hosted editing and media migrations were applied on 2026-12-27. Pass the fixed Supabase URL, public key and server credential to `mediaHandler({url, publicKey, serviceKey})`. The resulting function accepts a Fetch Request. Both operations require the administrator's bearer access token with MFA.

- POST sends raw bytes with Content-Type and a URI-encoded original name in X-File-Name. The handler checks actual byte count, filename, MIME, signatures and decoded pixels. It keeps original bytes, including embedded metadata. A 50-million-pixel decoder limit bounds memory use. Review it for large originals before rollout.
- DELETE takes an id query parameter. A 409 means the image is still referenced. A 503 during Storage removal leaves a pending entry. Retry the same ID. The database row is removed before the object, so no new references can appear during removal.
- A failed upload commit triggers cancellation. Cancellation only returns a path if the upload is still pending. This protects a committed object if its response was lost.

## Recovery

Inspect private.media_pending after interrupted requests. For an old upload, first confirm its worker has stopped. Use the server-only cancel transition with its UUID, then remove the returned path through Storage and acknowledge with done. For remove entries retry DELETE. Never delete an object based only on an error response or edit storage.objects directly. Reconcile stale entries before launch. There is no scheduled cleanup worker.
