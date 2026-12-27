import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { randomUUID, createHmac } from 'node:crypto'

const config = JSON.parse(readFileSync(0, 'utf8'))
const api = 'http://127.0.0.1:54321'
assert.equal(config.API_URL, api)
assert.ok(config.PUBLISHABLE_KEY || config.ANON_KEY)
const db = 'postgresql://postgres:postgres@127.0.0.1:54322/postgres'
assert.ok(config.DB_URL === db, 'Expected disposable local database')
function sql(input) {
  return execFileSync('psql', ['-XAtq', '-v', 'ON_ERROR_STOP=1', db],
    { input, encoding: 'utf8' }).trim()
}
const test = readFileSync('portfolio_read_access.sql', 'utf8')
sql(test)
// Reuse the SQL test's guarded setup only inside the disposable stack.
const setup = test.split('  foreach visible in array')
assert.equal(setup.length, 2)
sql(setup[0] + "  update public.site_content set photo_media_id=m[9], photo_alt='Portrait'; end $test$;")
const draft = sql("select id from public.projects where status='draft';")
assert.match(draft, /^[a-f0-9-]{36}$/)
async function request(path, token, body) {
  const headers = { apikey: config.PUBLISHABLE_KEY || config.ANON_KEY, 'Content-Type': 'application/json' }
  if (token) headers.Authorization = 'Bearer ' + token
  const res = await fetch(api + path, { headers, redirect: 'error',
    method: body ? 'POST' : 'GET', body: JSON.stringify(body) })
  assert.equal(res.status, 200, path)
  return res.json()
}
const session = await request('/auth/v1/signup', null, {
  email: randomUUID() + '@example.com', password: randomUUID() + 'Aa1!'
})
assert.ok(session.access_token)
const user = await request('/auth/v1/user', session.access_token)
assert.equal(user.role, 'authenticated')
assert.equal(user.id, session.user.id)
assert.equal(sql('select count(*) from private.portfolio_admin;'), '0')

for (const published of [false, true]) {
  sql('update public.site_content set is_published=' + published + ';')
  for (const token of [null, session.access_token]) {
    const get = path => request('/rest/v1/' + path, token)
    for (const table of ['projects','project_versions','categories','tags','version_tags','content_blocks','block_images']) {
      assert.equal((await get(table)).length, 1, table)
    }
    assert.deepEqual(await get('projects?id=eq.' + draft), [])
    const media = await get('media?select=object_path&order=object_path')
    assert.deepEqual(media.map(row => row.object_path),
      published ? ['rls-1.png','rls-5.png','rls-9.png'] : ['rls-1.png','rls-5.png'])
    assert.deepEqual(await get('site_content?select=media(object_path)'),
      published ? [{media:{object_path:'rls-9.png'}}] : [])
    const rows = await get('projects?select=slug,project_versions(kind,title,categories(slug),media(object_path),version_tags(tags(slug)),content_blocks(block_images(media(object_path))))')
    assert.deepEqual(rows, [{slug:'rls-public', project_versions:[{
      kind:'live', title:'title1', categories:{slug:'cat1'}, media:{object_path:'rls-1.png'},
      version_tags:[{tags:{slug:'tag1'}}],
      content_blocks:[{block_images:[{media:{object_path:'rls-5.png'}}]}]
    }]}])
    console.log(token ? 'non-admin' : 'anonymous', {published}, 'passed')
  }
}

// Disposable stack only. Upload through Storage, never insert object rows.
async function upload(path, type, body) {
  const key = config.SERVICE_ROLE_KEY
  assert.ok(key)
  const response = await fetch(api + '/storage/v1/' + path, {
    method: 'POST', redirect: 'error', body,
    headers: { apikey: key, Authorization: 'Bearer ' + key, 'Content-Type': type }
  })
  assert.ok(response.ok, path + ' HTTP ' + response.status)
}
await upload('bucket', 'application/json', JSON.stringify({id:'portfolio', name:'portfolio', public:false, file_size_limit:5000000, allowed_mime_types:['image/jpeg','image/png','image/webp']}))
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=', 'base64')
for (const name of ['rls-3.png','rls-7.png']) await upload('object/portfolio/' + name, 'image/png', png)
assert.match(user.id, /^[a-f0-9-]{36}$/)
const project = "'" + draft + "'"
const working = "(select id from public.project_versions where kind='working' and project_id=" + project + ")"
sql(`
  update public.media set byte_size=${png.length}, width=1,height=1 where object_path in ('rls-3.png','rls-7.png');
  insert into private.portfolio_admin(user_id) values ('${user.id}');
  insert into public.content_blocks(version_id,position,type,rich_text)
    values(${working},1,'rich_text','{"type":"doc","content":[{"type":"paragraph","content":[{"type":"text","text":"Hello"}]}]}');
`)
// Exercise the identity gate with simulated claims under the migration owner.
function asAdmin(statement, aal='aal2', sub=user.id) {
  return sql(`set request.jwt.claims='{"sub":"${sub}","aal":"${aal}","role":"authenticated"}'; ${statement}`)
}
const publish = 'perform private.publish_project(' + project + ');'
const withdraw = 'perform private.unpublish_project(' + project + ');'
for (const action of [publish,withdraw]) {
  for (const role of ['anon','authenticated']) {
    assert.equal(sql(`select has_function_privilege('${role}','private.${action.includes('unpublish') ? 'unpublish' : 'publish'}_project(uuid)','EXECUTE');`),'f')
  }
  for (const [aal,sub] of [['aal1',user.id],['aal2',randomUUID()]]) {
    asAdmin(`do $$ begin ${action} raise exception 'Unexpected access'; exception when insufficient_privilege then null; end $$;`,aal,sub)
  }
}
const visible = () => request('/rest/v1/projects?id=eq.' + draft +
  '&select=*,project_versions(*,version_tags(*),content_blocks(*,block_images(*)))&project_versions.content_blocks.order=position', null)
const run = action => asAdmin('do $$ begin ' + action + ' end $$;')
run(publish)
const original = await visible()
assert.equal(original.length,1)
const [live] = original[0].project_versions
assert.equal(live.title,'title3')
assert.equal(live.version_tags.length,1)
assert.equal(live.content_blocks.length,2)
assert.equal(live.content_blocks[0].block_images[0].alt_text,'Image')
assert.equal(live.content_blocks[1].rich_text.content[0].content[0].text,'Hello')
sql(`update public.project_versions set title='Revised' where id=${working};`)
assert.deepEqual(await visible(),original)
for (const [change,expected] of [
  ["update public.project_versions set title=' ' where id=" + working,'Title, category, cover and cover description required'],
  ["update public.project_versions set external_url='https:///bad' where id=" + working,'Invalid external URL'],
  ["update public.content_blocks set type='diptych' where position=0 and version_id=" + working,'Invalid image count for diptych'],
  [`update public.content_blocks set rich_text='{"type":"doc","content":[{"type":"script"}]}' where position=1 and version_id=${working}`,'Invalid paragraph'],
  [`update public.block_images set alt_text='' where block_id in (select id from public.content_blocks where version_id=${working})`,'Image description required'],
  [`update public.block_images set media_id=(select id from public.media where object_path='rls-10.png') where block_id in (select id from public.content_blocks where version_id=${working})`,'Private asset missing or mismatched']
]) {
  asAdmin(`begin; ${change}; do $$ begin ${publish} raise exception 'Unexpected success';
    exception when raise_exception then if sqlerrm <> '${expected}' then raise; end if; end $$; commit;`)
  assert.deepEqual(await visible(),original)
  // Restore the working fixture from the unchanged public snapshot for the next case.
  sql(`update public.project_versions set title='Revised',external_url=null where id=${working};
    update public.content_blocks set type='full_image' where position=0 and version_id=${working};
    update public.content_blocks set rich_text='{"type":"doc","content":[{"type":"paragraph","content":[{"type":"text","text":"Hello"}]}]}' where position=1 and version_id=${working};
    update public.block_images set alt_text='Image',media_id=(select id from public.media where object_path='rls-7.png')
      where block_id in (select id from public.content_blocks where version_id=${working});`)
}
console.log('Publication authorization, working isolation and six rollback cases passed')
run(withdraw)
assert.deepEqual(await visible(),[])
assert.equal(sql('select count(*) from public.project_versions where project_id=' + project),'2')
assert.deepEqual(await request('/rest/v1/media?object_path=in.(rls-3.png,rls-7.png)',null),[])
run(publish)
const [revised] = await visible()
assert.equal(revised.slug, original[0].slug)
assert.equal(revised.first_published_at,original[0].first_published_at)
assert.equal(revised.project_versions[0].title,'Revised')
assert.notEqual(revised.project_versions[0].id,live.id)
console.log('Unpublish, hidden media, republish and stable URL passed')

// Real TOTP enrollment only against the throwaway Auth instance.
async function enroll(token) {
  const factor = await request('/auth/v1/factors',token,{factor_type:'totp',friendly_name:'Test'})
  const path = '/auth/v1/factors/' + factor.id
  const challenge = await request(path + '/challenge',token,{})
  const bits = [...factor.totp.secret.replace(/=+$/,'')].map(c =>
    'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'.indexOf(c).toString(2).padStart(5,'0')).join('')
  const key = Buffer.from(bits.match(/.{8}/g).map(byte => parseInt(byte,2)))
  const counter = Buffer.alloc(8)
  counter.writeBigUInt64BE(BigInt(Math.floor(Date.now()/30000)))
  const digest = createHmac('sha1',key).update(counter).digest()
  const code = String((digest.readUInt32BE(digest[19] & 15) & 0x7fffffff) % 1000000).padStart(6,'0')
  const result = await request(path + '/verify',token,{challenge_id:challenge.id,code})
  assert.ok(result.access_token)
  return result.access_token
}
async function call(path,token,method='GET',body) {
  const headers = {apikey:config.PUBLISHABLE_KEY || config.ANON_KEY}
  if (token) headers.Authorization = 'Bearer ' + token
  if (body) headers['Content-Type'] = Buffer.isBuffer(body) ? 'image/png' : 'application/json'
  return fetch(api + path,{method,headers,redirect:'error',body})
}
const rpc = (token,operation,target,payload={}) => call('/rest/v1/rpc/edit_project',token,'POST',
  JSON.stringify({operation,target,payload}))
const other = await request('/auth/v1/signup',null,{
  email:randomUUID()+'@example.com',password:randomUUID()+'Aa1!'
})
const stranger = await enroll(other.access_token)
const empty = {changes:[]}
const fields = fields => ({op:'fields',fields})
const addBlock = (position,block) => ({op:'add_block',fields:{...block,position}})
const versions = async id => request('/rest/v1/project_versions?project_id=eq.'+id+
  '&select=*,version_tags(tag_id),content_blocks(*,block_images(*))&content_blocks.order=position&content_blocks.block_images.order=position',admin)
const version = async (id,kind='working') => (await versions(id)).find(v=>v.kind===kind)
async function command(id,op,body={}) {
  const {revision} = await version(id)
  return rpc(admin,op,id,{revision,...body})
}
const save = (id,...changes) => command(id,'save',{changes})
for (const token of [null,session.access_token,stranger]) {
  for (const action of ['save','publish','unpublish','restore','clear']) {
    const response = await rpc(token,action,draft,empty)
    assert.ok([401,403].includes(response.status),action+' denial '+response.status)
  }
}
const admin = await enroll(session.access_token)
const create = await rpc(admin,'save',null,empty)
assert.equal(create.status,200)
const newId = await create.json()
assert.deepEqual(await request('/rest/v1/projects?id=eq.'+newId,null),[])
const doc = {title:'CMS revision',cover_alt:'Cover',category_id:live.category_id,
  cover_media_id:live.cover_media_id,tags:[live.version_tags[0].tag_id],
  blocks:[{type:'full_image',images:[{media_id:live.content_blocks[0].block_images[0].media_id,alt_text:'Detail'}]}]}
const {blocks,tags,...metadata} = doc
const initial = await version(draft)
assert.equal((await save(draft,fields(metadata),
  {op:'edit_image',id:initial.content_blocks[0].block_images[0].id,fields:{alt_text:'Detail'}})).status,200)
assert.deepEqual(await visible(),[revised])
assert.equal((await command(draft,'save',{...empty,status:'published'})).status,400)
assert.equal((await command(draft,'save',{...empty,blocks:[{type:'full_image',images:[{}]}]})).status,400)
assert.equal((await command(draft,'publish')).status,200)
const [published] = await visible()
assert.equal(published.project_versions[0].title,doc.title)
assert.equal(published.project_versions[0].content_blocks[0].block_images[0].alt_text,'Detail')
assert.equal(published.project_versions[0].version_tags[0].tag_id,doc.tags[0])
assert.equal(published.slug,revised.slug)
console.log('Real MFA, role denials, draft creation, atomic edits and publication passed')
const object = '/storage/v1/object/portfolio/'
const download = async (token,name) => {
  const response = await call(object+name,token)
  assert.equal(response.status,200)
  assert.deepEqual(Buffer.from(await response.arrayBuffer()),png)
}
await download(null,'rls-3.png')
for (const token of [null,stranger,admin]) {
  const direct = await call('/rest/v1/projects?id=eq.'+draft,token,'PATCH',JSON.stringify({status:'unpublished'}))
  assert.ok([401,403].includes(direct.status))
  for (const [method,name] of [['POST','new.png'],['PUT','rls-3.png'],['DELETE','rls-3.png']]) {
    const response = await call(object+name,token,method,method==='DELETE'?undefined:png)
    assert.ok([400,401,403,404].includes(response.status),method+' '+response.status)
  }
}
await download(null,'rls-3.png')
assert.equal((await command(draft,'unpublish')).status,200)
for (const token of [null,stranger,session.access_token]) {
  const response = await call(object+'rls-3.png',token)
  assert.ok([400,401,403,404].includes(response.status),'withdrawn asset '+response.status)
}
await download(admin,'rls-3.png')
assert.equal((await command(draft,'publish')).status,200)
await download(null,'rls-7.png')
console.log('Private binary downloads, withdrawal, republishing and direct mutation denials passed')

// Run the server handler against actual local Auth, PostgREST and Storage.
const {mediaHandler,uploadEndpoint} = await import('./media/handler.mjs')
const {createRequire} = await import('node:module')
const sharp = createRequire(new URL('./media/handler.mjs',import.meta.url))('sharp')
const options = {url:api,publicKey:config.PUBLISHABLE_KEY || config.ANON_KEY,serviceKey:config.SERVICE_ROLE_KEY}
const handle = mediaHandler(options)
const endpoint = uploadEndpoint(options)
const checkMethod = (method,origin) => endpoint(new Request('https://localhost/media-upload',{method,headers:{origin}}))
assert.equal((await checkMethod('OPTIONS','https://untrusted.invalid')).status,403)
assert.equal((await checkMethod('DELETE','https://anaforward.github.io')).status,405)
const preflight = await checkMethod('OPTIONS','https://anaforward.github.io')
assert.equal(preflight.status,204)
assert.equal(preflight.headers.get('access-control-allow-origin'),'https://anaforward.github.io')
assert.equal((await checkMethod('POST','https://anaforward.github.io')).status,401)
console.log('Upload-only endpoint, restricted origin and preflight passed')
function sendFile(bytes,name='test.png',type='image/png',token=admin,handler=endpoint) {
  return handler(new Request('https://localhost/media',{method:'POST',body:bytes,
    headers:{authorization:'Bearer '+token,'content-type':type,'x-file-name':encodeURIComponent(name)}}))
}
const remove = (id,handler=handle,token=admin) => handler(new Request('https://localhost/media?id='+id,
  {method:'DELETE',headers:{authorization:'Bearer '+token}}))
for (const token of [stranger,session.access_token]) {
  assert.equal((await sendFile(png,'test.png','image/png',token)).status,403)
  assert.equal((await remove(live.cover_media_id,handle,token)).status,403)
}
assert.equal((await call('/rest/v1/rpc/media_transition',admin,'POST',
  JSON.stringify({action:'remove',asset:live.cover_media_id,details:{}}))).status,403)
const sample = sharp({create:{width:12,height:8,channels:3,background:'#253941'}})
const samples = {png:await sample.png().toBuffer(),jpeg:await sample.jpeg().toBuffer(),webp:await sample.webp().toBuffer()}
for (const file of [Buffer.from('<svg/>'),Buffer.from('GIF89a'),samples.jpeg,
  Buffer.concat([samples.png.subarray(0,32),samples.png.subarray(-12)])]) {
  assert.equal((await sendFile(file)).status,415)
}
assert.equal((await sendFile(samples.png,'image.svg')).status,415)
assert.equal((await sendFile(samples.png,'image.png','image/jpeg')).status,415)
assert.equal((await sendFile(Buffer.alloc(5000001))).status,413)
assert.equal((await sendFile(Buffer.alloc(5000000))).status,415)
for (const [format,bytes] of Object.entries(samples)) {
  const response = await sendFile(bytes,'Original.'+format,'image/'+format)
  assert.equal(response.status,201,format+' upload '+response.status)
  const item = await response.json()
  assert.equal(item.width,12)
  assert.equal(item.height,8)
  const [record] = await request('/rest/v1/media?id=eq.'+item.id,admin)
  assert.equal(record.byte_size,bytes.length)
  assert.deepEqual(Buffer.from(await (await call(object+record.object_path,admin)).arrayBuffer()),bytes)
  assert.equal((await remove(item.id)).status,200)
  assert.equal(sql("select count(*) from storage.objects where name='"+record.object_path+"'"),'0')
}
console.log('Binary validation, MFA, original JPEG/PNG/WebP bytes and size checks passed')
const failAt = part => mediaHandler({...options,send:(url,init) =>
  (part==='delete' ? init.method==='DELETE' : url.endsWith('/media_transition') && JSON.parse(init.body).action==='commit')
    ? new Response(null,{status:503}) : fetch(url,init)})
assert.equal((await sendFile(samples.png,'test.png','image/png',admin,failAt('commit'))).status,502)
assert.equal(sql('select count(*) from private.media_pending'),'0')
const shared = await (await sendFile(samples.png)).json()
const documentChanges = cover_media_id => [fields({...metadata,cover_media_id}),
  {op:'add_tag',id:tags[0]},addBlock(0,blocks[0])]
assert.equal((await save(newId,...documentChanges(shared.id))).status,200)
assert.equal((await remove(shared.id)).status,409)
assert.equal((await command(newId,'publish')).status,200)
assert.equal((await command(newId,'clear',{confirm_clear:true})).status,200)
assert.equal((await remove(shared.id)).status,409)
assert.equal((await command(newId,'unpublish')).status,200)
assert.equal((await remove(shared.id)).status,409)
assert.equal((await save(newId,...documentChanges(metadata.cover_media_id))).status,200)
assert.equal((await command(newId,'publish')).status,200)
assert.equal((await remove(shared.id,failAt('delete'))).status,503)
assert.equal(sql("select count(*) from private.media_pending where state='remove'"),'1')
assert.equal((await remove(shared.id)).status,200)
assert.equal(sql('select count(*) from private.media_pending'),'0')
assert.equal((await remove(live.content_blocks[0].block_images[0].media_id)).status,409)
assert.equal((await remove(sql('select photo_media_id from public.site_content'))).status,409)
console.log('Draft, live, withdrawn, block and site references protected. Cleanup retry passed')

// Draft safety. IDs change on recovery, so compare editorial content and order.
function editorial(v) {
  return JSON.parse(JSON.stringify(v,(key,value) =>
    ['id','version_id','block_id','kind','revision','updated_at'].includes(key) ? undefined : value))
}
async function status(response,expected=200) {
  const r = await response
  if (r.status!==expected) {
    const message = (await r.json().catch(()=>({}))).message
    assert.fail('Expected '+expected+', received '+r.status+': '+message)
  }
}
const aurora = await (await rpc(admin,'save',null,empty)).json()
assert.equal((await version(aurora)).title,'')
assert.equal(await version(aurora,'recovery'),undefined)
await status(command(aurora,'restore'),400)
const image = {media_id:metadata.cover_media_id,alt_text:'Aurora',caption:'Layout',credits:'Ana'}
const galleries = Array.from({length:15},(_,position)=>addBlock(position,{
  type:position<3?'gallery':'framed_image',
  images:position<3?[image,{...image,caption:'Second'}]:[image]}))
await status(save(aurora,fields({title:'Aurora',year:2026}),{op:'add_tag',id:tags[0]},...galleries))
const originalDraft = await version(aurora)
const originalBackup = await version(aurora,'recovery')
assert.equal(originalDraft.content_blocks.length,15)
for (const incomplete of [{},{blocks:[],tags:[]},{blocks:originalDraft.content_blocks.slice(1),tags:[]},
  {changes:[{op:'remove_block'}]}, {changes:[fields({status:'published'})]}]) {
  await status(command(aurora,'save',incomplete),400)
}
await status(command(aurora,'clear'),400)
await status(command(aurora,'clear',{confirm_clear:'true'}),400)
await status(save(aurora,...originalDraft.content_blocks.map(b=>({op:'remove_block',id:b.id}))),400)
await status(save(aurora,fields({title:'Aurora'})))
await status(save(aurora))
assert.deepEqual(await version(aurora),originalDraft)
assert.deepEqual(await version(aurora,'recovery'),originalBackup)
// Failed batch after actual edits must restore both copies.
await status(save(aurora,fields({title:'Lost update'}),{op:'remove_block',id:originalDraft.content_blocks[0].id},
  {op:'remove_block',id:published.project_versions[0].content_blocks[0].id}),400)
assert.deepEqual(await version(aurora),originalDraft)
assert.deepEqual(await version(aurora,'recovery'),originalBackup)
console.log('DS-01/02/04/11: 15 blocks, missing gallery, no-op, transactional failure and incomplete draft passed')

const race = await Promise.all(['Tab A','Tab B'].map(title=>rpc(admin,'save',aurora,
  {revision:originalDraft.revision,changes:[fields({title})]})))
assert.deepEqual(race.map(r=>r.status).sort(),[200,409])
const winner = await version(aurora)
assert.equal(winner.title,race[0].ok?'Tab A':'Tab B')
assert.deepEqual(winner.content_blocks,originalDraft.content_blocks)
assert.deepEqual(editorial(await version(aurora,'recovery')),editorial(originalDraft))
for (const action of ['save','restore','clear','publish','unpublish']) {
  await status(rpc(admin,action,aurora,{revision:originalDraft.revision,confirm_clear:true}),409)
}
await status(rpc(admin,'save',aurora,empty),409)
await status(command(aurora,'clear',{confirm_clear:true}))
assert.equal((await version(aurora)).content_blocks.length,0)
await status(command(aurora,'restore'))
assert.deepEqual(editorial(await version(aurora)),editorial(winner))
assert.equal((await version(aurora,'recovery')).content_blocks.length,0)
assert.notEqual((await version(aurora)).revision,winner.revision)
assert.equal((await versions(aurora)).length,2)
console.log('DS-03/06/07: concurrent writers, stale commands, confirmed clear and reversible restore passed')

const current = await version(aurora)
const first = current.content_blocks[0]
const placement = first.block_images[0]
await status(save(aurora,{op:'remove_image',id:placement.id}))
const expected = structuredClone(current)
expected.content_blocks[0].block_images.shift()
assert.deepEqual(editorial(await version(aurora)),editorial(expected))
await status(command(aurora,'restore'))
assert.deepEqual(editorial(await version(aurora)),editorial(current))
const beforeLive = await visible()
await status(save(draft,fields({title:'Private changes'})))
await status(command(draft,'restore'))
assert.deepEqual(await visible(),beforeLive)
for (const token of [null,stranger,session.access_token]) {
  assert.deepEqual(await request('/rest/v1/project_versions?kind=eq.recovery',token),[])
}
console.log('DS-08/12: public snapshot unchanged, recovery hidden and single placement removal passed')

const protectedAsset = await (await sendFile(samples.png)).json()
await status(save(aurora,fields({cover_media_id:protectedAsset.id})))
await status(save(aurora,fields({cover_media_id:null})))
assert.equal((await version(aurora,'recovery')).cover_media_id,protectedAsset.id)
await status(remove(protectedAsset.id),409)
await status(save(aurora,fields({year:2025})))
await status(remove(protectedAsset.id))
const protectedBlock = await (await sendFile(samples.png)).json()
await status(save(aurora,addBlock(15,{type:'full_image',images:[{media_id:protectedBlock.id}]})))
await status(command(aurora,'clear_blocks',{confirm_clear:true}))
assert.equal((await version(aurora)).year,2025)
await status(remove(protectedBlock.id),409)
await status(command(aurora,'restore'))
assert.equal((await version(aurora)).content_blocks[15].block_images[0].media_id,protectedBlock.id)
console.log('DS-10: recovery-only cover and block assets protected, expired reference released')
