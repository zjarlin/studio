// @vitest-environment node
import { afterEach, describe, expect, it } from 'vitest'
import { existsSync, mkdtempSync, mkdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { collectCatalog } from '../frontend/catalog/lifecycle.ts'
import { menuCatalogExtension } from '../frontend/catalog/menu-extension.ts'
import { collectMenuCatalog } from '../frontend/menu-catalog.ts'
import { pinyinSlug, slugSegment } from '../frontend/catalog/pinyin-slug.ts'

// 拼音来自宿主依赖，所以「能解析到」的那组用例必须挂在真实宿主上；
// 「宿主没装」的那组用一个没有 node_modules 的空目录。
//
// 宿主位置**向上找**而不是写死 `../../../../../ui`：本包在 `packages/common/` 下时是
// 五层、搬进 `packages/common/infra-ui/` 之后是六层，写死层数的结果是整组用例
// 挂在「从 studio/ui/package.json 解析不到 pinyin-pro」上 —— 看起来像拼音坏了，
// 实际只是路径少了一级。
//
// studio 也可能**单独检出**（GitHub Actions 的 zjarlin/studio 仓库，没有宿主 `ui/`）：
// 那时候测试用的是 studio 自己工作区根里的 `pinyin-pro`（studio/package.json 的
// devDependencies 声明了它，扮演「本地宿主」）。两种形态都必须能跑，
// 否则「抽出来能独立发布」这条契约在 CI 上直接不成立。
function findWorkspaceRoot(): string {
  for (let current = import.meta.dirname; ; current = path.dirname(current)) {
    if (existsSync(path.join(current, 'package.json'))) return current
    if (path.dirname(current) === current) {
      throw new Error(`从 ${import.meta.dirname} 向上找不到工作区根（含 package.json 的那一层）`)
    }
  }
}
const WORKSPACE_ROOT = findWorkspaceRoot()

/**
 * 这个 `root`（被测宿主目录）能拿到 `pinyin-pro` 吗 —— 按 Node 的目录链向上找。
 *
 * `pinyin-pro` 是可选 peer，**装在哪一层由包管理器决定**：npm 时代必在
 * `ui/node_modules/pinyin-pro`；bun workspaces（hoisted 布局）把它提升到工作区根
 * `node_modules/pinyin-pro`，`ui/node_modules` 只留版本冲突的那几份。
 * 写死某一层的结果是整组用例挂在「解析不到 pinyin-pro」上 —— 看起来像拼音坏了。
 */
function pinyinProOf(root: string): string | undefined {
  for (let current = root; ; current = path.dirname(current)) {
    const candidate = path.join(current, 'node_modules', 'pinyin-pro')
    if (existsSync(path.join(candidate, 'package.json'))) return candidate
    if (path.dirname(current) === current) return undefined
  }
}
const HOST_PINYIN = pinyinProOf(WORKSPACE_ROOT)
if (HOST_PINYIN === undefined) {
  throw new Error(`从 ${WORKSPACE_ROOT} 向上找不到 pinyin-pro：先在工作区根跑 \`bun install\``)
}
// 收窄成 `string`：上面的 throw 只对控制流生效，`const` 的推断类型仍是
// `string | undefined`，直接塞给 `symlinkSync` 会在 TS 7 的严格签名下报 TS2345
// （旧版 tsc 放过是因为 `PathLike` 曾含 `undefined`，那不是合法值）。
const HOST_PINYIN_DIR: string = HOST_PINYIN

const roots: string[] = []
afterEach(() => roots.splice(0).forEach((root) => rmSync(root, { recursive: true, force: true })))

/** 造一个最小宿主；`withPinyin` 决定它有没有 pinyin-pro。没有旁路配置文件，字段全在 v-meta 里。 */
function host(files: Record<string, string>, options: { withPinyin: boolean }) {
  const root = mkdtempSync(path.join(tmpdir(), 'path-derivation-'))
  roots.push(root)
  writeFileSync(path.join(root, 'package.json'), JSON.stringify({ name: 'demo', dependencies: {} }))
  mkdirSync(path.join(root, 'src/views'), { recursive: true })
  for (const [relative, content] of Object.entries(files)) {
    const file = path.join(root, 'src/views', relative)
    mkdirSync(path.dirname(file), { recursive: true })
    writeFileSync(file, content)
  }
  if (options.withPinyin) {
    mkdirSync(path.join(root, 'node_modules'), { recursive: true })
    symlinkSync(HOST_PINYIN_DIR, path.join(root, 'node_modules/pinyin-pro'), 'dir')
  }
  return root
}

/** 页面：最外层那个 v-meta 就是页面锚点，不需要 page: true，也不需要 v-meta:id。 */
const page = (meta: string) => `<template><div ${meta} /></template>`
const meta = (extra: string, name = '故障上报记录') => `v-meta="{ name: '${name}', ${extra} }"`

/** 默认宿主装了 pinyin-pro；要钉目录 URL 就在页面里写 `parent`（没有旁路配置表）。 */
const catalogOf = (files: Record<string, string>) =>
  collectMenuCatalog(host(files, { withPinyin: true }), [], ['src/views'])

/** 取某类型的菜单，按页面上的文档序（sort）排好，方便断言按钮的先后。 */
function ofType(catalog: ReturnType<typeof catalogOf>, type: number) {
  return catalog.menus.filter((menu) => menu.type === type).sort((left, right) => left.sort - right.sort)
}

const BUTTONS = (inner: string) => `<template>
  <div v-meta="{ parentName: '巡检管理', name: '巡检路线' }">
    ${inner}
  </div>
</template>`

describe('拼音路径', () => {
  it('中文逐音节转连字符，ASCII 原样保留', () => {
    expect(pinyinSlug('维修管理', { root: WORKSPACE_ROOT, what: '目录' })).toBe('wei-xiu-guan-li')
    expect(pinyinSlug('故障上报记录', { root: WORKSPACE_ROOT, what: '页面' })).toBe('gu-zhang-shang-bao-ji-lu')
    expect(pinyinSlug('文字生成 3D', { root: WORKSPACE_ROOT, what: '页面' })).toBe('wen-zi-sheng-cheng-3d')
    expect(slugSegment('faultList', { root: WORKSPACE_ROOT, what: '页面' })).toBe('faultList')
    expect(slugSegment('repair-task', { root: WORKSPACE_ROOT, what: '页面' })).toBe('repair-task')
    expect(slugSegment('维修任务', { root: WORKSPACE_ROOT, what: '页面' })).toBe('wei-xiu-ren-wu')
  })

  it('直调 pinyinSlug 时缺 pinyin-pro 会点名缺什么，并给出两条出路', () => {
    const root = host({}, { withPinyin: false })
    expect(() => pinyinSlug('维修管理', { root, what: '目录名（parentName）' })).toThrow(/pinyin-pro/)
    expect(() => pinyinSlug('维修管理', { root, what: '目录名（parentName）' })).toThrow(/显式写 path/)
  })

  it('路径全来自 ASCII 文件夹时不需要 pinyin-pro：约定优先于拼音兜底', () => {
    const root = host(
      { 'mobile/home/index.vue': page(meta("parentName: '移动端'", '移动首页')) },
      { withPinyin: false },
    )
    const catalog = collectMenuCatalog(root, [], ['src/views'])
    expect(catalog.menus.filter((menu) => menu.type !== 3).map((menu) => menu.path).sort()).toEqual([
      '/mobile',
      'home',
    ])
  })
})

describe('目录：URL 就是文件位置', () => {
  it('只写 parentName：目录与页面都取文件夹位置，不碰中文名', () => {
    const catalog = catalogOf({ 'Repair/faultList/index.vue': page(meta("parentName: '维修管理'")) })
    const directory = catalog.menus.find((menu) => menu.type === 1)
    const pageMenu = catalog.menus.find((menu) => menu.type === 2)
    // 目录 = 页面的上级文件夹，`Repair/` → `/Repair`；改中文名不影响 URL。
    expect(directory).toMatchObject({ name: '维修管理', path: '/Repair' })
    // 页面取文件位置，不取中文名 —— 改名字不该改 URL。
    expect(pageMenu).toMatchObject({ path: 'faultList', component: 'Repair/faultList/index' })
    expect(pageMenu?.parentMetaId).toBe(`directory:${directory?.path}`)
  })

  it('group 是 parentName 的同义词：存量写法不用改', () => {
    const legacy = catalogOf({ 'Repair/faultList/index.vue': page(meta("group: '维修管理'")) })
    const modern = catalogOf({ 'Repair/faultList/index.vue': page(meta("parentName: '维修管理'")) })
    expect(legacy.menus).toEqual(modern.menus)
  })

  it('parentName 递归三层：页面直接挂页面下，顶层目录由文件夹决定', () => {
    const catalog = catalogOf({
      'a/index.vue': page(meta("parentName: '运维中心', name: '设备'")),
      'b/index.vue': page(meta("parentName: '设备', name: '巡检'")),
      'c/index.vue': page(meta("parentName: '巡检', name: '路线'")),
    })
    const byName = new Map(catalog.menus.map((menu) => [menu.name, menu]))
    // 三页都在根下：没有文件夹能表达目录，退回拼音；页面路径仍是文件名。
    expect(byName.get('运维中心')).toMatchObject({ type: 1, path: '/yun-wei-zhong-xin', parentMetaId: null })
    // 二级：页面「设备」挂在它下面，路径取文件位置 a；目录只有一段，剥掉一层后为空，退回文件名
    expect(byName.get('设备')).toMatchObject({ type: 2, path: 'a' })
    expect(byName.get('设备')?.parentMetaId).toBe('directory:/yun-wei-zhong-xin')
    // 三级：页面「巡检」挂在页面「设备」下，路径再拼一段
    expect(byName.get('巡检')).toMatchObject({ type: 2, path: 'b' })
    expect(byName.get('巡检')?.parentMetaId).toBe(byName.get('设备')?.metaId)
    // 四级：同理
    expect(byName.get('路线')).toMatchObject({ type: 2, path: 'c' })
    expect(byName.get('路线')?.parentMetaId).toBe(byName.get('巡检')?.metaId)
  })

  it('显式声明 directory 的节点也能再套一层中文父级', () => {
    const catalog = catalogOf({
      'x/index.vue': page(meta("directory: true, name: '巡检管理', parentName: '运维中心'", '巡检管理')),
      'y/index.vue': page(meta("parentName: '巡检管理'")),
    })
    const byName = new Map(catalog.menus.map((menu) => [menu.name, menu]))
    // `x/index.vue` 与 `y/index.vue` 都在根下：公共前缀为空，退回拼音（不猜一个错的文件夹）。
    expect(byName.get('运维中心')).toMatchObject({ type: 1, path: '/yun-wei-zhong-xin' })
    expect(byName.get('巡检管理')).toMatchObject({ type: 1, path: 'xun-jian-guan-li' })
    expect(byName.get('巡检管理')?.parentMetaId).toBe('directory:/yun-wei-zhong-xin')
  })

  it('同一中文名声明两个不同 URL 直接报错，不静默挑一个', () => {
    // 目录 URL 归宿主目录表之后，包内唯一还能制造这种冲突的写法就是显式声明目录；
    // 冲突检查必须继续存在，否则同一个中文名会分裂成两个目录、角色授权也跟着分裂。
    expect(() =>
      catalogOf({
        'a/index.vue': page("v-meta=\"{ directory: true, name: '维修管理', path: '/Repair' }\""),
        'b/index.vue': page("v-meta=\"{ directory: true, name: '维修管理', path: '/Other' }\""),
      }),
    ).toThrow(/目录声明冲突/)
  })

  it('两个中文名落到同一路径时直接报错，不静默共用目录', () => {
    // 路径来自文件夹：两个不同中文名共用 `Repair/` 就会争同一个目录 URL。
    expect(() =>
      catalogOf({
        'Repair/a/index.vue': page(meta("parentName: '维修管理'", '甲')),
        'Repair/b/index.vue': page(meta("parentName: '维保管理'", '乙')),
      }),
    ).toThrow(/目录声明冲突|页面路径重复/)
  })

  it('parentName 带「/」视为歧义，要求用 parent 写路径', () => {
    expect(() => catalogOf({ 'a/index.vue': page(meta("parentName: '设备/维修管理'")) })).toThrow(
      /parentName 是另一个节点的中文名/,
    )
  })

  // 兼容承诺（第三方页面包 / 存量宿主，不能删）：v-meta 里的 `parent` 依旧有效。
  // 本仓自己的页面改由宿主目录表钉住，这里保留唯一一条兼容用例，同时守住「父目录没有中文名就报错」。
  it('v-meta 里的 parent 依旧被接受：配 parentName 正常产出，缺中文名直接报错', () => {
    // 写了 parentName：目录 URL 由页面钉住，整条链路不需要目录表，也不需要 pinyin-pro。
    const root = host(
      { 'Repair/assign/index.vue': page(meta("parent: '/Repair', parentName: '维修管理'", '维修指派')) },
      { withPinyin: false },
    )
    const catalog = collectMenuCatalog(root, [], ['src/views'])
    expect(catalog.menus.find((menu) => menu.type === 1)).toMatchObject({ name: '维修管理', path: '/Repair' })
    expect(catalog.menus.find((menu) => menu.type === 2)).toMatchObject({ path: 'assign' })
    // 没写 parentName：不拿路径末段顶替目录中文名。
    expect(() => catalogOf({ 'Repair/assign/index.vue': page(meta("parent: '/Repair'", '维修指派')) })).toThrow(
      /还没有中文名/,
    )
  })

  it('ASCII 名字原样当目录路径，不被小写成另一种写法', () => {
    const catalog = catalogOf({ 'docs/index.vue': page(meta("parentName: 'FAQ'", '常见问题')) })
    expect(catalog.menus.find((menu) => menu.type === 1)).toMatchObject({ name: 'FAQ', path: '/FAQ' })
  })
})

describe('页面路径：文件位置，显式 path 永远赢', () => {
  it('同组任意一页写 parent 就钉住目录 URL，其余页面只写 parentName 也跟着走', () => {
    const catalog = catalogOf({
      'Repair/repair-task/index.vue': page(meta("parentName: '维修管理', parent: '/Repair'", '维修任务')),
      'Repair/faultList/index.vue': page(meta("parentName: '维修管理'")),
    })
    const dirs = catalog.menus.filter((menu) => menu.type === 1)
    expect(dirs).toHaveLength(1)
    expect(dirs[0]).toMatchObject({ name: '维修管理', path: '/Repair' })
    // 文件遍历顺序不该影响结果：两个页面都挂到 /Repair 下。
    expect(catalog.menus.filter((menu) => menu.type === 2).map((menu) => menu.path).sort()).toEqual(['faultList', 'repair-task'])
  })

  it('页面写绝对 path 时可以挂到分组目录下：目录只管侧栏层级，不拼进页面路由', () => {
    // 种子里的「告警中心」是 `/iot/alert-center`，而四个流程页的路由仍是 `/iot/alert/*`
    // 与 `/iot/rule/*`。目录 URL 与页面 URL 分属两套契约；强行要求前缀一致会把已有路由
    // 改成 `/iot/alert-center/alert/record`，或者在侧栏多出一个 `/gao-jing-zhong-xin` 目录。
    const catalog = catalogOf({
      'Alert/record/index.vue': page(
        meta("parentName: '告警中心', parent: '/iot/alert-center', path: '/iot/alert/record'", '记录'),
      ),
      'Alert/notify/index.vue': page(meta("parentName: '告警中心', path: '/iot/alert/notify'", '通知')),
    })
    expect(catalog.menus.find((menu) => menu.type === 1)).toMatchObject({
      name: '告警中心',
      path: '/iot/alert-center',
    })
    expect(
      catalog.menus
        .filter((menu) => menu.type === 2)
        .map((menu) => menu.path)
        .sort(),
    ).toEqual(['/iot/alert/notify', '/iot/alert/record'])
  })

  it('分组目录的 URL 落在另一个目录下时，分组目录自己也挂到那个目录下', () => {
    // 「物联网」由文件位置 `/iot` 推导出来；「告警中心」的 URL 由页面的 parent
    // 钉成 `/iot/alert-center`，它的上一级正好是「物联网」。侧栏层级与 URL 是两件事：
    // 目录仍用完整 URL `/iot/alert-center`，但在树里排在「物联网」下面。
    const catalog = catalogOf({
      'iot/home/index.vue': page(meta("parentName: '物联网'", '首页')),
      'Alert/record/index.vue': page(
        meta("parentName: '告警中心', parent: '/iot/alert-center', path: '/iot/alert/record'", '记录'),
      ),
    })
    const byName = new Map(catalog.menus.map((menu) => [menu.name, menu]))
    expect(byName.get('物联网')).toMatchObject({ type: 1, path: '/iot', parentMetaId: null })
    expect(byName.get('告警中心')).toMatchObject({
      type: 1,
      path: 'alert-center',
      parentMetaId: 'directory:/iot',
    })
    expect(byName.get('记录')).toMatchObject({
      type: 2,
      path: '/iot/alert/record',
      parentMetaId: 'directory:/iot/alert-center',
    })
  })

  it('不写 parentName 的页面是一级菜单，路径取文件位置', () => {
    const catalog = catalogOf({ 'home/index.vue': page(meta('', '首页')) })
    expect(catalog.menus).toHaveLength(1)
    expect(catalog.menus[0]).toMatchObject({ path: '/home', parentMetaId: null, type: 2, name: '首页' })
  })

  it('非 index.vue 用文件名而不是文件夹名：同一目录放多个页面不会撞路径', () => {
    const catalog = catalogOf({
      'examples/crud.vue': page(meta("parentName: '功能示例'", '普通 CRUD')),
      'examples/tree-table.vue': page(meta("parentName: '功能示例'", '左树右表')),
    })
    expect(catalog.menus.filter((menu) => menu.type === 2).map((menu) => menu.path).sort()).toEqual(['crud', 'tree-table'])
  })

  it('显式多段 path 保留文件夹链：嵌套页面不塌成 detail', () => {
    const catalog = catalogOf({
      'iot/substation/index.vue': page(meta("parentName: '物联网', parent: '/iot'", '变电站')),
      'iot/substation/detail/index.vue': page(meta("parentName: '物联网'", '变电站详情')),
    })
    const paths = catalog.menus.filter((menu) => menu.type === 2).map((menu) => menu.path).sort()
    expect(paths).toEqual(['substation', 'substation/detail'])
  })

  it('中文文件夹名转拼音，页面按文件链剥掉目录段', () => {
    const catalog = catalogOf({
      '报修/受理/index.vue': page(meta("parentName: '报修管理'", '受理')),
      '报修/受理/待办/index.vue': page(meta("parentName: '报修管理'", '待办')),
    })
    // 公共前缀只有 `报修/` 一段 → 目录 /bao-xiu；`报修/受理/待办` 剥一层后保留 `shou-li/dai-ban`。
    expect(catalog.menus.find((menu) => menu.type === 1)).toMatchObject({ path: '/bao-xiu' })
    const paths = catalog.menus.filter((menu) => menu.type === 2).map((menu) => menu.path).sort()
    expect(paths).toEqual(['shou-li', 'shou-li/dai-ban'])
  })

  it('显式 path 永远赢：写了的页面不跟着目录走，未写的页面跟着目录走', () => {
    const catalog = catalogOf({
      '维修/placed/index.vue': page(
        meta("parentName: '维修管理', parent: '/custom', path: '/custom/place'"),
      ),
      '维保/保养/index.vue': page(meta("parentName: '维修管理'", '保养')),
    })
    const pages = catalog.menus.filter((menu) => menu.type === 2)
    expect(pages.find((menu) => menu.name === '故障上报记录')?.path).toBe('place')
    expect(pages.find((menu) => menu.name === '故障上报记录')?.parentMetaId).toBe('directory:/custom')
    // 同组另一条只写 parentName 的页面对齐已登记目录，目录不会被拼音再建一个。
    expect(pages.find((menu) => menu.name === '保养')?.path).toBe('bao-yang')
    expect(pages.find((menu) => menu.name === '保养')?.parentMetaId).toBe('directory:/custom')
  })

  it('只写多段 path、不写父级的页面是独立一级页面，不凭空造目录', () => {
    const catalog = catalogOf({
      'system/dict/data/index.vue': page(meta("path: '/dict/type/data/:dictType', hidden: true", '字典数据')),
    })
    expect(catalog.menus.filter((menu) => menu.type === 1)).toHaveLength(0)
    expect(catalog.menus[0]).toMatchObject({ path: '/dict/type/data/:dictType', parentMetaId: null })
  })

  it('推导出两条同 URL 的页面时直接报错，不靠后端路由二选一', () => {
    expect(() =>
      catalogOf({
        'Repair/assign.vue': page(meta("parentName: '维修管理'", '维修指派')),
        'Repair/assign/index.vue': page(meta("parentName: '维修管理'", '维修指派详情')),
      }),
    ).toThrow(/页面路径重复/)
  })

  it('缺 pinyin-pro 时，页面自己钉了目录与 URL 就完全不推导', () => {
    const root = host(
      {
        'Reports/summary/index.vue': page(
          meta("parentName: '报表', parent: '/reports', path: '/reports/summary'", '汇总'),
        ),
      },
      { withPinyin: false },
    )
    const catalog = collectMenuCatalog(root, [], ['src/views'])
    expect(catalog.menus.map((menu) => menu.path).sort()).toEqual(['/reports', 'summary'])
  })
})

describe('页面身份：不再强制 v-meta:id', () => {
  it('没有 id 也能推导：组件路径去掉 /index', () => {
    const catalog = catalogOf({
      'iot/alert/config/index.vue': page(meta("parentName: '物联网', parent: '/iot'", '告警配置')),
    })
    expect(catalog.menus.find((menu) => menu.type === 2)?.metaId).toBe('demo:iot-alert-config')
  })

  it('非 index 页面用文件名', () => {
    const catalog = catalogOf({ 'examples/crud.vue': page(meta('', '普通 CRUD')) })
    expect(catalog.menus[0]?.metaId).toBe('demo:examples-crud')
  })

  it('显式 v-meta:id 优先于推导（存量 51 处写法继续有效）', () => {
    const catalog = catalogOf({
      'Fault/faultList/index.vue': `<template><div v-meta:id="'Fault-faultList'" v-meta="{ name: '故障上报记录' }" /></template>`,
    })
    expect(catalog.menus[0]?.metaId).toBe('demo:Fault-faultList')
  })
})

describe('路由记录名：由 defineOptions 推导，不手写', () => {
  const sfc = (name: string, metaText: string) => `<script setup lang="ts">
defineOptions({ name: '${name}' })
</script>
${page(metaText)}`

  it('只写 parentName + name：componentName 取同文件 defineOptions 的值', () => {
    const catalog = catalogOf({ 'Repair/faultList/index.vue': sfc('RepairFaultList', meta("parentName: '维修管理'")) })
    expect(catalog.menus.find((menu) => menu.type === 2)?.componentName).toBe('RepairFaultList')
  })

  it('显式 componentName 仍然有效：与 defineOptions 一致时可写也可不写', () => {
    const catalog = catalogOf({
      'Repair/faultList/index.vue': sfc('RepairFaultList', meta("parentName: '维修管理', componentName: 'RepairFaultList'")),
    })
    expect(catalog.menus.find((menu) => menu.type === 2)?.componentName).toBe('RepairFaultList')
  })

  it('显式 componentName 与 defineOptions 打架时构建失败，不靠运行期运气', () => {
    expect(() =>
      catalogOf({
        'Repair/faultList/index.vue': sfc('RepairFaultList', meta("parentName: '维修管理', componentName: 'RepairTask'")),
      }),
    ).toThrow(/defineOptions/)
  })

  it('没有 defineOptions 时用组件路径兜底：改一次文件名就有一个稳定名字', () => {
    const catalog = catalogOf({ 'Repair/faultList/index.vue': page(meta("parentName: '维修管理'")) })
    expect(catalog.menus.find((menu) => menu.type === 2)?.componentName).toBe('RepairFaultList')
  })

  it('邻段重复词根只留一次：Repair/repair-task → RepairTask', () => {
    const catalog = catalogOf({ 'Repair/repair-task/index.vue': page(meta("parentName: '维修管理'", '维修任务')) })
    expect(catalog.menus.find((menu) => menu.type === 2)?.componentName).toBe('RepairTask')
  })

  it('两个页面推导出同名时构建失败：路由名重名会让 router.push({ name }) 跳错页', () => {
    expect(() =>
      catalogOf({
        'Repair/faultList/index.vue': page(meta("parentName: '维修管理'", '故障列表')),
        'Repair/fault_list.vue': page(meta("parentName: '维修管理'", '另一个故障列表')),
      }),
    ).toThrow(/组件名重复/)
  })

  it('icon / order 写在 v-meta 里会告警，但值照采：首扫仍按前端默认值落地', () => {
    const root = host(
      {
        'Repair/faultList/index.vue': page(
          `v-meta="{ name: '故障列表', order: 7, icon: 'ep:cpu', parentName: '维修管理' }"`,
        ),
      },
      { withPinyin: true },
    )
    const logs: string[] = []
    const snapshot = collectCatalog({
      root,
      packages: [],
      hostViews: ['src/views'],
      extensions: [menuCatalogExtension()],
      log: (message) => logs.push(message),
    })
    expect(logs.filter((line) => line.includes('v-meta 的 order 以后端菜单配置为准'))).toHaveLength(1)
    expect(logs.filter((line) => line.includes('v-meta 的 icon 以后端菜单配置为准'))).toHaveLength(1)
    // 告警只是劝删：值照旧采集，否则新菜单首扫就丢图标、排到最前面。
    expect(snapshot.menus.find((menu) => menu.type === 2)).toMatchObject({ icon: 'ep:cpu', sort: 7 })
  })

  it('目录与按钮没有路由名：componentName 为空串', () => {
    const catalog = catalogOf({
      'Repair/faultList/index.vue': `<template><div v-meta="{ directory: true, name: '维修管理' }"><el-button @click="handleAdd">新增</el-button></div></template>`,
    })
    expect(catalog.menus.every((menu) => menu.componentName === '')).toBe(true)
  })
})

describe('按钮：文案即名字，v-meta 全省', () => {
    it('只要是个 el-button 就自动进权限管理：名字取插槽文案', () => {
    const catalog = catalogOf({
      'p/index.vue': BUTTONS(`
        <el-button @click="handleAdd">新增</el-button>
        <el-button type="danger" @click="handleDelete">删除</el-button>`),
    })
    const actions = ofType(catalog, 3)
    expect(actions.map((menu) => menu.name)).toEqual(['新增', '删除'])
    expect(actions.map((menu) => menu.metaId)).toEqual(['demo:p#btn-xin-zeng', 'demo:p#btn-shan-chu'])
    const host = catalog.menus.find((menu) => menu.type === 2)
    expect(actions.every((menu) => menu.parentMetaId === host?.metaId)).toBe(true)
    // 按钮不参与路由。
    expect(actions.every((menu) => menu.path === '')).toBe(true)
    expect(actions.every((menu) => menu.component === '')).toBe(true)
  })

  it('v-hasPermi 的权限码落库；一个按钮可以要求多个权限码（换行分隔）', () => {
    const catalog = catalogOf({
      'p/index.vue': BUTTONS(`
        <el-button v-hasPermi="['inspection:route:add']" @click="handleAdd">新增</el-button>
        <el-button v-hasPermi="['a:b:c', 'd:e:f']" @click="handleAudit">审核</el-button>`),
    })
    const actions = catalog.menus.filter((menu) => menu.type === 3)
    expect(actions.find((menu) => menu.name === '新增')?.permission).toBe('inspection:route:add')
    expect(actions.find((menu) => menu.name === '审核')?.permission).toBe('a:b:c\nd:e:f')
  })

  it('权限码不是身份：两个按钮共用同一权限码也不合并', () => {
    const catalog = catalogOf({
      'p/index.vue': BUTTONS(`
        <el-button v-hasPermi="['DELETE:/x/**']" @click="handleBatchDelete">批量删除</el-button>
        <el-button v-hasPermi="['DELETE:/x/**']" @click="handleDelete(row.id)">删除</el-button>`),
    })
    const actions = catalog.menus.filter((menu) => menu.type === 3)
    expect(actions.map((menu) => menu.metaId)).toEqual(['demo:p#btn-pi-liang-shan-chu', 'demo:p#btn-shan-chu'])
    expect(actions.map((menu) => menu.permission)).toEqual(['DELETE:/x/**', 'DELETE:/x/**'])
  })

  it('同一页同名按钮用 @click 区分，且与文件里先后顺序无关', () => {
    const forward = catalogOf({
      'p/index.vue': BUTTONS(`
        <el-button @click="openForm('create')">新增</el-button>
        <el-button @click="openForm('update', row.id)">编辑</el-button>
        <el-button @click="openForm('update', scope.row.id)">编辑</el-button>`),
    }).menus.filter((menu) => menu.type === 3)
    const backward = catalogOf({
      'p/index.vue': BUTTONS(`
        <el-button @click="openForm('update', scope.row.id)">编辑</el-button>
        <el-button @click="openForm('update', row.id)">编辑</el-button>
        <el-button @click="openForm('create')">新增</el-button>`),
    }).menus.filter((menu) => menu.type === 3)
    const ids = (list: typeof forward) => list.map((menu) => menu.metaId).sort()
    expect(ids(forward)).toEqual(ids(backward))
    expect(ids(forward)).toEqual([
      'demo:p#btn-bian-ji--openform-update-row-id',
      'demo:p#btn-bian-ji--openform-update-scope-row-id',
      'demo:p#btn-xin-zeng',
    ])
    // 顺序不影响 id，但 sort 按文档序（输出按 metaId 排序，所以这里比集合）。
    expect(forward.map((menu) => [menu.name, menu.sort]).sort((a, b) => Number(a[1]) - Number(b[1]))).toEqual([
      ['新增', 1],
      ['编辑', 2],
      ['编辑', 3],
    ])
  })

  it('文案与 @click 都相同的重复按钮只采集一次', () => {
    const catalog = catalogOf({
      'p/index.vue': BUTTONS(`
        <el-button @click="handleAdd">新增</el-button>
        <el-button @click="handleAdd">新增</el-button>`),
    })
    expect(catalog.menus.filter((menu) => menu.type === 3)).toHaveLength(1)
  })

  it('插值文案不猜，跳过；纯图标按钮也跳过', () => {
    const catalog = catalogOf({
      'p/index.vue': BUTTONS(`
        <el-button @click="handleAdd">{{ t('common.add') }}</el-button>
        <el-button @click="handleDelete"><Icon icon="ep:delete" /></el-button>
        <el-button @click="handleOk">确定</el-button>`),
    })
    expect(catalog.menus.filter((menu) => menu.type === 3).map((menu) => menu.name)).toEqual(['确定'])
  })

  it('嵌套元素与图标不影响文案；空白折叠', () => {
    const catalog = catalogOf({
      'p/index.vue': BUTTONS(`
        <el-button @click="handleAdd">
          <Icon class="mr-5px" icon="ep:plus" />
          新增配置
        </el-button>`),
    })
    expect(catalog.menus.filter((menu) => menu.type === 3).map((menu) => menu.name)).toEqual(['新增配置'])
  })

  it('el-radio-button / el-checkbox-button 不采集；只有 el-button 算按钮', () => {
    const catalog = catalogOf({
      'p/index.vue': BUTTONS(`
        <el-radio-button label="day">日</el-radio-button>
        <el-checkbox-button label="all">全选</el-checkbox-button>
        <el-button-group>
          <el-button @click="handlePrev">上一页</el-button>
        </el-button-group>`),
    })
    expect(catalog.menus.filter((menu) => menu.type === 3).map((menu) => menu.name)).toEqual(['上一页'])
  })

  it('页面标 button: false 时整页不采集按钮', () => {
    const catalog = catalogOf({
      'p/index.vue': `<template><div v-meta="{ parentName: '巡检管理', name: '巡检路线', button: false }">
        <el-button @click="handleAdd">新增</el-button></div></template>`,
    })
    expect(catalog.menus.filter((menu) => menu.type === 3)).toHaveLength(0)
  })

  it('显式写 v-meta 的组件仍然优先：名字与权限码用手写的', () => {
    const catalog = catalogOf({
      'p/index.vue': BUTTONS(`
        <Auth v-meta="{ parentName: '巡检路线', name: '新增按钮', permission: 'x:y:z' }" />`),
    })
    const actions = catalog.menus.filter((menu) => menu.type === 3)
    expect(actions).toHaveLength(1)
    expect(actions[0]).toMatchObject({ name: '新增按钮', permission: 'x:y:z' })
  })

  it('el-button 上的 v-meta 是覆盖值：同一个按钮只产出一行（不重复采集）', () => {
    const catalog = catalogOf({
      'p/index.vue': BUTTONS(`
        <el-button v-hasPermi="['x:y:delete']" v-meta="{ name: '删除' }" @click="handleDelete">删除</el-button>
        <el-button @click="handleAdd">新增</el-button>`),
    })
    const actions = ofType(catalog, 3)
    // 负样本：把 `marked` 循环里的 `if (isButtonTag(...)) continue` 去掉 → 这里会变成 4 行。
    expect(actions.map((menu) => menu.name)).toEqual(['删除', '新增'])
    expect(actions.map((menu) => menu.metaId)).toEqual(['demo:p#btn-shan-chu', 'demo:p#btn-xin-zeng'])
    expect(actions.map((menu) => menu.sort)).toEqual([1, 2])
  })

  it('插值文案的按钮：手写 name 就能采，只写 permission 仍跳过（名字不能猜）', () => {
    const catalog = catalogOf({
      'p/index.vue': BUTTONS(`
        <el-button v-meta="{ name: '导出', permission: 'x:y:export' }" @click="handleExport">{{ label }}</el-button>
        <el-button v-hasPermi="['x:y:audit']" @click="handleAudit">{{ label }}</el-button>`),
    })
    const actions = ofType(catalog, 3)
    expect(actions.map((menu) => menu.name)).toEqual(['导出'])
    expect(actions[0]).toMatchObject({ permission: 'x:y:export', sort: 1 })
  })

  it('button: false 只关自动采集：手写 v-meta 的按钮照采', () => {
    const catalog = catalogOf({
      'p/index.vue': `<template><div v-meta="{ parentName: '巡检管理', name: '巡检路线', button: false }">
        <el-button @click="handleAdd">新增</el-button>
        <el-button v-meta="{ name: '导出' }" @click="handleExport">{{ label }}</el-button></div></template>`,
    })
    expect(catalog.menus.filter((menu) => menu.type === 3).map((menu) => menu.name)).toEqual(['导出'])
  })

  it('el-button 上的 v-meta 声明 page / directory 直接报错', () => {
    expect(() =>
      catalogOf({
        'p/index.vue': BUTTONS(`<el-button v-meta="{ page: true, name: '新增' }" @click="handleAdd">新增</el-button>`),
      }),
    ).toThrow(/el-button 上的 v-meta 只用来覆盖按钮字段/)
  })

  it('包装组件（el-dropdown）上的权限码下放给里面唯一的按钮', () => {
    const catalog = catalogOf({
      'p/index.vue': BUTTONS(`
        <el-dropdown v-hasPermi="['system:user:update-password', 'system:permission:assign-user-role']">
          <el-button type="primary" link>更多</el-button>
          <template #dropdown>
            <el-dropdown-menu>
              <el-dropdown-item command="reset">重置密码</el-dropdown-item>
            </el-dropdown-menu>
          </template>
        </el-dropdown>`),
    })
    const actions = ofType(catalog, 3)
    // 按钮名字仍是插槽文案；权限码来自包装组件（运行期它就把整棵子树一起藏起来）。
    expect(actions.map((menu) => menu.name)).toEqual(['更多'])
    expect(actions[0]?.permission).toBe('system:user:update-password\nsystem:permission:assign-user-role')
  })

  it('按钮自己写了 v-hasPermi 时，包装组件的权限码不覆盖它', () => {
    const catalog = catalogOf({
      'p/index.vue': BUTTONS(`
        <el-dropdown v-hasPermi="['outer:code']">
          <el-button v-hasPermi="['inner:code']">更多</el-button>
        </el-dropdown>`),
    })
    expect(ofType(catalog, 3)[0]?.permission).toBe('inner:code')
  })

  it('包装组件的 v-meta 并进唯一按钮：一行，名字与权限码都取包装层', () => {
    const catalog = catalogOf({
      'p/index.vue': BUTTONS(`
        <el-dropdown v-meta="{ name: '更多操作' }" v-hasPermi="['outer:code']">
          <el-button link>更多</el-button>
        </el-dropdown>`),
    })
    const actions = ofType(catalog, 3)
    // 负样本：不把包装层 v-meta 并进按钮 → 这里会多出一行「更多操作」。
    expect(actions).toHaveLength(1)
    expect(actions[0]).toMatchObject({ name: '更多操作', permission: 'outer:code' })
  })

  it('包装层与按钮都写了 v-meta：按钮自己的字段赢（就近优先）', () => {
    const catalog = catalogOf({
      'p/index.vue': BUTTONS(`
        <el-dropdown v-meta="{ name: '更多操作', permission: 'outer:code' }">
          <el-button link v-meta="{ name: '更多' }">更多</el-button>
        </el-dropdown>`),
    })
    const actions = ofType(catalog, 3)
    expect(actions).toHaveLength(1)
    expect(actions[0]).toMatchObject({ name: '更多', permission: 'outer:code' })
  })

  it('嵌套包装：两层各写一个字段，里层赢，仍只出一行', () => {
    const catalog = catalogOf({
      'p/index.vue': BUTTONS(`
        <el-dropdown v-meta="{ name: '更多操作', permission: 'outer:code' }">
          <el-tooltip v-meta="{ name: '更多' }">
            <el-button link>更多</el-button>
          </el-tooltip>
        </el-dropdown>`),
    })
    const actions = ofType(catalog, 3)
    expect(actions).toHaveLength(1)
    expect(actions[0]).toMatchObject({ name: '更多', permission: 'outer:code' })
  })

  it('包装层写了 v-meta 但包了多个按钮：不合并，包装层自己仍是一行', () => {
    const catalog = catalogOf({
      'p/index.vue': BUTTONS(`
        <el-dropdown v-meta="{ name: '更多操作' }">
          <el-button @click="a">更多</el-button>
          <el-button @click="b">设置</el-button>
        </el-dropdown>`),
    })
    expect(ofType(catalog, 3).map((menu) => menu.name)).toEqual(['更多操作', '更多', '设置'])
  })

  it('包装组件里有多个按钮时不下放权限码，改为点名', () => {
    const logs: string[] = []
    const root = host(
      {
        'p/index.vue': BUTTONS(`
        <el-dropdown v-hasPermi="['x:y:z']">
          <el-button @click="a">更多</el-button>
          <el-button @click="b">设置</el-button>
        </el-dropdown>`),
      },
      { withPinyin: true },
    )
    collectMenuCatalog(root, [], ['src/views'], { log: (message) => logs.push(message) })
    const actions = collectMenuCatalog(root, [], ['src/views']).menus.filter((menu) => menu.type === 3)
    expect(actions.map((menu) => menu.permission)).toEqual(['', ''])
    expect(logs.join('\n')).toMatch(/有 2 个按钮/)
  })

  it('被页面锚点当成页面壳的文件不再误报「文件没有页面锚点」', () => {
    const logs: string[] = []
    const root = host(
      {
        'system/menu/index.vue': `<script setup lang="ts">
import MenuManagement from './MenuManagement.vue'
</script>
<template><MenuManagement v-meta="{ page: true, name: '视图管理' }" /></template>`,
        'system/menu/MenuManagement.vue': `<template><div>
          <el-button v-hasPermi="['system:menu:create']">新增</el-button></div></template>`,
      },
      { withPinyin: true },
    )
    const catalog = collectMenuCatalog(root, [], ['src/views'], { log: (message) => logs.push(message) })
    // 按钮已经挂到壳页面上，说明「有人管」。
    expect(catalog.menus.filter((menu) => menu.type === 3).map((menu) => menu.name)).toEqual(['新增'])
    expect(logs.join('\n')).not.toMatch(/没有页面锚点/)
  })

  it('只有 v-if 权限门、没有 v-meta 的文件也要被扫到并点名（预筛不能整文件跳过）', () => {
    // 迁移后这类文件里一个 `v-meta` / `v-hasPermi` 都没有。`needsTemplate` 只认旧标记时，
    // 文件根本不解析 → 连「权限码不会进菜单目录」的告警都没有，权限码静默消失。
    const logs: string[] = []
    const root = host(
      {
        'reports/export/index.vue': `<template><div>
          <el-button v-if="$hasPermi(['report:export:download'])" @click="exportExcel">导出</el-button></div></template>`,
      },
      { withPinyin: true },
    )
    collectMenuCatalog(root, [], ['src/views'], { log: (message) => logs.push(message) })
    expect(logs.join('\n')).toMatch(/文件没有页面锚点，1 个权限码不会进菜单目录：report:export:download/)
  })

  it('只有 <Auth permi> 的文件同样要被扫到并点名', () => {
    const logs: string[] = []
    const root = host(
      {
        'reports/export/index.vue': `<template><div>
          <Auth permi="report:export:download"><el-button @click="exportExcel">导出</el-button></Auth></div></template>`,
      },
      { withPinyin: true },
    )
    collectMenuCatalog(root, [], ['src/views'], { log: (message) => logs.push(message) })
    expect(logs.join('\n')).toMatch(/文件没有页面锚点，1 个权限码不会进菜单目录：report:export:download/)
  })

  it('真的没有页面锚点的文件仍然点名（壳之外）', () => {
    const logs: string[] = []
    const root = host(
      {
        'reports/export/index.vue': `<template><div>
          <el-button v-hasPermi="['report:export:download']">导出</el-button></div></template>`,
      },
      { withPinyin: true },
    )
    collectMenuCatalog(root, [], ['src/views'], { log: (message) => logs.push(message) })
    expect(logs.join('\n')).toMatch(/文件没有页面锚点，1 个权限码不会进菜单目录：report:export:download/)
  })

  it('页面壳：锚点是自闭合组件 + 相对导入 .vue 时，按钮归到壳页面', () => {
    const catalog = catalogOf({
      'pages/route/index.vue': `<script setup lang="ts">
import RouteWorkspace from './RouteWorkspace.vue'
</script>
<template><RouteWorkspace v-meta="{ parentName: '巡检管理', name: '巡检路线' }" /></template>`,
      'pages/route/RouteWorkspace.vue': `<script setup lang="ts">
const handleAdd = () => {}
const handleDelete = () => {}
</script>
<template><div>
  <el-button v-hasPermi="['inspection:route:add']" @click="handleAdd">新增</el-button>
  <el-button v-hasPermi="['inspection:route:remove']" @click="handleDelete">删除</el-button>
</div></template>`,
    })
    const page = catalog.menus.find((menu) => menu.type === 2)
    expect(page).toMatchObject({ name: '巡检路线', metaId: 'demo:pages-route' })
    const actions = ofType(catalog, 3)
    expect(actions.map((menu) => menu.name)).toEqual(['新增', '删除'])
    expect(actions.map((menu) => menu.metaId)).toEqual([
      'demo:pages-route#btn-xin-zeng',
      'demo:pages-route#btn-shan-chu',
    ])
    expect(actions.map((menu) => menu.permission)).toEqual(['inspection:route:add', 'inspection:route:remove'])
    // 按钮挂在「壳页面」上，而不是壳组件文件自己的路径（那个文件没有页面锚点）。
    expect(actions.every((menu) => menu.parentMetaId === page?.metaId)).toBe(true)
    expect(catalog.menus.filter((menu) => menu.type === 2)).toHaveLength(1)
  })

  it('页面壳：壳里的按钮接在本文件按钮之后排 sort，而不是各自从 1 开始', () => {
    const catalog = catalogOf({
      'pages/route/index.vue': `<script setup lang="ts">
import RouteWorkspace from './RouteWorkspace.vue'
</script>
<template><div>
  <RouteWorkspace v-meta="{ page: true, parentName: '巡检管理', name: '巡检路线' }" />
  <el-button @click="handleExport">导出</el-button>
</div></template>`,
      'pages/route/RouteWorkspace.vue': `<template><div>
  <el-button @click="handleAdd">新增</el-button>
  <el-button @click="handleDelete">删除</el-button>
</div></template>`,
    })
    expect(
      ofType(catalog, 3).map((menu) => [menu.name, menu.sort]),
    ).toEqual([
      ['导出', 1],
      ['新增', 2],
      ['删除', 3],
    ])
  })

  it('页面壳：别名导入不猜 —— 不采集按钮、不抛错，只留一条日志', () => {
    const root = host(
      {
        'pages/route/index.vue': `<script setup lang="ts">
import RouteWorkspace from '@ui-kit/components/RouteWorkspace.vue'
</script>
<template><RouteWorkspace v-meta="{ parentName: '巡检管理', name: '巡检路线' }" /></template>`,
      },
      { withPinyin: true },
    )
    const logs: string[] = []
    const snapshot = collectCatalog({
      root,
      packages: [],
      hostViews: ['src/views'],
      extensions: [menuCatalogExtension()],
      log: (message) => logs.push(message),
    })
    expect(snapshot.menus.filter((menu) => menu.type === 3)).toHaveLength(0)
    expect(logs.filter((line) => line.includes('别名'))).toHaveLength(1)
  })

  it('页面壳：壳自己也声明 page 时不跳转（否则同一批按钮会挂两处）', () => {
    const catalog = catalogOf({
      'pages/route/index.vue': `<script setup lang="ts">
import RouteWorkspace from './RouteWorkspace.vue'
</script>
<template><RouteWorkspace v-meta="{ parentName: '巡检管理', name: '巡检路线' }" /></template>`,
      'pages/route/RouteWorkspace.vue': `<template><div v-meta="{ page: true, name: '巡检工作台' }">
  <el-button @click="handleAdd">新增</el-button>
</div></template>`,
    })
    const pages = catalog.menus.filter((menu) => menu.type === 2)
    expect(pages.map((menu) => menu.name).sort()).toEqual(['巡检工作台', '巡检路线'])
    const actions = catalog.menus.filter((menu) => menu.type === 3)
    expect(actions.map((menu) => menu.name)).toEqual(['新增'])
    expect(actions[0]?.parentMetaId).toBe(pages.find((menu) => menu.name === '巡检工作台')?.metaId)
  })

  it('页面锚点带插槽时不跳转：按钮仍按本文件采集', () => {
    const catalog = catalogOf({
      'pages/route/index.vue': `<script setup lang="ts">
import ContentWrap from '@ui-kit/components/high-level/content-wrap.vue'
</script>
<template><ContentWrap v-meta="{ parentName: '巡检管理', name: '巡检路线' }">
  <el-button @click="handleAdd">新增</el-button>
</ContentWrap></template>`,
    })
    const page = catalog.menus.find((menu) => menu.type === 2)
    const actions = ofType(catalog, 3)
    expect(actions.map((menu) => menu.name)).toEqual(['新增'])
    expect(actions[0]?.parentMetaId).toBe(page?.metaId)
  })

  it('没有页面锚点的文件不采集按钮（组件内部实现不进菜单）', () => {
    const catalog = catalogOf({
      'components/BizAddBtn.vue': `<template><div>
        <el-button @click="handleAdd">新增</el-button></div></template>`,
    })
    expect(catalog.menus).toEqual([])
  })
})

// ---------------------------------------------------------------------------
// 权限门：运行时用 v-if（不创建组件就不发请求），元数据必须照样认出权限码
// ---------------------------------------------------------------------------

describe('权限门：v-if / <Auth permi> 都要能把权限码采集进目录', () => {
  /** 同一段按钮模板，分别用三种写法表达「这个按钮需要 x:y:z」，采出来的权限码必须一致。 */
  const gate = (inner: string) =>
    catalogOf({ 'p/index.vue': BUTTONS(inner) })
      .menus.filter((menu) => menu.type === 3)
      .map((menu) => [menu.name, menu.permission])

  it('v-if="$hasPermi([...])" 与 v-hasPermi 采到同一个权限码', () => {
    expect(gate(`<el-button v-if="$hasPermi(['x:y:z'])" @click="handleAdd">新增</el-button>`)).toEqual([
      ['新增', 'x:y:z'],
    ])
    // 负样本：采集器不认 v-if 时这里会是 ['新增', '']（存量改写后权限码整页丢失）。
    expect(gate(`<el-button v-hasPermi="['x:y:z']" @click="handleAdd">新增</el-button>`)).toEqual([
      ['新增', 'x:y:z'],
    ])
  })

  it('多个权限码保持数组原样，按行拼接', () => {
    expect(gate(`<el-button v-if="$hasPermi(['a:b:c', 'd:e:f'])" @click="handleAudit">审核</el-button>`)).toEqual([
      ['审核', 'a:b:c\nd:e:f'],
    ])
  })

  it('与业务条件相与：业务条件不影响「按钮需要什么权限」', () => {
    expect(gate(`<el-button v-if="ok && $hasPermi(['x:y:add'])" @click="handleAdd">新增</el-button>`)).toEqual([
      ['新增', 'x:y:add'],
    ])
    // 反向顺序同样成立（改写时权限条件可能在前也可能在后）。
    expect(gate(`<el-button v-if="$hasPermi(['x:y:add']) && ok" @click="handleAdd">新增</el-button>`)).toEqual([
      ['新增', 'x:y:add'],
    ])
  })

  it('v-else-if 上的权限门同样落码', () => {
    expect(
      gate(`
        <el-button v-if="readonly" @click="handleView">查看</el-button>
        <el-button v-else-if="$hasPermi(['DELETE:/x/**'])" @click="handleDelete">删除</el-button>`),
    ).toEqual([
      ['查看', ''],
      ['删除', 'DELETE:/x/**'],
    ])
  })

  it('角色门不产生权限码；但会与权限门并存采集', () => {
    expect(gate(`<el-button v-if="$hasRole(['admin'])" @click="handleAdd">新增</el-button>`)).toEqual([['新增', '']])
    expect(gate(`<el-button v-if="$hasPermi(['x:y:add']) && $hasRole(['admin'])" @click="handleAdd">新增</el-button>`)).toEqual([
      ['新增', 'x:y:add'],
    ])
  })

  it('多余括号不影响识别', () => {
    expect(gate(`<el-button v-if="($hasPermi(['GET:/d/**']))" @click="handleView">查看</el-button>`)).toEqual([
      ['查看', 'GET:/d/**'],
    ])
  })

  it('读不出确切语义的写法一律放弃，绝不猜码', () => {
    // `||`：有可能是「任一权限即可」，也可能是「无权限也能看」，不猜。
    expect(gate(`<el-button v-if="$hasPermi(['x:y:z']) || isAdmin" @click="handleAdd">新增</el-button>`)).toEqual([
      ['新增', ''],
    ])
    // 取反：语义是「没有这个权限才显示」，当成需要该权限正好相反。
    expect(gate(`<el-button v-if="!$hasPermi(['x:y:z'])" @click="handleAdd">新增</el-button>`)).toEqual([['新增', '']])
    // 变量实参：静态读不出来。
    expect(gate(`<el-button v-if="$hasPermi(codes)" @click="handleAdd">新增</el-button>`)).toEqual([['新增', '']])
  })

  it('纯业务条件（没有权限函数）不产生权限码', () => {
    expect(gate(`<el-button v-if="row.status === 1" @click="handleAdd">新增</el-button>`)).toEqual([['新增', '']])
  })

  it('<Auth permi> 一行属性同时喂运行时门与元数据登记', () => {
    expect(gate(`<Auth permi="x:y:z"><el-button @click="handleAdd">新增</el-button></Auth>`)).toEqual([
      ['新增', 'x:y:z'],
    ])
    expect(gate(`<Auth :permi="['a:b:c', 'd:e:f']"><el-button @click="handleAudit">审核</el-button></Auth>`)).toEqual([
      ['审核', 'a:b:c\nd:e:f'],
    ])
    // 变量实参读不出来就只登记按钮、不带权限码。
    expect(gate(`<Auth :permi="codes"><el-button @click="handleAdd">新增</el-button></Auth>`)).toEqual([['新增', '']])
  })

  it('<Auth> 与 v-meta.permission 并存时以手写 permission 为准', () => {
    expect(
      gate(`<Auth permi="runtime:code" v-meta="{ name: '新增按钮', permission: 'declared:code' }" />`),
    ).toEqual([['新增按钮', 'declared:code']])
  })

  it('<template v-if="$hasPermi(...)"> 把权限码下放给里面唯一的按钮', () => {
    expect(
      gate(`<template v-if="$hasPermi(['GET:/g/**'])"><el-button @click="handleExport">导出</el-button></template>`),
    ).toEqual([['导出', 'GET:/g/**']])
  })

  it('包装组件用 v-if 而不是指令时，权限码同样下放', () => {
    expect(
      gate(`
        <el-dropdown v-if="$hasPermi(['system:user:update-password'])">
          <el-button link>更多</el-button>
        </el-dropdown>`),
    ).toEqual([['更多', 'system:user:update-password']])
  })

  it('同一个按钮既有 v-if 权限门又有 v-meta.permission：手写的赢，且不重复', () => {
    expect(
      gate(`<el-button v-if="$hasPermi(['a:b:c'])" v-meta="{ name: '新增', permission: 'x:y:z' }" @click="handleAdd">新增</el-button>`),
    ).toEqual([['新增', 'x:y:z']])
  })
})
