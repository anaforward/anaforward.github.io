import { initDecoder } from './decode.mjs'
import { uploadEndpoint } from './endpoint.mjs'

const wasm = new URL('x86/magick.wasm', import.meta.resolve('@imagemagick/magick-wasm'))
await initDecoder(await Deno.readFile(wasm))

Deno.serve(uploadEndpoint({
  url: Deno.env.get('SUPABASE_URL'),
  publicKey: Deno.env.get('SUPABASE_ANON_KEY'),
  serviceKey: Deno.env.get('SUPABASE_SERVICE_ROLE_KEY'),
}))
