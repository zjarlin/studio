import { expect, test } from 'bun:test'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { Context } from '@deepseek-ai/cordis'
import { openDatabase } from '@zjarlin/plugin-sdk/host'
import * as runtime from '../backend/tgm-runtime.mjs'
import { ArtifactRepository } from '../backend/service/artifact-repository.ts'
import {
  createRuntimeCrudHttpHandler,
  openRuntimeCrud,
  seedRuntimeRegistry,
  type RuntimeCrudHttpPrincipal,
} from '../backend/runtime-crud.ts'

const admin: RuntimeCrudHttpPrincipal = { user: 'admin', tenant: 'default', role: 'admin' }
const viewer: RuntimeCrudHttpPrincipal = { user: 'reader', tenant: 'default', role: 'viewer' }

const NOTE_DEFINITION = {
  code: 'note',
  table: 'note',
  id: 'id',
  tenantColumn: 'tenant',
  permissions: { read: 'note:read', create: 'note:create', update: 'note:update', delete: 'note:delete' },
  menu: { name: '便签', path: 'notes', parentPath: '/system', icon: 'grid', sort: 10, visible: true },
  option: {
    title: '便签',
    rowKey: 'id',
    column: [
      {
        prop: 'id', label: '编号', type: 'input',
        storage: { column: 'id', type: 'string', nullable: false, create: false, update: false, generate: true },
      },
      {
        prop: 'title', label: '标题', type: 'input',
        rules: [{ required: true, message: '标题不能为空', trigger: 'blur' }],
        storage: { column: 'title', type: 'string', nullable: false, create: true, update: true },
      },
    ],
  },
}

test('壳通过 system-runtime-crud 提供登记、元数据与租户范围内的增删改查', async () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'std-studio-runtime-crud-'))
  const url = `sqlite:${path.join(dir, 'studio.sqlite')}`
  const host = await openDatabase(url, runtime)
  const ctx = new Context()
  let disposeRuntime: (() => Promise<void>) | undefined
  try {
    await new ArtifactRepository(host).initialize()
    await seedRuntimeRegistry(host)
    await host.query('CREATE TABLE note (id TEXT PRIMARY KEY, tenant TEXT NOT NULL, title TEXT NOT NULL)')
    const opened = await openRuntimeCrud(ctx, url)
    disposeRuntime = opened.dispose
    const handle = createRuntimeCrudHttpHandler({
      runtime: opened.runtime,
      permissionsOf: async role => role === 'viewer' ? ['note:read'] : [],
      registeredCodes: async () => (await host.query<{ code: string }>('SELECT code FROM runtime_resource')).map(row => row.code),
    })
    const call = (sub: string, init?: RequestInit, principal: RuntimeCrudHttpPrincipal = admin) =>
      handle(new Request(`http://localhost/api/plugins/runtime-crud${sub}`, init), principal)

    const before = await (await call('/resources')).json() as Array<{ code: string; label: string; menu?: { parentPath?: string } }>
    const byCode = Object.fromEntries(before.map(item => [item.code, item]))
    // 日志只有 operation-log 一个入口：领域资源清单里不能再出现登录日志 / 操作日志。
    expect(before.map(item => item.code)).toEqual([
      'runtime_resource', 'system_post', 'system_role', 'system_dept', 'system_tenant',
      'system_tenant_package',
    ])
    expect(byCode.system_role?.label).toBe('角色管理')
    // 系统管理下的领域资源按二级目录分组；元数据管理（登记表自身）也在平台配置下。
    expect(['system_post', 'system_role', 'system_dept', 'system_tenant', 'system_tenant_package', 'runtime_resource']
      .map(code => byCode[code]?.menu?.parentPath))
      .toEqual(['/system/organization', '/system/organization', '/system/organization',
        '/system/tenant', '/system/tenant', '/system/platform'])

    // 登记表自身的元数据由包内解析器产出（权限位、rowKey 与列定义）。
    const registry = await call('/runtime_resource/metadata')
    expect(registry.status).toBe(200)
    const registryMeta = await registry.json() as {
      code: string; option: { rowKey: string }; permissions: Record<string, boolean>; metadataEditable: boolean
    }
    expect(registryMeta.code).toBe('runtime_resource')
    expect(registryMeta.option.rowKey).toBe('code')
    expect(registryMeta.permissions).toEqual({ read: true, create: true, update: true, delete: true })
    expect(registryMeta.metadataEditable).toBe(true)

    const registered = await call('/runtime_resource/create', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ code: 'note', definition: JSON.stringify(NOTE_DEFINITION) }),
    })
    expect(registered.status).toBe(200)
    const after = await (await call('/resources')).json() as Array<{ code: string; label: string }>
    expect(after.find(item => item.code === 'note')?.label).toBe('便签')

    const created = await call('/note/create', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ title: '第一行' }),
    })
    expect(created.status).toBe(200)
    const createdRow = await created.json() as { id: string; title: string }
    expect(createdRow.title).toBe('第一行')
    expect(createdRow.id.length).toBeGreaterThan(0)

    const page = await call('/note/page?title__like=第一&pageNo=1&pageSize=10')
    expect(page.status).toBe(200)
    const pageBody = await page.json() as { total: number | string; list: Array<{ id: string; title: string }> }
    expect(Number(pageBody.total)).toBe(1)
    expect(pageBody.list[0]?.id).toBe(createdRow.id)

    // 租户列不泄露进响应，跨租户不可见。
    const otherTenant: RuntimeCrudHttpPrincipal = { user: 'admin', tenant: 'other', role: 'admin' }
    const otherPage = await (await call('/note/page?pageNo=1&pageSize=10', undefined, otherTenant)).json() as { total: number | string }
    expect(Number(otherPage.total)).toBe(0)
    expect(await host.query('SELECT tenant FROM note WHERE id=?', [createdRow.id])).toEqual([{ tenant: 'default' }])

    const updated = await call('/note/update', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id: createdRow.id, title: '改过的' }),
    })
    expect(updated.status).toBe(200)
    expect(await host.query('SELECT title FROM note WHERE id=?', [createdRow.id])).toEqual([{ title: '改过的' }])

    // 非管理员需要权限码：有 read 没有 create，写请求被拒。
    const denied = await call('/note/create', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ title: '越权' }),
    }, viewer)
    expect(denied.status).toBe(403)
    const viewerPage = await call('/note/page?pageNo=1&pageSize=10', undefined, viewer)
    expect(viewerPage.status).toBe(200)

    const removed = await call(`/note/delete?id=${encodeURIComponent(createdRow.id)}`, { method: 'DELETE' })
    expect(removed.status).toBe(200)
    expect(await host.query('SELECT id FROM note WHERE id=?', [createdRow.id])).toEqual([])
  } finally {
    await disposeRuntime?.()
    await host.close()
    rmSync(dir, { recursive: true, force: true })
  }
})

test('旧低代码登记迁移到运行期资源，领域资源改为占位登记', async () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'std-studio-runtime-crud-legacy-'))
  const url = `sqlite:${path.join(dir, 'studio.sqlite')}`
  const host = await openDatabase(url, runtime)
  try {
    await new ArtifactRepository(host).initialize()
    await host.query('CREATE TABLE std_lowcode_resource(code TEXT PRIMARY KEY,definition TEXT NOT NULL)')
    const legacyNote = {
      ...NOTE_DEFINITION,
      code: 'legacy_note',
      option: { ...NOTE_DEFINITION.option, title: '旧便签' },
    }
    const manual = {
      ...NOTE_DEFINITION,
      code: 'manual_note',
      option: { ...NOTE_DEFINITION.option, title: '手工登记' },
    }
    const staleRole = {
      code: 'system_role', table: 'system_role', id: 'id',
      option: { title: '旧角色', rowKey: 'id', column: [] },
    }
    await host.query('INSERT INTO std_lowcode_resource(code,definition) VALUES(?,?)',
      ['legacy_note', JSON.stringify(legacyNote)])
    await host.query('INSERT INTO std_lowcode_resource(code,definition) VALUES(?,?)',
      ['system_role', JSON.stringify(staleRole)])
    await host.query('INSERT INTO runtime_resource(code,definition) VALUES(?,?)',
      ['manual_note', JSON.stringify(manual)])

    await seedRuntimeRegistry(host)
    await seedRuntimeRegistry(host)

    const rows = await host.query<{ code: string; definition: string }>(
      'SELECT code,definition FROM runtime_resource ORDER BY code')
    const byCode = new Map(rows.map(row => [row.code, JSON.parse(row.definition) as Record<string, any>]))
    expect(byCode.get('legacy_note')?.option?.title).toBe('旧便签')
    expect(byCode.get('manual_note')?.option?.title).toBe('手工登记')
    // 旧 system_* 定义里的表已不存在，只留占位让 domainResources 接管菜单。
    expect(byCode.get('system_role')).toEqual({})
    expect(byCode.has('system_dept')).toBe(true)
  } finally {
    await host.close()
    rmSync(dir, { recursive: true, force: true })
  }
})

test('非法请求体与缺少主键返回 400', async () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'std-studio-runtime-crud-errors-'))
  const url = `sqlite:${path.join(dir, 'studio.sqlite')}`
  const host = await openDatabase(url, runtime)
  const ctx = new Context()
  let disposeRuntime: (() => Promise<void>) | undefined
  try {
    await new ArtifactRepository(host).initialize()
    await seedRuntimeRegistry(host)
    const opened = await openRuntimeCrud(ctx, url)
    disposeRuntime = opened.dispose
    const handle = createRuntimeCrudHttpHandler({ runtime: opened.runtime, permissionsOf: async () => [] })
    const call = (sub: string, init?: RequestInit) =>
      handle(new Request(`http://localhost/api/plugins/runtime-crud${sub}`, init), admin)
    const badBody = await call('/runtime_resource/create', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(['not', 'object']),
    })
    expect(badBody.status).toBe(400)
    const missingId = await call('/runtime_resource/delete', { method: 'DELETE' })
    expect(missingId.status).toBe(400)
  } finally {
    await disposeRuntime?.()
    await host.close()
    rmSync(dir, { recursive: true, force: true })
  }
})
