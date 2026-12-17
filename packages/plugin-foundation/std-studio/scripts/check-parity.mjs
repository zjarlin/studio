// 替换旧系统前的只读验收：健康、插件版本、租户、字典、画面与设备/遥测数据量。
const base = (process.env.STD_STUDIO_URL ?? '').replace(/\/$/, '')
const password = process.env.STD_STUDIO_PASSWORD
if (!base || !password) {
  console.error('请配置 STD_STUDIO_URL 与 STD_STUDIO_PASSWORD')
  process.exit(2)
}
const origin = new URL(base).origin
const results = []
function check(name, ok, detail = '') {
  results.push({ name, ok, detail })
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  ${detail}` : ''}`)
}
let cookie = ''
async function call(path, init = {}) {
  const response = await fetch(base + path, {
    ...init,
    headers: { ...(init.body ? { 'Content-Type': 'application/json' } : {}), ...(cookie ? { cookie } : {}), ...(init.headers ?? {}) },
    redirect: 'error',
    signal: AbortSignal.timeout(30000),
  })
  const text = await response.text()
  return { response, body: text ? JSON.parse(text) : null }
}
async function switchTenant(tenant) {
  const { response } = await call('/api/session/tenant', {
    method: 'POST', headers: { origin }, body: JSON.stringify({ tenant }),
  })
  return response.ok
}
try {
  const health = await call('/health')
  check('底座健康', health.response.ok && health.body?.ok === true)
  const login = await fetch(base + '/api/login', { method: 'POST', headers: { origin }, body: password })
  cookie = login.headers.get('set-cookie')?.split(';')[0] ?? ''
  check('管理员登录', login.ok && !!cookie)
  const session = await call('/api/session')
  check('管理员身份', session.body?.role === 'admin', session.body?.user ?? '')
  const market = await call('/api/market')
  const plugins = new Map((market.body?.plugins ?? []).map(item => [item.id, item]))
  for (const id of ['std-plugin-iot', 'std-plugin-scada', 'std-plugin-mobile', 'std-plugin-lowcode']) {
    const item = plugins.get(id)
    check(`插件 ${id}`, item?.installed === true && item?.active === true, item?.version ?? '未安装')
  }
  const tenants = await call('/api/session/tenants')
  const tenantIds = new Set((tenants.body ?? []).map(item => item.id))
  check('租户目录', tenantIds.has('default') && tenantIds.has('beibo'), [...tenantIds].join(','))
  if (!await switchTenant('default')) { check('切换到 default', false) } else {
    check('切换到 default', true)
    const types = await call('/api/plugins/lowcode/resources/dict_type/data?pageNo=1&pageSize=1')
    check('字典类型数量', Number(types.body?.total) >= 130, String(types.body?.total ?? ''))
    const items = await call('/api/plugins/lowcode/resources/dict_data/data?pageNo=1&pageSize=1')
    check('字典数据数量', Number(items.body?.total) >= 700, String(items.body?.total ?? ''))
    const pages = await call('/api/plugins/iot/scada-asset/pages')
    check('首页与系统画面', Array.isArray(pages.body) && pages.body.length >= 10, String(pages.body?.length ?? ''))
  }
  if (!await switchTenant('beibo')) { check('切换到 beibo', false) } else {
    check('切换到 beibo', true)
    const devices = await call('/api/plugins/iot/device/page?pageNo=1&pageSize=1')
    check('设备数量', Number(devices.body?.total) >= 2, String(devices.body?.total ?? ''))
    const samples = await call('/api/plugins/iot/device-data/page?pageNo=1&pageSize=1')
    check('遥测采样数量', Number(samples.body?.total) >= 400000, String(samples.body?.total ?? ''))
    const pages = await call('/api/plugins/iot/scada-asset/pages')
    check('beibo 画面', Array.isArray(pages.body) && pages.body.length >= 10, String(pages.body?.length ?? ''))
  }
  await switchTenant('default')
} catch (error) {
  check('执行异常', false, error instanceof Error ? error.message : String(error))
}
const failed = results.filter(item => !item.ok)
console.log(`\n${results.length - failed.length}/${results.length} 项通过`)
if (failed.length) { console.log('未通过：' + failed.map(item => item.name).join('、')) ; process.exitCode = 1 }
