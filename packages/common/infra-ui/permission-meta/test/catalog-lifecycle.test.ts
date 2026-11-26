// @vitest-environment node
import { afterEach, describe, expect, it } from 'vitest'
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { collectCatalog, toMenuCatalog } from '../frontend/catalog/lifecycle.ts'
import { menuCatalogExtension } from '../frontend/catalog/menu-extension.ts'
import { createCatalogSync } from '../frontend/sync.ts'
import { collectCatalogSnapshot } from '../frontend/menu-catalog.ts'
import type { CatalogExtension, MenuCatalog, MenuDeclaration } from '../frontend/catalog/contracts.ts'

const roots: string[] = []
function fixture(template = `<template><div v-meta:id="home" v-meta="{ page: true, name: 'Home', path: '/home' }" /></template>`) {
  const root = mkdtempSync(path.join(tmpdir(), 'catalog-lifecycle-'))
  roots.push(root)
  writeFileSync(path.join(root, 'package.json'), JSON.stringify({ name: 'demo-app', dependencies: {} }))
  mkdirSync(path.join(root, 'src/views'), { recursive: true })
  writeFileSync(path.join(root, 'src/views/index.vue'), template)
  return root
}
afterEach(() => roots.splice(0).forEach((root) => rmSync(root, { recursive: true, force: true })))

function action(metaId: string, name: string): MenuDeclaration {
  return {
    metaId, packageName: 'demo-app', name, component: '', componentName: '', path: '',
    parentMetaId: 'demo-app:home', icon: '', sort: 10, type: 3, visible: true,
    keepAlive: false, alwaysShow: false, permission: `POST:/${name}`, layout: 'admin', mobileScreen: false,
  }
}

describe('catalog / 生命周期', () => {
  it('按 beforeScan → scanFile → afterScan → transform → beforeEmit → emit → afterEmit 执行', () => {
    const root = fixture()
    const events: string[] = []
    const extension: CatalogExtension = {
      name: 'extra',
      order: 10,
      beforeScan: () => events.push('beforeScan'),
      scanFile: (file) => {
        events.push(`scan:${file.relativePath}`)
        return { menus: [action('demo-app:home#create', 'create')] }
      },
      afterScan: (draft) => {
        events.push('afterScan')
        expect(draft.menus).toHaveLength(2)
      },
      transform: () => events.push('transform'),
      beforeEmit: (snapshot) => {
        events.push('beforeEmit')
        expect(snapshot.menus).toHaveLength(2)
      },
      afterEmit: () => events.push('afterEmit'),
    }
    const snapshot = collectCatalog({
      root,
      extensions: [menuCatalogExtension(), extension],
      emit: () => events.push('emit'),
    })
    expect(events).toEqual(['beforeScan', 'scan:index.vue', 'afterScan', 'transform', 'beforeEmit', 'emit', 'afterEmit'])
    expect(snapshot.menus.map((menu) => menu.metaId)).toEqual(['demo-app:home', 'demo-app:home#create'])
  })

  it('扩展按 order 排序，负数先执行', () => {
    const root = fixture()
    const calls: string[] = []
    const extension = (name: string, order: number): CatalogExtension => ({
      name,
      order,
      beforeScan: () => calls.push(name),
    })
    collectCatalog({ root, extensions: [extension('second', 2), menuCatalogExtension(), extension('first', -1)] })
    expect(calls).toEqual(['first', 'second'])
  })

  it('声明 provides: [menu] 的扩展可以替换内置菜单来源', () => {
    const root = fixture()
    const custom: CatalogExtension = {
      name: 'custom-menu',
      provides: ['menu'],
      scanFile: () => ({
        menus: [{
          metaId: 'custom:home', packageName: 'demo-app', name: 'Custom', component: 'index', componentName: '',
          path: '/custom', parentMetaId: null, icon: '', sort: 0, type: 2, visible: true,
          keepAlive: true, alwaysShow: true, permission: '', layout: 'admin', mobileScreen: false,
        }],
      }),
    }
    const snapshot = collectCatalogSnapshot(root, [], ['src/views'], { extensions: [custom] })
    expect(snapshot.menus.map((menu) => menu.name)).toEqual(['Custom'])
  })

  it('扩展 metadata 只进入快照，不进入后端菜单载荷', () => {
    const root = fixture()
    const extension: CatalogExtension = {
      name: 'extra',
      scanFile: () => ({ metadata: { 'extra:version': 2 } }),
    }
    const snapshot = collectCatalog({ root, extensions: [menuCatalogExtension(), extension] })
    expect(snapshot.metadata).toEqual({ 'extra:version': 2 })
    expect(toMenuCatalog(snapshot)).not.toHaveProperty('metadata')
  })

  it('同一 metaId 的声明内容冲突时直接报错，不允许后写覆盖', () => {
    const root = fixture()
    const conflict: CatalogExtension = {
      name: 'conflict',
      scanFile: () => ({ menus: [action('demo-app:home', 'other')] }),
    }
    expect(() => collectCatalog({ root, extensions: [menuCatalogExtension(), conflict] })).toThrow('菜单标识重复或目录声明冲突')
  })

  it('扩展可以在 transform 阶段补声明，beforeEmit 能看到最终结果', () => {
    const root = fixture()
    const extension: CatalogExtension = {
      name: 'late',
      transform: (draft) => draft.addMenu(action('demo-app:late#create', 'late')),
      beforeEmit: (snapshot) => {
        expect(snapshot.menus.some((menu) => menu.metaId === 'demo-app:late#create')).toBe(true)
      },
    }
    const snapshot = collectCatalog({ root, extensions: [menuCatalogExtension(), extension] })
    expect(snapshot.menus.map((menu) => menu.metaId)).toContain('demo-app:late#create')
  })
})

describe('catalog / 同步端口', () => {
  const catalog: MenuCatalog = {
    schemaVersion: 1, application: 'demo-app', packages: ['demo-app'], menus: [],
  }

  it('beforeSync 可改写载荷，afterSync 在保存成功后执行', async () => {
    const events: string[] = []
    const sync = createCatalogSync({
      catalog,
      sink: {
        save: async (payload) => {
          events.push(`save:${payload.packages.join(',')}`)
          return 'ok'
        },
      },
      hooks: {
        beforeSync: (payload) => {
          events.push('beforeSync')
          return { ...payload, packages: [...payload.packages, 'extra'] }
        },
        afterSync: (result) => { events.push(`afterSync:${String(result)}`) },
        onError: () => { events.push('onError') },
      },
    })
    await expect(sync.run()).resolves.toBe(true)
    expect(events).toEqual(['beforeSync', 'save:demo-app,extra', 'afterSync:ok'])
  })

  it('失败时先执行 onError，再把错误抛给调用方', async () => {
    const events: string[] = []
    const error = new Error('network')
    const sync = createCatalogSync({
      catalog,
      sink: { save: () => Promise.reject(error) },
      hooks: { onError: (cause) => { events.push(`onError:${(cause as Error).message}`) } },
    })
    await expect(sync.run()).rejects.toThrow('network')
    expect(events).toEqual(['onError:network'])
  })

  it('并发 run() 共享同一次提交；shouldSync=false 不提交', async () => {
    let saves = 0
    let release!: () => void
    const gate = new Promise<void>((resolve) => {
      release = resolve
    })
    const sync = createCatalogSync({
      catalog,
      sink: {
        save: async () => {
          saves += 1
          await gate
        },
      },
    })
    const first = sync.run()
    const second = sync.run()
    release()
    await Promise.all([first, second])
    expect(saves).toBe(1)

    const skipped = createCatalogSync({ catalog, sink: { save: () => { saves += 1 } }, shouldSync: () => false })
    await expect(skipped.run()).resolves.toBe(false)
    expect(saves).toBe(1)
  })
})
