import { mediaHandler } from './handler.mjs'

const origin = 'https://anaforward.github.io'
const cors = {
  'Access-Control-Allow-Origin':origin,
  'Access-Control-Allow-Methods':'POST, OPTIONS',
  'Access-Control-Allow-Headers':'authorization, apikey, x-client-info, content-type, x-file-name',
  'Cache-Control':'no-store',
  'Vary':'Origin'
}

export function uploadEndpoint(options) {
  const handle = mediaHandler(options)
  return async request => {
    const source = request.headers.get('origin')
    if (source && source !== origin) return new Response(null,{status:403})
    if (request.method==='OPTIONS') return new Response(null,{status:204,headers:cors})
    // File deletion is deliberately unavailable on this upload endpoint.
    if (request.method!=='POST') return new Response(null,{status:405,headers:cors})
    const result = await handle(request)
    return new Response(result.body,{status:result.status,headers:{...cors,'Content-Type':'application/json'}})
  }
}
