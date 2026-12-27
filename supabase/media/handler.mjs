// Server-only Fetch handler. Configuration comes from trusted runtime secrets.
import sharp from 'sharp'
import { randomUUID } from 'node:crypto'

const limit = 5_000_000
const formats = new Map([['jpg','jpeg'],['jpeg','jpeg'],['png','png'],['webp','webp']])
const reply = (status, data) => Response.json(data,{status})
const error = status => { throw Object.assign(new Error('Media request rejected'),{status}) }

async function inspect(req) {
  const name = decodeURIComponent(req.headers.get('x-file-name') || '').trim()
  const match = /^([^/\\\x00-\x1f]{1,180})\.(jpg|jpeg|png|webp)$/i.exec(name)
  const format = match && formats.get(match[2].toLowerCase())
  const mime = 'image/'+format
  if (!format || req.headers.get('content-type') !== mime || !req.body) error(415)
  if (Number(req.headers.get('content-length')) > limit) error(413)
  const chunks = []
  let size = 0
  for await (const chunk of req.body) {
    size += chunk.length
    if (size > limit) error(413)
    chunks.push(chunk)
  }
  const bytes = Buffer.concat(chunks,size)
  // Reject other formats before invoking any image parser.
  if (format==='jpeg' && (bytes[0]!==255 || bytes[1]!==216 || bytes.at(-2)!==255 || bytes.at(-1)!==217)
    || format==='png' && (bytes.subarray(0,8).toString('hex')!=='89504e470d0a1a0a'
      || bytes.subarray(-12).toString('hex')!=='0000000049454e44ae426082')
    || format==='webp' && (size<12 || bytes.toString('latin1',0,4)!=='RIFF'
      || bytes.toString('latin1',8,12)!=='WEBP' || bytes.readUInt32LE(4)!==size-8)) error(415)
  try {
    const image = sharp(bytes,{failOn:'warning',limitInputPixels:50_000_000,animated:true})
    const meta = await image.metadata()
    if (meta.format!==format) error(415)
    await image.stats() // Decode pixels rather than relying on header metadata.
    return {bytes,details:{name,mime,size,width:meta.width,height:meta.pageHeight || meta.height}}
  } catch { error(415) }
}

export function mediaHandler({url,publicKey,serviceKey,send=fetch}) {
  if (!url || !publicKey || !serviceKey) throw new Error('Missing media configuration')
  const service = {apikey:serviceKey,authorization:'Bearer '+serviceKey}
  const json = {'content-type':'application/json'}
  async function transition(action,asset,details={}) {
    const res = await send(url+'/rest/v1/rpc/media_transition',{method:'POST',redirect:'error',
      headers:{...service,...json},body:JSON.stringify({action,asset,details})})
    if (!res.ok) {
      if (res.status===409 && (await res.json()).code==='23503') error(409)
      error(502)
    }
    return res.json()
  }
  const storage = url+'/storage/v1/object/portfolio'
  async function cleanup(id,path) {
    const res = await send(storage,{method:'DELETE',redirect:'error',headers:{...service,...json},
      body:JSON.stringify({prefixes:[path]})})
    if (!res.ok || !await transition('done',id)) error(503)
  }
  return async req => {
    try {
      const authorization = req.headers.get('authorization')
      if (!authorization?.startsWith('Bearer ')) error(401)
      const access = await send(url+'/rest/v1/rpc/media_admin',{method:'POST',redirect:'error',
        headers:{apikey:publicKey,authorization,...json},body:'{}'})
      if (!access.ok || await access.json()!==true) error(403)
      if (req.method==='DELETE') {
        const id = new URL(req.url).searchParams.get('id')
        if (!/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(id)) error(400)
        const path = await transition('remove',id)
        if (!path) error(404)
        await cleanup(id,path)
        return reply(200,{id})
      }
      if (req.method!=='POST') error(405)
      const {bytes,details} = await inspect(req)
      const id = randomUUID()
      const path = await transition('reserve',id,details)
      try {
        const upload = await send(storage+'/'+path,{method:'POST',redirect:'error',body:bytes,
          headers:{...service,'content-type':details.mime,'x-upsert':'false'}})
        if (!upload.ok) error(502)
        await transition('commit',id,details)
        return reply(201,{id,...details})
      } catch {
        const pending = await transition('cancel',id)
        if (pending) await cleanup(id,pending)
        error(502)
      }
    } catch (e) {
      return reply([400,401,403,404,405,409,413,415,502,503].includes(e.status)?e.status:502,
        {error:'Media request failed'})
    }
  }
}
