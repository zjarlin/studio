import { describe, expect, it } from 'vitest'
import {
  collectPluginMenus,
  mergePluginMenuCatalog,
  type PluginMenuSource,
} from '../frontend/plugin-menus.ts'
import type { MenuCatalog, MenuDeclaration } from '../frontend/catalog/contracts.ts'
import { createCatalogSync } from '../frontend/sync.ts'

function directory(metaId: string, name: string, path: string, parentMetaId: string | null = null): MenuDeclaration {
  return {
    metaId,
    packageName: '',
    name,
    component: '',
    componentName: '',
    path,
    parentMetaId,
    icon: '',
    sort: 0,
    type: 1,
    visible: true,
    keepAlive: true,
    permission: '',
    layout: 'admin',
    mobileScreen: false,
  }
}

function catalog(menus: MenuDeclaration[]): MenuCatalog {
  return { schemaVersion: 1, application: 'demo', packages: ['demo'], menus }
}

describe('plugin-menus / 运行期插件菜单声明', () => {
  it('根级页面沿用构建期的 metaId / component 规则，并带上权限与显隐', () => {
    const [page] = collectPluginMenus([{
      pluginId: 'std-plugin-hello',
      pages: [{
        id: 'dashboard',
        title: '工作台',
        icon: 'grid',
        menu: { order: 20, hidden: true, permission: 'hello:view' },
      }],
    }])
    expect(page).toEqual({
      metaId: 'std-plugin-hello:dashboard',
      packageName: 'std-plugin-hello',
      name: '工作台',
      component: 'std-plugin-hello/dashboard',
      componentName: 'std-plugin-hello/dashboard',
      path: '/dashboard',
      parentMetaId: null,
      icon: 'grid',
      sort: 20,
      type: 2,
      visible: false,
      keepAlive: true,
      permission: 'hello:view',
      layout: 'admin',
      mobileScreen: false,
    })
  })

  it('按 parentName 挂到构建期已有目录上，不重复造目录', () => {
    const base = catalog([directory('directory:/system', '系统管理', '/system')])
    const added = collectPluginMenus([{
      pluginId: 'std-plugin-message',
      pages: [{
        id: 'notice',
        title: '公告管理',
        menu: { parentName: '系统管理', path: '/system/notice', permission: 'system:notice:view' },
      }],
    }], { catalog: base })

    expect(added).toHaveLength(1)
    expect(added[0]).toMatchObject({
      metaId: 'std-plugin-message:notice',
      name: '公告管理',
      path: 'notice',
      parentMetaId: 'directory:/system',
      permission: 'system:notice:view',
    })
  })

  it('目录不存在时按多级 parentName + 显式 path 补齐目录树', () => {
    const added = collectPluginMenus([{
      pluginId: 'std-plugin-message',
      pages: [{
        id: 'notice',
        title: '公告管理',
        menu: { parentName: ['系统管理', '消息中心'], path: '/system/message/notice' },
      }],
    }])
    expect(added.map((menu) => [menu.metaId, menu.name, menu.path, menu.parentMetaId])).toEqual([
      ['directory:/system', '系统管理', '/system', null],
      ['directory:/system/message', '消息中心', 'message', 'directory:/system'],
      ['std-plugin-message:notice', '公告管理', 'notice', 'directory:/system/message'],
    ])
  })

  it('显式 parent 路径优先；已有路径目录按路径复用，名字不同则报错', () => {
    const base = catalog([directory('directory:/system', '系统管理', '/system')])
    const added = collectPluginMenus([{
      pluginId: 'std-plugin-message',
      pages: [{
        id: 'notice',
        title: '公告管理',
        menu: { parent: '/system', parentName: '系统管理' },
      }],
    }], { catalog: base })
    expect(added[0]).toMatchObject({ path: 'notice', parentMetaId: 'directory:/system' })

    expect(() => collectPluginMenus([{
      pluginId: 'std-plugin-message',
      pages: [{
        id: 'notice',
        title: '公告管理',
        menu: { parent: '/system', parentName: '别的目录' },
      }],
    }], { catalog: base })).toThrow('目录路径 /system 已由「系统管理」占用')
  })

  it('父目录不存在又没有显式路径时报错，不猜拼音或中文 URL', () => {
    expect(() => collectPluginMenus([{
      pluginId: 'std-plugin-message',
      pages: [{ id: 'notice', title: '公告管理', menu: { parentName: '系统管理' } }],
    }])).toThrow('请给页面写 menu.path')
  })

  it('合并进目录幂等，重复的页面或路径冲突直接失败', () => {
    const source: PluginMenuSource = {
      pluginId: 'std-plugin-message',
      pages: [{ id: 'notice', title: '公告管理', menu: { parentName: '系统管理', path: '/system/notice' } }],
    }
    const base = catalog([directory('directory:/system', '系统管理', '/system')])
    const merged = mergePluginMenuCatalog(base, [source])
    expect(merged.packages).toEqual(['demo', 'std-plugin-message'])
    expect(merged.menus.map((menu) => menu.metaId)).toEqual(['directory:/system', 'std-plugin-message:notice'])

    const again = mergePluginMenuCatalog(merged, [source])
    expect(again).toEqual(merged)

    expect(() => mergePluginMenuCatalog(merged, [{
      pluginId: 'std-plugin-message',
      pages: [{ id: 'notice', title: '换个名字', menu: { parentName: '系统管理', path: '/system/notice' } }],
    }])).toThrow('metaId 冲突')

    expect(() => mergePluginMenuCatalog(merged, [{
      pluginId: 'std-plugin-other',
      pages: [{ id: 'notice', title: '公告管理', menu: { parentName: '系统管理', path: '/system/notice' } }],
    }])).toThrow('菜单路径冲突')
  })

  it('createCatalogSync 每次同步都取当前插件声明并合并', async () => {
    const base = catalog([directory('directory:/system', '系统管理', '/system')])
    let plugins: PluginMenuSource[] = []
    const saved: MenuCatalog[] = []
    const sync = createCatalogSync({
      catalog: base,
      runtimePlugins: () => plugins,
      sink: { save: (payload) => { saved.push(payload) } },
    })
    await sync.run()
    expect(saved.at(-1)?.menus.map((menu) => menu.metaId)).toEqual(['directory:/system'])

    plugins = [{
      pluginId: 'std-plugin-message',
      pages: [{ id: 'notice', title: '公告管理', menu: { parentName: '系统管理', path: '/system/notice' } }],
    }]
    await sync.run()
    expect(saved.at(-1)?.menus.map((menu) => menu.metaId)).toEqual([
      'directory:/system',
      'std-plugin-message:notice',
    ])
    expect(saved.at(-1)?.packages).toContain('std-plugin-message')
  })

  it('允许带参数段的路由，拒绝协议与上级目录逃逸', () => {
    const [page] = collectPluginMenus([{
      pluginId: 'std-plugin-detail',
      pages: [{ id: 'detail', title: '详情', menu: { path: '/detail/:id' } }],
    }])
    expect(page?.path).toBe('/detail/:id')
    expect(() => collectPluginMenus([{
      pluginId: 'std-plugin-detail',
      pages: [{ id: 'detail', title: '详情', menu: { path: '/detail/../secret' } }],
    }])).toThrow('不是合法路径')
  })

  it('页面按钮声明为挂在页面下的 type 3 行，带权限码、排序与显隐', () => {
    const added = collectPluginMenus([{
      pluginId: 'std-plugin-message',
      pages: [{
        id: 'notice',
        title: '公告管理',
        menu: { parentName: '系统管理', path: '/system/notice' },
        actions: [
          { id: 'add', name: '新增', permission: 'system:notice:add', order: 10 },
          { id: 'delete', name: '删除', permission: 'system:notice:delete\nsystem:notice:manage', hidden: true },
        ],
      }],
    }])
    expect(added.filter((menu) => menu.type === 3)).toEqual([
      {
        metaId: 'std-plugin-message:notice#btn-add',
        packageName: 'std-plugin-message',
        name: '新增',
        component: '',
        componentName: '',
        path: '',
        parentMetaId: 'std-plugin-message:notice',
        icon: '',
        sort: 10,
        type: 3,
        visible: true,
        keepAlive: true,
        permission: 'system:notice:add',
        layout: 'admin',
        mobileScreen: false,
      },
      {
        metaId: 'std-plugin-message:notice#btn-delete',
        packageName: 'std-plugin-message',
        name: '删除',
        component: '',
        componentName: '',
        path: '',
        parentMetaId: 'std-plugin-message:notice',
        icon: '',
        sort: 0,
        type: 3,
        visible: false,
        keepAlive: true,
        permission: 'system:notice:delete\nsystem:notice:manage',
        layout: 'admin',
        mobileScreen: false,
      },
    ])
  })

  it('重复按钮 id 或缺按钮名直接失败', () => {
    expect(() => collectPluginMenus([{
      pluginId: 'std-plugin-a',
      pages: [{
        id: 'page',
        title: '页面',
        actions: [{ id: 'dup', name: '一' }, { id: 'dup', name: '二' }],
      }],
    }])).toThrow('重复注册按钮')
    expect(() => collectPluginMenus([{
      pluginId: 'std-plugin-a',
      pages: [{ id: 'page', title: '页面', actions: [{ id: 'x', name: ' ' }] }],
    }])).toThrow('不能为空')
  })

  it('拒绝重复页面 id 与非法路径', () => {
    expect(() => collectPluginMenus([{
      pluginId: 'std-plugin-a',
      pages: [
        { id: 'dup', title: '一' },
        { id: 'dup', title: '二' },
      ],
    }])).toThrow('重复注册页面')
    for (const path of ['/a/../b', 'https://example.com/x', 'relative/../x']) {
      expect(() => collectPluginMenus([{
        pluginId: 'std-plugin-a',
        pages: [{ id: 'x', title: 'X', menu: { path } }],
      }])).toThrow('不是合法路径')
    }
  })
})
