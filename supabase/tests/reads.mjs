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
