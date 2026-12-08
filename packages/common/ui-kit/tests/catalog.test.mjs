import test from 'node:test'
import assert from 'node:assert/strict'
import {
  buildNavigation,
  collectAccessiblePaths,
  collectCatalogDrift,
  collectNoCachePaths,
  declaredComponentsByPath,
  isMenuVisible,
  isStaleComponent,
  markDeprecatedSystemMenus,
  menuComponentWarning
} from '../frontend/features/navigation/catalog.mjs'
import { createDefaultMenus } from '../frontend/features/navigation/defaults.mjs'

const menus = [
  {
    id: 1,
    type: 1,
    path: '/custom',
    name: '配置目录',
    children: [
      {
        id: 2,
        type: 2,
        path: 'members',
        name: '配置名称',
        icon: 'ep:key',
        component: 'system/user/index',
        keepAlive: false
      },
      { id: 3, type: 2, path: 'details', name: '详情页', visible: false },
    ]
  }
]
const paths = ['/custom/members', '/custom/details', '/system/user']
test('配置的路径名称图标生效；详情页可访问但不出现在侧栏', () => {
  assert.deepEqual(buildNavigation(menus, paths), [
    {
      path: '/custom',
      title: '配置目录',
      icon: 'ep:document',
      data: { menuId: '1', menuType: 1, menuParentId: '0' },
      children: [
        {
          path: '/custom/members',
          title: '配置名称',
          icon: 'ep:key',
          data: { menuId: '2', menuType: 2, menuParentId: '1' }
        }
      ]
    }
  ])
  assert.deepEqual(
    [...collectAccessiblePaths(menus, paths)],
    ['/custom/members', '/custom/details']
  )
  assert.deepEqual([...collectNoCachePaths(menus, paths)], ['/custom/members'])
})
// 「告警管理 → 告警中心 → 四个页面」：目录必须按自己的 children 展开，不能因为
// URL 长得像旧的顶层目录（/iot/alert-center）就被折叠成一个叶子节点。
// 2026-12-08 之前 `/iot/alert-center` 有一条特例，把目录改写成「点一下进场景联动」；
// 收进「告警管理」后那条特例会藏掉整组子页面。
test('告警中心作为告警管理的子目录时展开四个页面，而不是折叠成一个叶子', () => {
  const tree = [
    {
      id: 10,
      type: 1,
      path: '/iot/alert',
      name: '告警管理',
      children: [
        { id: 11, type: 2, path: 'config', name: '告警配置', component: 'iot/alert/config/index' },
        {
          id: 12,
          type: 1,
          path: '/iot/alert-center',
          name: '告警中心',
          children: [
            { id: 13, type: 2, path: '/iot/rule/engine', name: '场景联动', component: 'iot/rule/engine/index' },
            { id: 14, type: 2, path: '/iot/alert/record', name: '告警记录', component: 'iot/alert/record/index' },
            { id: 15, type: 2, path: '/iot/alert/notify-policy', name: '通知策略', component: 'iot/alert/notify-policy/index' },
            { id: 16, type: 2, path: '/iot/alert/notify-group', name: '通知组', component: 'iot/alert/notify-group/index' }
          ]
        },
        { id: 17, type: 2, path: 'recipient', name: '告警接收人', component: 'iot/alert/recipient/index' }
      ]
    }
  ]
  const built = buildNavigation(tree, [
    '/iot/alert/config',
    '/iot/rule/engine',
    '/iot/alert/record',
    '/iot/alert/notify-policy',
    '/iot/alert/notify-group',
    '/iot/alert/recipient'
  ])
  assert.equal(built.length, 1)
  const [group] = built
  assert.deepEqual(group.children.map((item) => item.title), ['告警配置', '告警中心', '告警接收人'])
  const center = group.children[1]
  // 目录节点自己不带 children 就说明被折叠了：四个页面会同时从侧栏消失。
  assert.deepEqual(center.children.map((item) => item.path), [
    '/iot/rule/engine',
    '/iot/alert/record',
    '/iot/alert/notify-policy',
    '/iot/alert/notify-group'
  ])
})

// 移动壳不挂菜单（只有可选的 MOBILE_HEADER_SLOT / MOBILE_FOOTER_SLOT），
// PC 侧栏与移动端消费同一棵导航树 —— 所以「手机上不显示」只能等于「PC 上也不显示」。
// 这条把「不存在第二套判据」钉成契约：任何一端想单独隐藏入口，都必须在源码外另想办法
// （注册移动槽位时不给它），而不是给菜单行加一个只有一端认识的字段。
test('菜单显隐只有一个判据：visible，PC 与移动端不可能分叉', () => {
  // 判据本身：只认 visible 的四种「假」（后端的 boolean / 数字 / 字符串两种写法）。
  for (const row of [
    { visible: false },
    { visible: 0 },
    { visible: 'false' },
    { visible: '0' }
  ]) {
    assert.equal(isMenuVisible(row), false, JSON.stringify(row))
    assert.deepEqual(buildNavigation([{ id: 1, type: 2, path: '/x', name: 'X', ...row }], ['/x']), [])
  }
  // 缺字段 / true / 'true' / 任意真值：可见（权限接口不承诺 visible，缺省必须放行）。
  for (const row of [{}, { visible: true }, { visible: 'true' }, { visible: 1 }, { visible: null }]) {
    assert.equal(isMenuVisible(row), true, JSON.stringify(row))
  }
  // 任何「移动端专用」的显隐字段都不该影响侧栏：它读不到就从没被约定过。
  const withMobileOnlyFlag = buildNavigation(
    [{ id: 1, type: 2, path: '/x', name: 'X', mobileHidden: true, hideOnMobile: true }],
    ['/x']
  )
  assert.equal(withMobileOnlyFlag.length, 1)
})

test('不回退组件文件路径；空授权及未安装页面不能变成导航', () => {
  assert.deepEqual(buildNavigation(menus, ['/system/user']), [])
  assert.deepEqual([...collectAccessiblePaths([], paths)], [])
  assert.equal(collectAccessiblePaths(null, paths), null)
})
test('演示菜单也来自锚点契约，父关系由身份解析', () => {
  const result = createDefaultMenus({
    menus: [
      { metaId: 'page', parentMetaId: 'group', type: 2, name: '页面', path: 'item' },
      { metaId: 'group', parentMetaId: null, type: 1, name: '目录', path: '/group' }
    ]
  })
  assert.equal(result[0].parentId, result[1].id)
  assert.equal(result[1].parentId, 0)
})
test('目录是详情页、环路与非法路径不会放行', () => {
  assert.deepEqual(buildNavigation([{ ...menus[0], visible: false }], paths), [])
  assert.deepEqual(
    buildNavigation([{ id: 1, parentId: 1, path: '/loop', name: '环路' }], ['/loop']),
    []
  )
  assert.deepEqual(
    buildNavigation([{ id: 1, type: 2, path: '/a/../b', name: '非法' }], ['/a/../b']),
    []
  )
})

test('扁平记录与权限树的路径授权及缓存结果一致', () => {
  const flat = [
    { ...menus[0], children: undefined },
    ...menus[0].children.map((row) => ({ ...row, parentId: 1 }))
  ]
  assert.deepEqual(buildNavigation(flat, paths), buildNavigation(menus, paths))
  assert.deepEqual(collectAccessiblePaths(flat, paths), collectAccessiblePaths(menus, paths))
  assert.deepEqual(collectNoCachePaths(flat, paths), collectNoCachePaths(menus, paths))
  // 目录变成详情页（`visible: false`）时：侧栏整支不出现，但**可访问路径照旧** ——
  // 详情页与其子页面都要能直达，否则「在视图管理里藏起一个目录」等于把下面所有页面
  // 一起从书签里删掉（`collectAccessiblePaths` 判的是「构建产物里有没有这一页」）。
  assert.deepEqual(buildNavigation([{ ...menus[0], visible: false }], paths), [])
  assert.deepEqual(
    [...collectAccessiblePaths([{ ...menus[0], visible: false }], paths)],
    ['/custom/members', '/custom/details']
  )
})

// 权限接口（AuthMenu）不返回 type：只有带 component 的才是可挂载页面，
// 没有 component 的分组不能因为 type 缺失而变成可访问页面，也不能整棵被丢掉。
test('权限接口缺 type 时按 component 区分目录与页面', () => {
  const permissionMenus = [
    {
      id: '1',
      path: '/system',
      name: '系统管理',
      component: null,
      parentId: '0',
      children: [
        {
          id: '100',
          path: 'user',
          name: '用户管理',
          component: 'system/user/index',
          parentId: '1',
          children: []
        }
      ]
    }
  ]
  const paths = ['/system/user']
  assert.deepEqual(buildNavigation(permissionMenus, paths), [
    {
      path: '/system',
      title: '系统管理',
      icon: 'ep:document',
      data: { menuId: '1', menuType: undefined, menuParentId: '0' },
      children: [
        {
          path: '/system/user',
          title: '用户管理',
          icon: 'ep:document',
          data: { menuId: '100', menuType: undefined, menuParentId: '1' }
        }
      ]
    }
  ])
  assert.deepEqual([...collectAccessiblePaths(permissionMenus, paths)], ['/system/user'])
  // 纯目录不能被当成页面放进授权集合。
  assert.deepEqual([...collectAccessiblePaths(permissionMenus, ['/system'])], [])
})

// 侧栏右键快捷管理靠节点身份回填表单：身份必须随导航树透传，且不改变路径/标题语义。
test('导航节点携带菜单身份，供侧栏右键管理回读', () => {
  const [dir] = buildNavigation(menus, paths)
  assert.deepEqual(dir.data, { menuId: '1', menuType: 1, menuParentId: '0' })
  assert.deepEqual(dir.children[0].data, { menuId: '2', menuType: 2, menuParentId: '1' })
})

// `system_menu.id` 是 `BIGINT`：`9000000000021` / `-88464600172792` 这类 19 位编号
// 过 `Number()` 会丢末位，而右键管理回填表单、拖拽排序都按这个值定位菜单 ——
// 丢位的症状是「改的是隔壁那条」。身份一律保留十进制字符串。
test('19 位菜单编号原样透传，不经 Number 丢位', () => {
  const bigMenus = [
    {
      id: 915788642910208,
      type: 1,
      path: '/scada',
      name: '组态',
      children: [{ id: '-88464600172792', type: 2, path: 'edit', name: '编辑', component: 'mobile/edit/index' }]
    }
  ]
  const [dir] = buildNavigation(bigMenus, ['/scada/edit'])
  assert.equal(dir.data.menuId, '915788642910208')
  assert.equal(dir.children[0].data.menuId, '-88464600172792')
  assert.equal(dir.children[0].data.menuParentId, '915788642910208')
})

// 运行期资源不在 `system_menu` 里，id 是 `runtime-resource:<code>` 这种字符串，
// 所以 `menuId` 必然是 undefined。只判数字 id 的话「基础设施」下那一串页面连右键都弹不出来
// （实测反馈：这些菜单为什么不能右键）。身份因此必须有第二个来源：`runtimeResource`。
test('运行期资源节点带上资源编码，右键才能识别它们的身份', () => {
  const runtimeMenus = [
    {
      id: 2,
      type: 1,
      path: '/infra',
      name: '基础设施',
      children: [
        { id: 'runtime-resource:iot_work_order', type: 2, path: 'iot_work_order', name: '工单', runtimeResource: 'iot_work_order' },
        { id: 30, type: 2, path: 'data', name: '数据管理', component: 'data/index', componentName: 'RuntimeData' }
      ]
    }
  ]
  const [dir] = buildNavigation(runtimeMenus, ['/infra/iot_work_order', '/infra/data'])
  const [runtimeNode, staticNode] = dir.children
  assert.deepEqual(runtimeNode.data, {
    menuId: undefined,
    menuType: 2,
    menuParentId: '2',
    runtimeResource: 'iot_work_order'
  })
  // 静态页面没有资源编码这位：键直接不存在，而不是 `undefined`
  assert.equal('runtimeResource' in staticNode.data, false)
})

test('旧系统页面保留原路由并追加已弃用标记，目录和运行期资源不标记', () => {
  const marked = markDeprecatedSystemMenus([
    {
      id: 10,
      type: 1,
      path: '/system',
      name: '系统管理',
      children: [
        { id: 11, type: 2, path: 'user', name: '用户管理', component: 'system/user/index' },
        { id: 12, type: 3, path: 'user/create', name: '新增用户' },
        { id: 13, type: 2, path: 'menu', name: '视图管理', component: 'system/menu/index' },
        { id: 14, type: 2, path: 'runtime', name: '运行期用户', runtimeResource: 'system_users' }
      ]
    }
  ])
  assert.equal(marked[0].name, '系统管理')
  assert.equal(marked[0].children[0].name, '用户管理（已弃用）')
  assert.equal(marked[0].children[1].name, '新增用户')
  assert.equal(marked[0].children[2].name, '视图管理')
  assert.equal(marked[0].children[3].name, '运行期用户')

  const flat = markDeprecatedSystemMenus([
    { id: 20, parentId: 0, type: 1, path: '/system', name: '系统管理' },
    { id: 21, parentId: 20, type: 2, path: 'role', name: '角色管理', component: 'system/role/index' }
  ])
  assert.equal(flat[1].name, '角色管理（已弃用）')
})

// 线上实例：页面从 `Fault/faultList` 移到 `Repair/faultList`，数据库 `component` 仍是旧值。
// 这个旧组件名在本次构建里不存在 → 路由不注册、侧栏条目按路径判为不可用而消失。
// URL 才是用户的契约：构建产物声明了这个路径，就必须能按路径找回组件。
test('菜单组件名过期时按 URL 找回构建产物的组件', () => {
  const catalog = {
    menus: [
      { metaId: 'directory:/Repair', type: 1, path: '/Repair', parentMetaId: null },
      {
        metaId: 'pkg:Fault-faultList',
        type: 2,
        path: 'faultList',
        parentMetaId: 'directory:/Repair',
        component: 'Repair/faultList/index'
      }
    ]
  }
  const declared = declaredComponentsByPath(catalog)
  assert.equal(declared.get('/Repair/faultList'), 'Repair/faultList/index')

  // 数据库里的旧值：路径没变，组件名过期。
  const staleMenus = [
    {
      id: 1,
      type: 1,
      path: '/Repair',
      name: '维修管理',
      children: [
        {
          id: 2,
          type: 2,
          path: 'faultList',
          name: '故障上报记录',
          component: 'Fault/faultList/index'
        }
      ]
    }
  ]
  const drift = collectCatalogDrift(staleMenus, catalog)
  assert.deepEqual(drift, [
    {
      path: '/Repair/faultList',
      expected: 'Repair/faultList/index',
      actual: 'Fault/faultList/index'
    }
  ])
  // 路由装配按路径兜底后，这条路径仍然可访问。
  assert.deepEqual(
    [...collectAccessiblePaths(staleMenus, [...declared.keys()])],
    ['/Repair/faultList']
  )
})

test('组件一致或数据库多出旧菜单时不算漂移（避免每次登录都重发同步）', () => {
  const catalog = {
    menus: [
      { metaId: 'directory:/Repair', type: 1, path: '/Repair', parentMetaId: null },
      {
        metaId: 'pkg:Repair-faultList',
        type: 2,
        path: 'faultList',
        parentMetaId: 'directory:/Repair',
        component: 'Repair/faultList/index'
      }
    ]
  }
  const same = [
    {
      id: 1,
      type: 1,
      path: '/Repair',
      name: '维修管理',
      children: [
        {
          id: 2,
          type: 2,
          path: 'faultList',
          name: '故障上报记录',
          component: 'Repair/faultList/index'
        }
      ]
    }
  ]
  assert.deepEqual(collectCatalogDrift(same, catalog), [])
  // 数据库里还留着构建产物没声明的旧菜单（如已下线页面）：归同步逻辑管，不算漂移。
  const extra = [
    ...same,
    { id: 9, type: 2, path: '/legacy/page', name: '旧页面', component: 'legacy/page/index' }
  ]
  assert.deepEqual(collectCatalogDrift(extra, catalog), [])
  // 未加载菜单（null）不产生差异判定。
  assert.deepEqual(collectCatalogDrift(null, catalog), [])
})

// 线上实例：`/infra/file` 是「有子级页面、自身没有组件」的目录型页面行
// （子级是 `/infra/file/file` → `infra/file/index`）。同步不会给它写 component，
// 若把空组件也算漂移，每次登录都会重发一次全量同步且永不收敛。
test('页面行组件为空时不算漂移（否则每次登录都白跑全量同步）', () => {
  const catalog = {
    menus: [
      { metaId: 'directory:/infra', type: 1, path: '/infra', parentMetaId: null },
      {
        metaId: 'pkg:infra-file',
        type: 2,
        path: 'file',
        parentMetaId: 'directory:/infra',
        component: 'infra/file/index'
      }
    ]
  }
  const menusWithChild = [
    {
      id: 2,
      type: 1,
      path: '/infra',
      name: '基础设施',
      children: [
        {
          id: 1243,
          type: 2,
          path: 'file',
          name: '文件管理',
          component: '',
          children: [
            { id: 1090, type: 2, path: 'file', name: '文件列表', component: 'infra/file/index' }
          ]
        }
      ]
    }
  ]
  assert.deepEqual(collectCatalogDrift(menusWithChild, catalog), [])
  // 子级页面路径确实可用（可用性判定与漂移判定是两件事）。
  assert.deepEqual(
    [...collectAccessiblePaths(menusWithChild, ['/infra/file/file'])],
    ['/infra/file/file']
  )
})

// 宿主 `router.ts` 的兜底告警与 `collectCatalogDrift()` 必须共用同一判据，否则同一行
// 会一边「不算漂移」一边每轮刷 warn（线上 `/infra/file` 的「组件 (空)」就是这么来的）。
test('兜底告警只在数据库写了过期组件名时发，空组件是正常路径', () => {
  // 空组件：目录型页面行，按路径兜底成功 → 不告警。
  assert.equal(
    menuComponentWarning({ id: 1243, name: '文件管理', component: '' }, '/infra/file', 'infra/file/index'),
    null
  )
  // 完全没有 component 字段（权限接口不返回该键）同样不告警。
  assert.equal(
    menuComponentWarning({ id: 1243, name: '文件管理' }, '/infra/file', 'infra/file/index'),
    null
  )
  // 过期组件名（旧客户端同步留下的值）：兜底发生了，要留痕迹。
  assert.equal(
    menuComponentWarning(
      { id: 2, name: '故障上报记录', component: 'Fault/faultList/index' },
      '/Repair/faultList',
      'Repair/faultList/index'
    ),
    '菜单 故障上报记录（/Repair/faultList）的组件 Fault/faultList/index 不在当前构建中，按路径挂载为 Repair/faultList/index'
  )
  // 组件名与构建产物一致：走的是首选分支，压根不该走到兜底告警。
  assert.equal(
    menuComponentWarning(
      { id: 2, name: '故障上报记录', component: 'Repair/faultList/index' },
      '/Repair/faultList',
      'Repair/faultList/index'
    ),
    null
  )
})

test('isStaleComponent 与告警共用同一判据，且对空白组件串不误判', () => {
  assert.equal(isStaleComponent({ component: '' }, 'infra/file/index'), false)
  assert.equal(isStaleComponent({ component: '   ' }, 'infra/file/index'), false)
  assert.equal(isStaleComponent({}, 'infra/file/index'), false)
  assert.equal(isStaleComponent(null, 'infra/file/index'), false)
  assert.equal(isStaleComponent({ component: 'Fault/x' }, 'Repair/x'), true)
  assert.equal(isStaleComponent({ component: 'Repair/x' }, 'Repair/x'), false)
  // 漂移判定与告警判定必须同时为真，否则两处会各自漂移。
  const row = { component: 'Fault/x' }
  assert.equal(isStaleComponent(row, 'Repair/x'), menuComponentWarning(row, '/p', 'Repair/x') !== null)
})

// 线上实例（2026-11-24）：用户把「地区管理」2083 的 visible 打开，侧栏仍然不出现。
// 两个闸门叠在一起，只修一个都还是看不到；这条用例把「必须同时满足」钉住：
//   ① 构建产物里必须有这一页（`available` 来自 `virtual:page-catalog`）；
//   ② 数据库行的 visible 必须是 true。
// 曾经的误判是「打开 visible 就该出现」，而 ① 没满足时 router 与导航都会静默跳过。
test('页面未进构建产物时，打开 visible 也不会出现在侧栏', () => {
  const areaRow = {
    id: '2083',
    type: 2,
    path: 'area',
    name: '地区管理',
    component: 'system/area/index',
    visible: true
  }
  const systemDir = { id: '1', type: 1, path: '/system', name: '系统管理', children: [areaRow] }
  const builtWithoutArea = ['/system/user']

  assert.deepEqual(buildNavigation([systemDir], builtWithoutArea), [])
  assert.equal(collectAccessiblePaths([systemDir], builtWithoutArea).has('/system/area'), false)

  // ① 补上构建产物后，② 的 visible 才是决定项。
  const built = ['/system/area']
  assert.equal(JSON.stringify(buildNavigation([systemDir], built)).includes('地区管理'), true)
  assert.equal(
    JSON.stringify(
      buildNavigation([{ ...systemDir, children: [{ ...areaRow, visible: false }] }], built)
    ).includes('地区管理'),
    false
  )
  // 隐藏只影响侧栏，不影响可访问性（详情页/隐藏页仍要能直接打开）。
  assert.equal(
    collectAccessiblePaths([{ ...systemDir, children: [{ ...areaRow, visible: false }] }], built)
      .has('/system/area'),
    true
  )
})

// 构建产物里有这一页、数据库行也可见时，URL 必须是「目录 + 相对段」拼出来的 `/system/area`。
// 拼错的表现与「菜单没开」完全一样（侧栏点了 404），所以单独钉一次。
test('目录相对路径拼成 /system/area 后才算可访问', () => {
  const menus = [
    {
      id: '1',
      type: 1,
      path: '/system',
      name: '系统管理',
      children: [
        { id: '2083', type: 2, path: 'area', name: '地区管理', component: 'system/area/index' }
      ]
    }
  ]
  assert.equal(collectAccessiblePaths(menus, ['/system/area']).has('/system/area'), true)
  assert.equal(collectAccessiblePaths(menus, ['/area']).has('/system/area'), false)
  assert.deepEqual(buildNavigation(menus, ['/system/area'])[0].children[0].path, '/system/area')
})
