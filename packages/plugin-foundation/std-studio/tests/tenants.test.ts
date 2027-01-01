import { expect, test } from 'bun:test'
import { openDatabase } from '@zjarlin/plugin-sdk/host'
import { bunSqliteDriver } from '@zjarlin/tgm-ext/bun-sqlite'
import { postgresDriver } from '@zjarlin/tgm-ext/postgres'
import { ArtifactRepository } from '../backend/service/artifact-repository.ts'
import { Tenants } from '../backend/system/tenants.ts'

const insert = 'INSERT INTO studio_account(tenant,username,password_hash,account_role,enabled) VALUES(?,?,?,?,1) RETURNING username'

test('租户回填、并发额度、套餐停用与到期约束均作用于真实账号', async () => {
  const url = process.env.STD_TENANT_TEST_DATABASE_URL ?? 'sqlite::memory:'
  if (url !== 'sqlite::memory:' && !/^\/studio_test_tenants_\d+$/.test(new URL(url).pathname)) {
    throw Error('租户回归测试必须使用独立临时数据库')
  }
  const db = await openDatabase(url, { postgresDriver, bunSqliteDriver })
  try {
    await new ArtifactRepository(db).initialize()
    await db.query(insert, ['west', 'alice', 'unused', 'viewer'])
    const tenants = new Tenants(db)
    await tenants.init()
    await tenants.init()
    const write = (kind: 'tenant' | 'tenant_package', body: { id?: string; name: string; status: number; [key: string]: unknown }) => {
      const path = `/system/${kind.replace('_', '-')}/${body.id ? 'update' : 'create'}`
      const req = new Request(`http://localhost${path}`, { method: body.id ? 'PUT' : 'POST', body: JSON.stringify(body) })
      return tenants.write(kind, 'default', req)
    }
    const remove = (kind: 'tenant' | 'tenant_package', id: string) => tenants.write(kind, 'default',
      new Request(`http://localhost/system/${kind.replace('_', '-')}/delete?id=${id}`, { method: 'DELETE' }))
    expect(await tenants.allowed('west')).toBe(true)
    expect(await tenants.allowed('unregistered')).toBe(false)
    expect((await tenants.page('tenant', 'west', new URLSearchParams())).status).toBe(403)
    expect((await remove('tenant', 'west')).status).toBe(409)
    expect((await remove('tenant', 'default')).status).toBe(409)
    expect((await write('tenant', { id: 'default', name: '默认', status: 0 })).status).toBe(409)
    const pkg = { name: '基础套餐', status: 1, remark: '试用' }
    const packageId = await (await write('tenant_package', pkg)).json()
    const data = { name: '生产一部', status: 1, packageId, accountCount: 1, expireTime: Date.now() + 60000 }
    const id = await (await write('tenant', data)).json()
    expect(await tenants.allowed(id)).toBe(true)
    expect((await remove('tenant_package', packageId)).status).toBe(409)
    const filter = new URLSearchParams({ name__like: '一部', status__eq: '1', pageNo: '1', pageSize: '1' })
    const result = await (await tenants.page('tenant', 'default', filter)).json()
    expect(result.total).toBe(1)
    expect(result.list[0]).toMatchObject({ id, ...data })
    const jobs = ['a', 'b'].map(user => tenants.createAccount(id, async tx => {
      await Bun.sleep(10)
      return tx.query(insert, [id, user, 'unused', 'operator'])
    }))
    expect((await Promise.all(jobs)).filter(Boolean)).toHaveLength(1)
    expect((await write('tenant', { ...data, id, accountCount: 0 })).status).toBe(409)
    expect((await write('tenant', { ...data, id, packageId: 'missing' })).status).toBe(409)
    expect((await write('tenant_package', { ...pkg, id: packageId, status: 0 })).status).toBe(200)
    expect(await tenants.allowed(id)).toBe(false)
    expect(await db.query('SELECT revision FROM studio_account WHERE tenant=?', [id])).toEqual([{ revision: 2 }])
    expect((await write('tenant_package', { ...pkg, id: packageId })).status).toBe(200)
    expect(await tenants.allowed(id)).toBe(true)
    expect((await write('tenant', { ...data, id, expireTime: Date.now() - 1 })).status).toBe(200)
    expect(await tenants.allowed(id)).toBe(false)
    expect((await write('tenant', { name: '停用', id: 'west', status: 0 })).status).toBe(200)
    expect(await tenants.createAccount('west', async () => true)).toBeUndefined()
    expect(await tenants.allowed('west')).toBe(false)
    expect(await tenants.createAccount('new', async () => true)).toBe(true)
    expect((await remove('tenant', 'new')).status).toBe(200)
    expect((await write('tenant', { ...data, id, packageId: '' })).status).toBe(200)
    expect((await remove('tenant_package', packageId)).status).toBe(200)
  } finally {
    await db.close()
  }
})
