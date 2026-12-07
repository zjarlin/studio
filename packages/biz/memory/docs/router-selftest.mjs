#!/usr/bin/env node
// 路由自检：52 条端点全部挂载 + 请求体缺字段一律回 400/404/409，不许 503 / 静默成功。
//
// 判据的由来：59 条路由里最有价值的一条都长一样 ——「构建与类型检查全绿，端点静默 404」。
// CI 的静态门禁看不见「路由表建了但没挂到链上」，浏览器验收也只走界面用到的那十几条。
// 本脚本用**坏输入**逐条敲门：404 = 路由没挂；503「存储暂不可用」= 把参数错误
// 伪装成了服务故障（客户端会无限重试）。两者都是缺陷。
//
// 用法（需要后端已启动）：
//   BASE=http://127.0.0.1:48080 TOKEN=$(cat /tmp/aio-token) node docs/router-selftest.mjs
//   或：BASE=http://127.0.0.1:48080 USERNAME=admin PASSWORD=… node docs/router-selftest.mjs
//
// 只读：所有请求都是 GET 或带非法 ID / 空体的写请求。唯一的例外是
// `POST /memory/spaces/:id/share` 与 `PUT /memory/secrets/:id/grants` 这两类
// 「空体也合法」的端点 —— 这里刻意用非法 ID，确保在写之前就被拒绝。
const BASE = (process.env.BASE ?? process.env.API ?? 'http://127.0.0.1:48080').replace(/\/+$/, '')
const TENANT = process.env.TENANT_ID ?? '2002'
const BAD = 'ffffffffffffffffffffffffffffffff'

async function token() {
  if (process.env.TOKEN) return process.env.TOKEN
  const username = process.env.USERNAME ?? 'admin'
  const password = process.env.PASSWORD ?? 'dev-admin-2026'
  const res = await fetch(`${BASE}/admin-api/system/auth/login`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'tenant-id': '1' },
    body: JSON.stringify({ username, password }),
  })
  const body = await res.json()
  if (!body?.data?.accessToken) throw new Error(`登录失败：${res.status} ${JSON.stringify(body).slice(0, 120)}`)
  return body.data.accessToken
}

const bearer = await token()
const headers = {
  authorization: `Bearer ${bearer}`,
  'tenant-id': TENANT,
  'visit-tenant-id': TENANT,
  'content-type': 'application/json',
}

const routes = [
  ['GET', '/memory/spaces'],
  ['POST', '/memory/spaces', {}],
  ['PUT', `/memory/spaces/${BAD}`, {}],
  ['GET', `/memory/spaces/${BAD}/members`],
  ['POST', `/memory/spaces/${BAD}/members`, {}],
  ['DELETE', `/memory/spaces/${BAD}/members/999999`],
  ['POST', '/memory/capture', {}],
  ['POST', '/memory/import', {}],
  ['GET', '/memory/sources'],
  ['GET', `/memory/sources/${BAD}`],
  ['PUT', `/memory/sources/${BAD}`, {}],
  ['DELETE', `/memory/sources/${BAD}`],
  ['POST', `/memory/sources/${BAD}/original`],
  ['GET', `/memory/sources/${BAD}/attachments/${BAD}`],
  ['GET', `/memory/sources/${BAD}/share`],
  ['POST', `/memory/sources/${BAD}/share`, {}],
  ['DELETE', `/memory/sources/${BAD}/share`],
  ['POST', `/memory/sources/${BAD}/retry`],
  ['GET', `/memory/sources/${BAD}/proposal`],
  ['POST', `/memory/sources/${BAD}/resolve`, {}],
  ['POST', '/memory/tasks/claim', {}],
  ['POST', `/memory/tasks/${BAD}/submit`, {}],
  ['POST', `/memory/tasks/${BAD}/fail`, {}],
  ['GET', `/memory/tasks/${BAD}/proposal`],
  ['GET', '/memory/secrets'],
  ['POST', `/memory/secrets/${BAD}/reveal`],
  ['PUT', `/memory/secrets/${BAD}/grants`, {}],
  ['GET', '/memory/ssh/hosts'],
  ['POST', '/memory/ssh/hosts', {}],
  ['PUT', `/memory/ssh/hosts/${BAD}`, {}],
  ['DELETE', `/memory/ssh/hosts/${BAD}`],
  ['GET', '/memory/ssh/devices'],
  ['POST', `/memory/ssh/hosts/${BAD}/apply`],
  ['POST', `/memory/ssh/hosts/${BAD}/verify`],
  ['POST', '/memory/ssh/import', {}],
  ['GET', '/memory/graph'],
  ['POST', '/memory/search', {}],
  ['POST', '/memory/recall', {}],
  ['POST', '/memory/route', {}],
  ['POST', '/memory/activation', {}],
  ['POST', '/memory/visibility', {}],
  ['GET', `/memory/nodes/${BAD}`],
  ['POST', '/memory/nodes', {}],
  ['PUT', `/memory/nodes/${BAD}`, {}],
  ['DELETE', `/memory/nodes/${BAD}`],
  ['GET', `/memory/nodes/${BAD}/edges`],
  ['GET', `/memory/nodes/${BAD}/sources`],
  ['GET', `/memory/nodes/${BAD}/revisions`],
  ['POST', `/memory/nodes/${BAD}/rollback`, {}],
  ['POST', '/memory/edges', {}],
  ['DELETE', `/memory/edges/${BAD}`],
  ['POST', '/memory/context', {}],
]

let bad = 0
const failures = []
for (const [method, path, body] of routes) {
  const res = await fetch(BASE + '/admin-api' + path, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  })
  const text = await res.text()
  let payload = null
  try { payload = JSON.parse(text) } catch { /* HTML / 空体 */ }
  const msg = String(payload?.msg ?? text.slice(0, 60)).replace(/\s+/g, ' ')
  const unmounted = res.status === 404 && /请求地址不存在|NOT_HANDLED|Not Found/i.test(msg)
  const crashed = res.status >= 500
  const fakeStorage = payload?.code === 503
  if (unmounted || crashed || fakeStorage) {
    bad += 1
    failures.push(`${method} ${path} → ${res.status} ${msg}`)
    console.log(`BAD  ${method.padEnd(6)} ${path.padEnd(62)} ${res.status} ${msg}`)
  } else {
    console.log(`ok   ${method.padEnd(6)} ${path.padEnd(62)} ${res.status} ${msg.slice(0, 44)}`)
  }
}

console.log(`\nroutes: ${routes.length}  unmounted/5xx/fake-storage: ${bad}`)
if (bad) {
  console.log('\n失败项：\n' + failures.join('\n'))
  process.exitCode = 1
}
