import { expect, test } from 'bun:test'
import { openDatabase } from '@zjarlin/plugin-sdk/host'
import * as runtime from '../backend/tgm-runtime.mjs'
import { Audit } from '../backend/system/audit.ts'

const actor = { tenant: 'default', user: 'operator_2' }
const ip = '127.0.0.1'
const request = (path: string) => new Request(`http://localhost/api/${path}?token=secret-query`, {
  method: 'POST', body: 'secret-body',
  headers: { 'user-agent': 'Firefox/123 secret-agent', 'authorization': 'Bearer secret-header' },
})

test('审计记录登录、登出、失败与操作，不信任请求中的账号或凭据', async () => {
  const url = process.env.STD_AUDIT_TEST_DATABASE_URL
  if (url && !/^\/studio_audit_test_\d+$/.test(new URL(url).pathname)) {
    throw Error('请使用独立的 studio_audit_test_<时间戳> 测试库')
  }
  const db = await openDatabase(url ?? 'sqlite::memory:', runtime)
  try {
    const audit = new Audit(db)
    await audit.init()
    await audit.record('login', request('login'), ip, undefined, 401)
    await audit.record('login', request('login'), ip, actor, 200)
    await audit.record('logout', request('logout'), ip, actor, 200)
    await audit.record('login', request('login'), ip, { ...actor, tenant: 'b' }, 200)
    await audit.record('operation', request('accounts'), ip, actor, 201)
    await audit.record('operation', request('plugins/secret-path'), ip, actor, 403)
    await audit.record('operation', request('market/secret-id/install'), ip, { ...actor, tenant: 'b' }, 200)
    await audit.init()
    const logs = async (params = '') => (await audit.page('login_log', actor.tenant, new URLSearchParams(params))).json()
    const { list, total } = await logs()
    expect(total).toBe(3)
    expect(list[0]).toMatchObject({ logType: 2, result: 0, username: actor.user, requestUrl: '/api/logout' })
    expect(list[1]).toMatchObject({ logType: 1, result: 0, userAgent: 'Firefox', userIp: ip })
    expect(list[2]).toMatchObject({ logType: 1, result: 1, username: null })
    expect(await logs('pageNo=2&pageSize=1')).toEqual({ list: [list[1]], total })
    expect((await logs('username=OPERATOR_')).total).toBe(2)
    expect((await logs('username__like=operator_2')).total).toBe(2)
    expect((await logs('username__like=other')).total).toBe(0)
    expect((await logs('username=%25')).total).toBe(0)
    expect((await audit.page('login_log', actor.tenant, new URLSearchParams('pageNo=0'))).status).toBe(400)
    const operations = await (await audit.page('operate_log', actor.tenant, new URLSearchParams())).json()
    expect(operations.total).toBe(2)
    expect(operations.list[0].action).toContain('失败 (403)')
    expect(operations.list[1]).toMatchObject({ userId: actor.user, requestMethod: 'POST', requestUrl: '/api/accounts' })
    const records = await db.query('SELECT * FROM studio_audit')
    expect(JSON.stringify(records)).not.toContain('secret-')
  } finally {
    await db.close()
  }
})
