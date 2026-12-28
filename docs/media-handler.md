# Media uploads on Supabase Edge

The [media-upload endpoint](../supabase/functions/media-upload/index.ts) runs on the existing Free organization. No separate image service or transformation API is needed. The [Free allowance](https://supabase.com/docs/guides/functions/pricing) includes 500,000 function invocations per month. Storage and bandwidth have separate quotas. Monitor usage before launch. Do not upgrade or enable a paid service without approval.

## Client contract

Send a POST to `/functions/v1/media-upload` on the Supabase project URL. Use the publishable key as `apikey`, the signed-in administrator's bearer access token, the exact image MIME type in `Content-Type`, a URI-encoded original name in `X-File-Name` and raw image bytes. The browser origin is restricted to `https://anaforward.github.io`. Gateway JWT verification and the database administrator UUID and MFA check are required. The server receives its credentials from the Edge environment. Never bundle them with the CMS.

A successful 201 response includes the media ID, name, MIME type, size and dimensions. The server assigns a new object path with overwrite disabled. It checks the byte count, filename, MIME, signatures and decoded pixels before registering the original bytes. Embedded metadata, including possible location information, is preserved. POST and OPTIONS are the only hosted methods. The deletion workflow remains isolated.

## Limits and testing

- The private `portfolio` bucket was created and verified on 2026-12-27 with a 5,000,000-byte limit and image/jpeg, image/png and image/webp. An enrolled administrator is still required to test authenticated hosted uploads.
- The [decoder](../supabase/functions/media-upload/decode.mjs) uses pinned ImageMagick WebAssembly. Sharp generates test fixtures only. The decoder guards against excessive memory, frame counts and images over 50 million pixels. [Edge worker limits](https://supabase.com/docs/guides/functions/limits) can reject complex or large originals even within the byte limit. Test representative originals with a hosted administrator before launch.
- Run `bash supabase/tests/run-api.sh` in a disposable environment. The [isolated suite](https://github.com/anaforward/anaforward.github.io/actions/runs/52190181207) uses the same upload handler and decoder with temporary Auth, MFA, database and Storage. The deployed endpoint was separately checked for allowed and rejected origins and anonymous denial.

## Recovery

A failed metadata commit triggers cancellation for the new reservation only. Cancellation returns a path only while the upload is pending. This protects a committed object if its response was lost. Inspect private.media_pending after interrupted requests. Confirm the worker has stopped before reconciling stale rows. No scheduled cleanup worker is active. Obtain approval before any potentially destructive cleanup. Never edit storage.objects directly or remove a file solely because a request failed.
