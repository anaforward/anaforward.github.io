import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { randomUUID } from 'node:crypto'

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
await upload('bucket', 'application/json', JSON.stringify({id:'portfolio', name:'portfolio', public:false}))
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
