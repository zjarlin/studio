import { expect, test } from 'bun:test'
import { createViewCatalogWriter } from '../backend/view-catalog.ts'
import type { MenuCatalog, MenuDeclaration } from '../backend/contract.ts'

function page(metaId: string): MenuDeclaration {
  return {
    metaId,
    packageName: 'demo-plugin',
    name: '订单',
    component: 'demo-plugin/order',
    componentName: 'demo-plugin/order',
    path: '/order',
    parentMetaId: null,
    icon: '',
    sort: 0,
    type: 2,
    visible: true,
    keepAlive: true,
    permission: 'order:view',
  }
}

test('动态视图写入器先校验目录，再交给宿主菜单同步能力', async () => {
  const calls: MenuCatalog[] = []
  const writer = createViewCatalogWriter({ async synchronize(catalog) { calls.push(catalog); return catalog.menus.length } })
  const catalog: MenuCatalog = { schemaVersion: 1, application: 'demo', packages: ['demo-plugin'], menus: [page('demo-plugin:order')] }
  expect(await writer.sync(catalog)).toBe(1)
  expect(calls).toEqual([catalog])
})

test('动态视图写入器拒绝重复 stable id，角色授权不会被半份目录污染', async () => {
  let called = 0
  const writer = createViewCatalogWriter({ async synchronize() { called += 1; return 0 } })
  const duplicate = page('demo-plugin:order')
  await expect(writer.sync({
    schemaVersion: 1, application: 'demo', packages: ['demo-plugin'], menus: [duplicate, { ...duplicate, component: 'other/order', path: '/other' }],
  })).rejects.toThrow('菜单稳定标识重复')
  expect(called).toBe(0)
})
