import assert from 'node:assert/strict'
import test from 'node:test'
import { planMenuRoutes } from '../frontend/menu-routes.mjs'

/**
 * 页面描述器：`kinds` 里登记过的组件名才算「本次运行期存在」。
 * 值与 `@zjarlin/layout` 的 `PageKind` 同名，测试里直接写字面量即可。
 */
const describe = (kinds) => (component) => {
  const spec = kinds[component]
  return spec === undefined ? undefined : spec
}

const declarations = (entries) => new Map(entries)

test('目录 + 页面两级：路径按父级拼接，目录本身不生成路由', () => {
  const menus = [
    {
      id: 1,
      type: 1,
      path: '/custom',
      name: '配置目录',
      children: [
        { id: 2, type: 2, path: 'members', name: '配置名称', component: 'custom/members/index' }
      ]
    }
  ]
  const result = planMenuRoutes(menus, {
    declarations: declarations([['custom/members/index', { componentName: 'CustomMembers' }]]),
    componentByPath: new Map([['/custom/members', 'custom/members/index']]),
    describePage: describe({ 'custom/members/index': { kind: 'component' } })
  })

  assert.deepEqual(
    result.routes.map((route) => [route.path, route.name, route.mode]),
    [['/custom/members', 'CustomMembers', 'component']]
  )
})

test('子页面保留站点根地址：挂在目录下但 path 以 / 开头，不被父级再拼一次', () => {
  // 2026-12-08「我的」：同步按声明把它挂到「移动端」，覆盖又保留旧地址 /m/me。
  // 这里钉住路由侧的口径 —— 子页面的绝对 path 是**站点根地址**，不是相对目录；
  // 表单的 `menuPathError` 不能把这种行判成非法（否则连改名都保存不了）。
  const menus = [
    {
      id: 1,
      type: 1,
      path: '/mobile',
      name: '移动端',
      children: [
        { id: 2, type: 2, path: '/m/me', name: '我的', component: 'mobile/me/index' }
      ]
    }
  ]
  const result = planMenuRoutes(menus, {
    declarations: declarations([['mobile/me/index', { componentName: 'MyPageMobile' }]]),
    componentByPath: new Map([['/m/me', 'mobile/me/index']]),
    describePage: describe({ 'mobile/me/index': { kind: 'component' } })
  })

  assert.deepEqual(result.routes.map((route) => route.path), ['/m/me'])
})

test('页面行带 visible:false 仍然生成路由，只是 meta.hidden 为真（详情页要能直达）', () => {
  const menus = [{ id: 9, type: 2, path: '/detail', name: '详情', component: 'demo/detail', visible: false }]
  const [route] = planMenuRoutes(menus, {
    describePage: describe({ 'demo/detail': { kind: 'component' } })
  }).routes

  assert.equal(route.path, '/detail')
  assert.equal(route.meta.hidden, true)
  assert.equal(route.meta.noCache, false)
})

test('meta.hidden 与侧栏同一判据：文本 / 数字形态的「假」都算隐藏，NULL 算可见', () => {
  // `system_menu.visible` 在库里有 `boolean` / `smallint` / `text` 三种历史形态，
  // 读接口对 NULL 又**不返回这个键**。若这里单独写 `=== false`，同一行会出现
  // 「侧栏不出现、页签却算可见」这种两端不一致。
  const cases = [
    [false, true],
    [0, true],
    ['false', true],
    ['0', true],
    [true, false],
    ['true', false],
    [null, false],
    [undefined, false]
  ]
  for (const [visible, hidden] of cases) {
    const row = { id: 11, type: 2, path: '/detail', name: '详情', component: 'demo/detail' }
    if (visible !== undefined) row.visible = visible
    const [route] = planMenuRoutes([row], {
      describePage: describe({ 'demo/detail': { kind: 'component' } })
    }).routes
    assert.equal(route.meta.hidden, hidden, String(visible))
  }
})

test('keepAlive:false 映射成 meta.noCache，titleKey 取菜单名', () => {
  const menus = [{ id: 4, type: 2, path: '/live', name: '实时', component: 'demo/live', keepAlive: false }]
  const [route] = planMenuRoutes(menus, {
    describePage: describe({ 'demo/live': { kind: 'component' } })
  }).routes

  assert.equal(route.meta.noCache, true)
  assert.equal(route.meta.titleKey, '实时')
})

test('父级成环的行被丢弃，不成环的兄弟页照常挂载', () => {
  const menus = [
    { id: 1, type: 2, path: 'a', name: 'A', component: 'demo/a', parentId: 2 },
    { id: 2, type: 2, path: 'b', name: 'B', component: 'demo/b', parentId: 1 },
    { id: 3, type: 2, path: '/ok', name: 'OK', component: 'demo/ok', parentId: 0 }
  ]
  const result = planMenuRoutes(menus, {
    describePage: describe({
      'demo/a': { kind: 'component' },
      'demo/b': { kind: 'component' },
      'demo/ok': { kind: 'component' }
    })
  })

  assert.deepEqual(
    result.routes.map((route) => route.path),
    ['/ok']
  )
})

test('非法路径（协议 / 查询串 / .. 段）一律拒绝，不产生半截路由', () => {
  const menus = [
    { id: 1, type: 2, path: 'https://evil.example/x', name: 'X', component: 'demo/x' },
    { id: 2, type: 2, path: '/q?x=1', name: 'Q', component: 'demo/x' },
    { id: 3, type: 2, path: '../escape', name: 'E', component: 'demo/x' },
    { id: 4, type: 2, path: '/ok', name: 'OK', component: 'demo/x' }
  ]
  const result = planMenuRoutes(menus, {
    describePage: describe({ 'demo/x': { kind: 'component' } })
  })

  assert.deepEqual(
    result.routes.map((route) => route.path),
    ['/ok']
  )
})

test('壳已占用的地址被跳过并留下告警（不让菜单抢走 /login、/）', () => {
  const menus = [{ id: 1, type: 2, path: '/login', name: '假登录页', component: 'demo/x' }]
  const result = planMenuRoutes(menus, {
    reservedPaths: ['/', '/login'],
    describePage: describe({ 'demo/x': { kind: 'component' } })
  })

  assert.deepEqual(result.routes, [])
  assert.equal(result.warnings.length, 1)
  assert.match(result.warnings[0], /已保留或存在冲突/)
})

test('两个菜单争用同一地址：两个都不挂载，地址进 blockedPaths', () => {
  const menus = [
    { id: 1, type: 2, path: '/dup', name: '第一个', component: 'demo/a' },
    { id: 2, type: 2, path: '/dup', name: '第二个', component: 'demo/b' }
  ]
  const result = planMenuRoutes(menus, {
    describePage: describe({ 'demo/a': { kind: 'component' }, 'demo/b': { kind: 'component' } })
  })

  assert.deepEqual(result.routes, [])
  assert.ok(result.blockedPaths.includes('/dup'))
  assert.ok(result.warnings.some((warning) => warning.includes('多个菜单使用同一路径')))
})

test('数据库组件名过期时按路径找回本次构建的组件，并留下漂移告警', () => {
  const menus = [
    { id: 1, type: 2, path: '/custom/members', name: '成员', component: 'Old/members' }
  ]
  const result = planMenuRoutes(menus, {
    declarations: declarations([['custom/members/index', {}]]),
    componentByPath: new Map([['/custom/members', 'custom/members/index']]),
    describePage: describe({ 'custom/members/index': { kind: 'component' } })
  })

  assert.equal(result.routes[0].pageComponent, 'custom/members/index')
  assert.equal(result.routes[0].name, 'menu:1', '兜底路径不给 ApplicationHome 这类名字')
  assert.equal(result.warnings.length, 1)
  assert.match(result.warnings[0], /不在当前构建中/)
})

test('空 component 的目录型页面行按路径兜底，且不告警（那是常态不是漂移）', () => {
  const menus = [{ id: 1, type: 2, path: '/infra/file', name: '文件' }]
  const result = planMenuRoutes(menus, {
    componentByPath: new Map([['/infra/file', 'system/file/index']]),
    describePage: describe({ 'system/file/index': { kind: 'component' } })
  })

  assert.equal(result.routes[0].pageComponent, 'system/file/index')
  assert.deepEqual(result.warnings, [])
})

test('运行期注册的非组件页（元数据 / 画布）走 PageHost，不误判成 component', () => {
  const menus = [
    { id: 1, type: 2, path: '/meta', name: '元数据', component: 'runtime/meta' },
    { id: 2, type: 2, path: '/canvas', name: '画布', component: 'runtime/canvas' }
  ]
  const result = planMenuRoutes(menus, {
    describePage: describe({
      'runtime/meta': { kind: 'metadata' },
      'runtime/canvas': { kind: 'canvas' }
    })
  })

  assert.deepEqual(
    result.routes.map((route) => [route.path, route.mode]),
    [
      ['/meta', 'metadata'],
      ['/canvas', 'canvas']
    ]
  )
})

test('运行期注册的组件页同样按 component 挂载（页面助手不来自构建期 catalog）', () => {
  const menus = [{ id: 1, type: 2, path: '/agent', name: '页面助手', component: 'runtime/agent' }]
  const [route] = planMenuRoutes(menus, {
    // 故意不给 declarations：它只描述构建期 catalog
    describePage: describe({ 'runtime/agent': { kind: 'component' } })
  }).routes

  assert.equal(route.mode, 'component')
})

test('ApplicationHome 被识别成首页；其余路由不投票', () => {
  const menus = [
    { id: 1, type: 2, path: '/home', name: '首页', icon: 'ep:home-filled', component: 'demo/home' },
    { id: 2, type: 2, path: '/other', name: '其它', component: 'demo/other' }
  ]
  const result = planMenuRoutes(menus, {
    declarations: declarations([
      ['demo/home', { componentName: 'ApplicationHome' }],
      ['demo/other', { componentName: 'Other' }]
    ]),
    // 路由名走「按路径命中构建期声明」那条分支，所以两张表都要有。
    componentByPath: new Map([
      ['/home', 'demo/home'],
      ['/other', 'demo/other']
    ]),
    describePage: describe({ 'demo/home': { kind: 'component' }, 'demo/other': { kind: 'component' } })
  })

  assert.deepEqual(result.home, { path: '/home', title: '首页', icon: 'ep:home-filled' })
})

test('路由名是代码锚点：数据行路径变了（管理员改目录 URL）也不退化成 menu:<id>', () => {
  const menus = [{ id: 7, type: 2, path: '/renamed/x', name: 'X', component: 'demo/x' }]
  const [route] = planMenuRoutes(menus, {
    declarations: declarations([['demo/x', { componentName: 'SomeName' }]]),
    // 构建期声明里的路径是 /x，数据行被改成 /renamed/x：名字不该跟着 URL 漂。
    componentByPath: new Map([['/x', 'demo/x']]),
    describePage: describe({ 'demo/x': { kind: 'component' } })
  }).routes

  assert.equal(route.path, '/renamed/x')
  assert.equal(route.name, 'SomeName')
})

test('同一组件被多条菜单复用时路由名按菜单 id 区分，不互相覆盖', () => {
  const menus = [
    { id: 7, type: 2, path: '/x', name: 'X', component: 'demo/x' },
    { id: 8, type: 2, path: '/y', name: 'Y', component: 'demo/x' }
  ]
  const routes = planMenuRoutes(menus, {
    declarations: declarations([['demo/x', { componentName: 'SomeName' }]]),
    describePage: describe({ 'demo/x': { kind: 'component' } })
  }).routes

  assert.deepEqual(routes.map((route) => route.name).sort(), ['menu:7', 'menu:8'])
})

test('没有构建期声明时退回 menu:<id>（运行期注册的页面没有代码锚点）', () => {
  const menus = [{ id: 9, type: 2, path: '/agent', name: '页面助手', component: 'runtime/agent' }]
  const [route] = planMenuRoutes(menus, {
    describePage: describe({ 'runtime/agent': { kind: 'component' } })
  }).routes

  assert.equal(route.name, 'menu:9')
})

test('没有 ApplicationHome 时 home 为 null（壳据此走退化目标）', () => {
  const menus = [{ id: 1, type: 2, path: '/only', name: '唯一', component: 'demo/only' }]
  const result = planMenuRoutes(menus, {
    describePage: describe({ 'demo/only': { kind: 'component' } })
  })

  assert.equal(result.home, null)
})

test('mobileScreen 从页面形状透传（数据库行里没有这个字段）', () => {
  const menus = [{ id: 1, type: 2, path: '/field', name: '现场', component: 'demo/field' }]
  const [route] = planMenuRoutes(menus, {
    describePage: describe({ 'demo/field': { kind: 'component', mobileScreen: true } })
  }).routes

  assert.equal(route.meta.mobileScreen, true)
  // 旧写法归一成 layout：选壳只读一个字段，不会出现「一处读 layout、一处读 mobileScreen」。
  assert.equal(route.meta.layout, 'mobile')
})

test('layout 从页面形状透传：fullscreen 与 admin 都写进 meta', () => {
  const menus = [
    { id: 1, type: 2, path: '/cockpit', name: '驾驶舱', component: 'demo/cockpit' },
    { id: 2, type: 2, path: '/plain', name: '普通', component: 'demo/plain' }
  ]
  const result = planMenuRoutes(menus, {
    describePage: describe({
      'demo/cockpit': { kind: 'component', layout: 'fullscreen' },
      'demo/plain': { kind: 'component', layout: 'admin' }
    })
  })

  assert.equal(result.routes.find((route) => route.path === '/cockpit').meta.layout, 'fullscreen')
  assert.equal(result.routes.find((route) => route.path === '/plain').meta.layout, 'admin')
})

test('构建期声明优先于运行期页面形状，非法值被丢弃', () => {
  const menus = [{ id: 1, type: 2, path: '/cockpit', name: '驾驶舱', component: 'demo/cockpit' }]
  const declared = planMenuRoutes(menus, {
    declarations: new Map([['demo/cockpit', { layout: 'fullscreen' }]]),
    describePage: describe({ 'demo/cockpit': { kind: 'component' } })
  })
  assert.equal(declared.routes[0].meta.layout, 'fullscreen')

  // 写错的字面量不该落到 meta 上：后台壳是缺省，宁可退回缺省也不要一个谁也不认的值。
  const typo = planMenuRoutes(menus, {
    describePage: describe({ 'demo/cockpit': { kind: 'component', layout: 'fulscreen' } })
  })
  assert.equal(typo.routes[0].meta.layout, undefined)
})

test('runtimeResource 透传到 meta，普通页面不写这个键', () => {
  const menus = [
    { id: 1, type: 2, path: '/res', name: '资源', component: 'demo/res', runtimeResource: 'res:a' },
    { id: 2, type: 2, path: '/plain', name: '普通', component: 'demo/plain' }
  ]
  const result = planMenuRoutes(menus, {
    describePage: describe({ 'demo/res': { kind: 'component' }, 'demo/plain': { kind: 'component' } })
  })

  assert.equal(result.routes[0].meta.runtimeResource, 'res:a')
  assert.equal('runtimeResource' in result.routes[1].meta, false)
})

test('按钮（type=3）与目录（type=1）都不生成路由', () => {
  const menus = [
    { id: 1, type: 1, path: '/dir', name: '目录' },
    { id: 2, type: 3, path: '/btn', name: '按钮', component: 'demo/x' }
  ]
  const result = planMenuRoutes(menus, {
    describePage: describe({ 'demo/x': { kind: 'component' } })
  })

  assert.deepEqual(result.routes, [])
})

test('空菜单 / null 不炸，返回空结果', () => {
  for (const input of [null, undefined, []]) {
    const result = planMenuRoutes(input, { describePage: describe({}) })
    assert.deepEqual(result.routes, [])
    assert.equal(result.home, null)
    assert.deepEqual(result.warnings, [])
  }
})

test('实测组件名优先于路径兜底：两者都存在时用数据库里的那一个', () => {
  const menus = [{ id: 1, type: 2, path: '/custom/members', name: '成员', component: 'custom/members/v2' }]
  const result = planMenuRoutes(menus, {
    declarations: declarations([['custom/members/v2', {}], ['custom/members/index', {}]]),
    componentByPath: new Map([['/custom/members', 'custom/members/index']]),
    describePage: describe({
      'custom/members/v2': { kind: 'component' },
      'custom/members/index': { kind: 'component' }
    })
  })

  assert.equal(result.routes[0].pageComponent, 'custom/members/v2')
  assert.deepEqual(result.warnings, [], '数据库名有效时不该报漂移')
})

test('属于未安装市场条目的页面不挂路由：侧栏与直链一起失效', () => {
  const menus = [
    { id: 1, type: 1, path: '/iot', name: '物联网' },
    { id: 2, type: 2, path: 'device', name: '产品与设备', component: 'iot/assets/index', parentId: 1 },
    { id: 3, type: 2, path: '/custom/members', name: '成员', component: 'custom/members/index' }
  ]
  const options = {
    declarations: declarations([
      ['iot/assets/index', { componentName: 'IotAssets' }],
      ['custom/members/index', { componentName: 'CustomMembers' }]
    ]),
    describePage: describe({
      'iot/assets/index': { kind: 'component' },
      'custom/members/index': { kind: 'component' }
    })
  }

  // 装了：两页都在。这是「省略 uninstalledComponents」之外唯一该照常挂载的形态。
  assert.deepEqual(
    planMenuRoutes(menus, options).routes.map((route) => route.path),
    ['/iot/device', '/custom/members']
  )

  // 卸了：命中的那一行**连路由都不生成**，而不是只加 `meta.hidden`。
  // 只藏侧栏的话，书签/外部链接仍会命中路由 —— 正是「卸载了还能点进去」的样子。
  const planned = planMenuRoutes(menus, {
    ...options,
    uninstalledComponents: new Set(['iot/assets/index'])
  })
  assert.deepEqual(
    planned.routes.map((route) => route.path),
    ['/custom/members']
  )
  // 目录行本身没有组件，它不留空壳：`/iot` 从来就不生成路由，无需额外断言。
  assert.deepEqual(planned.warnings, [], '卸载是正常状态，不该刷成「组件漂移」告警')
})

test('uninstalledComponents 只挡它自己那一行，不误伤同路径兜底得来的别的组件', () => {
  // 数据库写的组件名不在本次构建里，路由按路径兜底到 `custom/members/index`。
  // 此时归属判据用的是**兜底后的那个组件名**（与侧栏过滤同一个字段），
  // 否则「卸载 A」会顺手把靠路径兜底的 B 也一起挡掉，或反之挡不住。
  const menus = [{ id: 1, type: 2, path: '/custom/members', name: '成员', component: 'custom/members/v2' }]
  const planned = planMenuRoutes(menus, {
    componentByPath: new Map([['/custom/members', 'custom/members/index']]),
    describePage: describe({ 'custom/members/index': { kind: 'component' } }),
    uninstalledComponents: new Set(['custom/members/v2'])
  })

  assert.deepEqual(
    planned.routes.map((route) => route.pageComponent),
    ['custom/members/index'],
    '按路径兜底出来的页面归兜底组件所有，与数据库里写的过期名字无关'
  )
})
test('停用菜单（status=0）不生成路由，启用行照常生成', () => {
  const menus = [
    { id: 1, type: 2, path: '/custom/disabled', name: '停用', component: 'custom/disabled/index', status: 0 },
    { id: 2, type: 2, path: '/custom/active', name: '启用', component: 'custom/active/index', status: 1 }
  ]
  const planned = planMenuRoutes(menus, {
    componentByPath: new Map([
      ['/custom/disabled', 'custom/disabled/index'],
      ['/custom/active', 'custom/active/index']
    ]),
    describePage: describe({
      'custom/disabled/index': { kind: 'component' },
      'custom/active/index': { kind: 'component' }
    })
  })

  assert.deepEqual(
    planned.routes.map((route) => route.path),
    ['/custom/active'],
    '停用行不装配路由，直链由兜底路由判定为已下线'
  )
})
