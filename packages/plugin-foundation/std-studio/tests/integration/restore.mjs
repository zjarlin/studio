import assert from 'node:assert/strict'
import { Database } from 'bun:sqlite'
import { createHash } from 'node:crypto'
import { pipeline } from 'node:stream/promises'
import { createWriteStream, createReadStream } from 'node:fs'

const path = '/tmp/restore.sqlite'
const origin = 'http://127.0.0.1:3000'
const password = crypto.randomUUID()
await pipeline(process.stdin, createWriteStream(path, { flags: 'wx', mode: 0o600 }))
const hash = createHash('sha256')
for await (const chunk of createReadStream(path)) { hash.update(chunk) }
assert.equal(hash.digest('hex'), process.env.SNAPSHOT_SHA, '备份摘要不匹配，拒绝启动')

const db = new Database(path, { readonly: true })
assert.deepEqual(db.query('PRAGMA integrity_check').values(), [['ok']], '快照完整性检查失败')
assert.equal(db.query('PRAGMA foreign_key_check').values().length, 0, '存在失效外键')
const installed = db.query(`SELECT i.id,i.sha256,i.enabled,a.version FROM runtime_plugin_installation i
  LEFT JOIN runtime_plugin_artifact a ON a.id=i.id AND a.sha256=i.sha256 ORDER BY i.id`).all()
for (const id of ['std-plugin-scada', 'std-plugin-iot', 'std-plugin-mobile']) {
  assert(installed.some(item => item.id === id && item.enabled === 1), `备份未启用 ${id}`)
}
let count = 0
for (const row of db.query('SELECT archive,sha256 FROM runtime_plugin_artifact').iterate()) {
  assert.equal(createHash('sha256').update(row.archive).digest('hex'), row.sha256, '历史制品损坏')
  count++
}
db.close()
console.log(`快照、外键与 ${count} 个制品摘要校验通过`)

async function login(server) {
  for (let attempt = 0; attempt < 300; attempt++) {
    assert.equal(server.exitCode, null, '底座进程提前退出')
    const health = await fetch(origin + '/health', { signal: AbortSignal.timeout(2000) }).catch(() => null)
    if (health?.ok) { break }
    await Bun.sleep(100)
  }
  const res = await fetch(origin + '/api/login', { method: 'POST', headers: { origin }, body: password })
  assert.equal(res.status, 200, '临时管理员登录失败')
  return res.headers.get('set-cookie').split(';')[0]
}

async function verify(cookie) {
  async function get(route) {
    const res = await fetch(origin + route, { headers: { cookie }, redirect: 'error', signal: AbortSignal.timeout(30000) })
    assert.equal(res.status, 200, `恢复后读取 ${route} 失败`)
    return res
  }
  const { plugins } = await (await get('/api/market')).json()
  assert.equal(plugins.filter(p => p.installed).length, installed.length)
  for (const item of installed) {
    const p = plugins.find(p => p.id === item.id)
    assert(p?.installed && p.version === item.version && p.sha256 === item.sha256, `${item.id} 版本不一致`)
    assert.equal(p.active, Boolean(item.enabled), `${item.id} 激活状态不一致`)
    if (p.active && p.frontend) {
      const module = await get(`/modules/${p.id}/${p.sha256}/index.mjs`)
      assert.match(module.headers.get('content-type'), /javascript/)
      assert((await module.arrayBuffer()).byteLength > 0)
    }
    console.log(p.id, p.version, p.active ? '已激活' : '已停用')
  }
  const iot = await (await get('/api/plugins/iot/device-data/page?pageSize=20')).json()
  const state = await (await get('/api/plugins/iot/scada-asset/state')).json()
  const mobile = await (await get('/api/plugins/mobile/overview')).json()
  assert(Array.isArray(iot.list) && Number.isInteger(iot.total), '遥测分页格式异常')
  assert(Array.isArray(state.assets) && typeof state.revision === 'string', '画面工作区格式异常')
  assert(Array.isArray(mobile.screens) && Array.isArray(mobile.recent.list), '移动工作台格式异常')
  assert.equal(mobile.recent.total, iot.total, '移动端与采集端采样总数不一致')
  console.log('断网恢复通过：登录、插件版本、前端模块、遥测、画面、移动工作台')
  return createHash('sha256').update(JSON.stringify([iot,state,mobile])).digest('hex')
}

async function upgrade(cookie, sha256) {
  const bytes = await Bun.file('/upgrade.stdplug').arrayBuffer()
  assert.equal(createHash('sha256').update(new Uint8Array(bytes)).digest('hex'), sha256, '升级制品摘要不匹配')
  const response = await fetch(origin + '/api/upload', {
    method: 'POST', headers: { origin, cookie, 'x-artifact-sha256': sha256 }, body: bytes,
    signal: AbortSignal.timeout(120000), redirect: 'error',
  })
  assert.equal(response.status, 200, '制品上传或激活失败')
  const receipt = await response.json()
  assert.equal(receipt.sha256, sha256)
  const current = installed.find(item => item.id === receipt.id)
  assert(current?.enabled && Bun.semver.order(receipt.version, current.version) > 0, '须提供已启用插件的更高版本')
  console.log(`自动升级 ${receipt.id} ${current.version} → ${receipt.version}`)
  Object.assign(current, {version: receipt.version, sha256})
}

async function run(candidate) {
  const server = Bun.spawn([process.execPath, '--no-install', 'backend/server.ts'], {
    env: { PATH: process.env.PATH, STD_DATABASE_URL: `sqlite:${path}`, ADMIN_PASSWORD: password },
    stdout: 'ignore', stderr: 'ignore',
  })
  try {
    const cookie = await login(server)
    const before = await verify(cookie)
    if (candidate) {
      await upgrade(cookie, candidate)
      assert.equal(await verify(cookie), before, '升级后业务响应变化')
    }
    return before
  } finally {
    server.kill()
    await server.exited
  }
}

const baseline = await run(process.env.UPGRADE_SHA)
if (process.env.UPGRADE_SHA) {
  assert.equal(await run(), baseline, '重启后业务响应变化')
  console.log('升级及重启后业务响应摘要一致')
}
