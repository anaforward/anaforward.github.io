// Node test adapter. The hosted endpoint uses the same decoder and handler.
import { readFile } from 'node:fs/promises'
import { initDecoder } from '../functions/media-upload/decode.mjs'
await initDecoder(await readFile(new URL('x86/magick.wasm',import.meta.resolve('@imagemagick/magick-wasm'))))
export { mediaHandler } from '../functions/media-upload/handler.mjs'
export { uploadEndpoint } from '../functions/media-upload/endpoint.mjs'
