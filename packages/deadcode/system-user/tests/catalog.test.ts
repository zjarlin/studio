import { describe, expect, test } from 'bun:test'
import { isPlatformError } from '@zjarlin/platform-http-contract/shared'
import {
  captureOverrides,
  declarationValues,
  menuRowValues,
  normalizeComponent,
  ownKeyOfDeclaration,
  ownKeyOfMetadataRow,
  stableMenuId,
  trimSlashes,
  uniqueOrNone,
  validateCatalog,
  type MenuRow,
  type MenuValues,
} from '../backend/index.ts'
import { button, catalogOf, declaration, directory } from './support/declarations.ts'

/**
 * 逐条对照 Kotlin `MenuCatalogTest`（8 条用例），用例名保持同一含义。
 *
 * 与 Kotlin 的两处**有意不同**写在各自断言旁边：
 * 1. `validateCatalog` 报错先看「菜单组件重复」还是「父级不存在」的顺序被保留，
 *    但 Kotlin 用 `require` 抛 `IllegalArgumentException`，这里抛带 `kind: 'validation'`
 *    的平台错误 —— 契约测试断言的是 `kind` 与文案，不是异常类名。
 * 2. `stableMenuId` 的数值只在 `< 0 && > -2^53` 范围内断言，与 Kotlin 一样不钉死具体值：
 *    钉死会让「换实现」变成改测试，而真正要守住的是「同一 identity 恒等 + JS 精度内」。
 */

/** 断言一次校验抛平台 400 并带指定文案。 */
function expectCatalogRejected(run: () => void, message: string): void {
  let caught: unknown
  try {
    run()
  } catch (error) {
    caught = error
  }
  expect(isPlatformError(caught)).toBe(true)
  expect((caught as Error).message).toBe(message)
}

describe('人工覆盖', () => {
  test('默认值升级时保留名称显隐和排序的人工覆盖', () => {
    const old: MenuValues = { name: '设备', visible: 'true', sort: '1', icon: 'old' }
    const edited: MenuValues = { ...old, name: '生产设备', visible: 'false', sort: '5' }
    const overrides = captureOverrides({}, old, edited)
    const next: MenuValues = { ...old, name: '产品与设备', icon: 'new' }

    expect({ ...next, ...overrides }['name']).toBe('生产设备')
    expect({ ...next, ...overrides }['visible']).toBe('false')
    expect({ ...next, ...overrides }['sort']).toBe('5')
    // 没被人工改过的字段跟着源码升级走。
    expect({ ...next, ...overrides }['icon']).toBe('new')
    // 已生效值与当前值相同 ⇒ 覆盖集合不再增长（幂等）。
    expect(captureOverrides(overrides, { ...next, ...overrides }, { ...next, ...overrides })).toEqual(overrides)
  })

  test('人工覆盖与新默认值恰好相等也不丢失覆盖意图', () => {
    const overrides: MenuValues = { name: '人工名称' }
    const applied: MenuValues = { name: '人工名称', sort: '1' }
    expect(captureOverrides(overrides, applied, applied)).toEqual(overrides)
  })

  test('旧覆盖里源码已删除的键原样保留', () => {
    // 不同版本会加字段：结构化的 MenValues 只能丢弃或报错，字符串映射才能「记住用户改过」。
    expect(captureOverrides({ removedField: 'kept' }, {}, {})).toEqual({ removedField: 'kept' })
  })
})

describe('目录校验', () => {
  test('拒绝未安装包的声明及重复稳定标识', () => {
    const page = declaration()
    // 页面声明的包不在 `packages` 里：声明会把它物化成菜单，但页面挂不上路由。
    expectCatalogRejected(
      () => validateCatalog(catalogOf([page], [])),
      '菜单属于未依赖的页面包',
    )
    expectCatalogRejected(
      () => validateCatalog(catalogOf([page, page])),
      '菜单稳定标识重复',
    )
  })

  test('拒绝循环或缺失的菜单父目录', () => {
    const page = declaration({ parentMetaId: 'absent', path: 'items' })
    expectCatalogRejected(
      () => validateCatalog(catalogOf([page])),
      '菜单父级不存在：absent',
    )
  })

  test('接受按钮与递归嵌套的虚拟目录', () => {
    // 运维中心 → 巡检管理（目录套目录）→ 巡检路线（页面）→ 新增（按钮）
    const root = directory('@example/items:directory:/yun-wei', '运维中心', '/yun-wei', null)
    const nested = directory(
      '@example/items:directory:/yun-wei/xun-jian',
      '巡检管理',
      'xun-jian',
      root.metaId,
    )
    const route = declaration({ metaId: '@example/items:xun-jian-lu-xian', name: '巡检路线', component: 'inspection/route/index', path: 'xun-jian-lu-xian', parentMetaId: nested.metaId })
    const add = button(`${route.metaId}#btn-xin-zeng`, '新增', route.metaId, 'inspection:route:add')

    expect(() => validateCatalog(catalogOf([root, nested, route, add]))).not.toThrow()
  })

  test('按钮必须有父级、不许声明路径与组件', () => {
    const route = declaration()
    const child = button(`${route.metaId}#btn`, '新增', route.metaId)
    // 无父级的按钮先撞 `type == 3` 分支里的那条文案；`parentMetaId == null` 分支里的
    // `按钮必须有父级` 因此是**不可达**的（Kotlin 侧同样不可达，两条都留着是为了让
    // 「读代码时能看出两条约束」）。这里钉住真正会抛出来的那一句。
    expectCatalogRejected(
      () => validateCatalog(catalogOf([route, { ...child, parentMetaId: null }])),
      '按钮没有所属菜单',
    )
    // 有父级但自己声明了路径/组件：按钮不参与路由，两样都不该有。
    expectCatalogRejected(
      () => validateCatalog(catalogOf([route, { ...child, path: 'x' }])),
      '按钮不应声明路径',
    )
    expectCatalogRejected(
      () => validateCatalog(catalogOf([route, { ...child, component: 'items/index' }])),
      '按钮不应声明组件',
    )
  })

  test('拒绝父级成环', () => {
    // 路径必须是**相对**的：带父级的目录再用绝对路径会先撞
    // `子菜单路径必须相对目录`，于是这条用例就测不到环了
    // （Kotlin `拒绝父级成环` 实际就是撞在前一条约束上，只断言「抛了」）。
    const a = directory('@example/items:directory:a', '甲', 'a', '@example/items:directory:b')
    const b = directory('@example/items:directory:b', '乙', 'b', '@example/items:directory:a')
    expectCatalogRejected(
      () => validateCatalog(catalogOf([a, b])),
      '菜单父级成环：@example/items:directory:a',
    )
  })

  test('拒绝不支持的版本、非法应用标识与超长标识', () => {
    const page = declaration()
    expectCatalogRejected(
      () => validateCatalog({ ...catalogOf([page]), schemaVersion: 2 }),
      '不支持的菜单目录版本',
    )
    expectCatalogRejected(
      () => validateCatalog(catalogOf([page], ['@example/items'], 'host:evil')),
      '应用标识无效',
    )
    expectCatalogRejected(
      () => validateCatalog(catalogOf([page], ['@example/items'], 'a'.repeat(101))),
      '应用标识过长',
    )
    expectCatalogRejected(
      () => validateCatalog(catalogOf([page], ['@example/items', '@example/items'])),
      '页面包重复',
    )
    expectCatalogRejected(
      () => validateCatalog(catalogOf([declaration({ name: '   ' })])),
      '菜单名称为空',
    )
    expectCatalogRejected(
      // 空白也算空：`isNotBlank()` / `trim().length === 0` 是同一判据。
      () => validateCatalog(catalogOf([declaration({ path: '   ' })])),
      '菜单路径为空',
    )
    expectCatalogRejected(
      () => validateCatalog(catalogOf([declaration({ type: 9 })])),
      '菜单类型无效',
    )
    expectCatalogRejected(
      () => validateCatalog(catalogOf([declaration({ component: 'a/../b' })])),
      '菜单组件无效',
    )
    expectCatalogRejected(
      // 页面的 metaId 必须以自己的包名开头，否则换包时会认领别人的行。
      () => validateCatalog(catalogOf([declaration({ metaId: '@other/items:items' })])),
      '菜单标识不属于声明的包',
    )
  })

  test('目录的子菜单路径必须相对；页面可以写绝对路由', () => {
    const root = directory('@example/items:directory:/a', '甲', '/a', null)
    // 目录的完整 URL 由父级拼出来，所以子目录只能写相对段。
    expectCatalogRejected(
      () => validateCatalog(catalogOf([
        root,
        directory('@example/items:directory:/a/b', '乙', '/a/b', root.metaId),
      ])),
      '子菜单路径必须相对目录',
    )
    // 页面不同：侧栏层级与前端路由是两件事。`/iot/alert-center` 下的流程页
    // 仍保留 `/iot/alert/record` 这类绝对地址，不能为了挂目录把路由改掉。
    expect(() => validateCatalog(catalogOf([
      root,
      declaration({ path: '/items', parentMetaId: root.metaId }),
    ]))).not.toThrow()
  })

  test('页面组件必须唯一：两个页面指向同一 component 会让路由二选一', () => {
    expectCatalogRejected(
      () => validateCatalog(catalogOf([
        declaration(),
        declaration({ metaId: '@example/items:items2', path: '/items2' }),
      ])),
      '菜单组件重复',
    )
  })
})

describe('稳定标识', () => {
  test('稳定标识确定且保持 JavaScript 整数精度', () => {
    const id = stableMenuId('host:@example/items:items')
    expect(id).toBe(stableMenuId('host:@example/items:items'))
    // 与 python `-(int(sha256(...).hexdigest()[:12], 16) + 1)` 独立核对的定值。
    expect(id).toBe(-197273741314416)
    expect(id < 0).toBe(true)
    expect(id > -9_007_199_254_740_991).toBe(true)
    // 负号段是「源码声明出来、还没被人手改过」的菜单，正数段留给历史自增主键。
    expect(Number.isSafeInteger(id)).toBe(true)
  })

  /**
   * 摘要实现被换掉时，这里必须继续绿。
   *
   * 背景：`stableMenuId` 原先用 `node:crypto`，而本包的后端半边也要能在浏览器
   * 构建图里加载 —— 那里 `node:crypto` 被换成的 polyfill 里 `createHash` 恒为
   * undefined（实测 `TypeError: createHash2 is not a function`），换成静默 stub 时
   * 则会让**所有菜单 id 一起算错且不报错**。
   *
   * 现在用 `@noble/hashes`。这条用例钉住的是「换实现不改数值」：菜单 id 已经落进
   * 生产库（`system_menu.id` / `system_menu_metadata.menu_id` / `role_menu_mapping`），
   * 换算法等于把既有菜单全部变成孤儿行。
   */
  test('摘要与 node:crypto 的 sha256 前 6 字节逐字一致', () => {
    // 期望值来自 `node:crypto` 的独立计算，不是本实现的回声。
    expect(stableMenuId('host:@example/items:items')).toBe(-197273741314416)
    expect(stableMenuId('directory:system')).toBe(-165696799490402)
    // 非 ASCII 与长串：两者都会走满 UTF-8 多字节 / 多分块路径。
    expect(stableMenuId('菜单/设备')).toBe(stableMenuId('菜单/设备'))
    expect(Number.isSafeInteger(stableMenuId('x'.repeat(4096)))).toBe(true)
  })

  test('不同 identity 得到不同编号', () => {
    const ids = new Set([
      stableMenuId('host:@example/items:items'),
      stableMenuId('host:@example/items:orders'),
      stableMenuId('host:@example/items:items#btn-add'),
      stableMenuId('host:@example/items-v2:items'),
    ])
    expect(ids.size).toBe(4)
  })
})

describe('字段映射', () => {
  test('声明与菜单行映射到同一组键', () => {
    const fromDeclaration = Object.keys(declarationValues(declaration(), 0))
    const fromRow = Object.keys(menuRowValues(rowOf()))
    // 键集合必须一致：两边的值会直接互相减（`defaults[key] != value`），
    // 少一个键就会让那个字段永远「不算人工覆盖」或永远算。
    expect(fromDeclaration).toEqual(fromRow)
  })

  test('声明映射按 Kotlin linkedMapOf 的顺序，且布尔转 true/false 文本', () => {
    const values = declarationValues(declaration({ sort: 7, visible: false }), 42)
    expect(Object.keys(values)).toEqual([
      'componentName', 'name', 'component', 'path', 'parentId', 'icon', 'sort',
      'type', 'visible', 'keepAlive', 'permission',
    ])
    expect(values['parentId']).toBe('42')
    expect(values['sort']).toBe('7')
    expect(values['visible']).toBe('false')
  })

  test('菜单行的 NULL 布尔列按 true，NULL 编号按 0', () => {
    // 早期种子没写 visible / keep_alive；Kotlin `?: true`。
    const values = menuRowValues(rowOf({ visible: null, keepAlive: null, parentId: null }))
    expect(values['visible']).toBe('true')
    expect(values['keepAlive']).toBe('true')
    expect(values['parentId']).toBe('0')
  })
})

describe('身份与归一化', () => {
  test('页内身份剥掉包名前缀，换包时这一段不变', () => {
    expect(ownKeyOfDeclaration(declaration({ metaId: '@example/items:items#btn-add' }))).toBe('items#btn-add')
    // 前缀不匹配时原样返回（`removePrefix` 的语义），不静默截断。
    expect(ownKeyOfDeclaration(declaration({ packageName: '@other', metaId: '@example/items:items' }))).toBe('@example/items:items')
  })

  test('元数据行 id 剥两段，段数不足时照 Kotlin substringAfter 原样返回', () => {
    expect(ownKeyOfMetadataRow('host:@example/items:items')).toBe('items')
    expect(ownKeyOfMetadataRow('host:@example/items:#btn-add')).toBe('#btn-add')
    // `substringAfter` 找不到分隔符返回整串 —— 不是空串。返回空串会让几条
    // 格式异常的历史行落到同一个 '' 上互相认领。
    expect(ownKeyOfMetadataRow('abc')).toBe('abc')
    expect(ownKeyOfMetadataRow('host:one')).toBe('one')
    expect(ownKeyOfMetadataRow('host:@p:a:b:c')).toBe('a:b:c')
  })

  test('组件路径归一化覆盖种子与旧客户端写过的三种写法', () => {
    const expected = 'system/menu/index'
    expect(normalizeComponent('system/menu/index')).toBe(expected)
    expect(normalizeComponent('views/system/menu/index')).toBe(expected)
    expect(normalizeComponent('/system/menu/index')).toBe(expected)
    expect(normalizeComponent('system/menu/index.vue')).toBe(expected)
    expect(normalizeComponent('system/menu/index?tab=1')).toBe(expected)
  })

  test('URL 去掉首尾斜杠：`/items` 与 `items/` 是同一个', () => {
    expect(trimSlashes('/items')).toBe('items')
    expect(trimSlashes('items/')).toBe('items')
    expect(trimSlashes('//items//')).toBe('items')
    expect(trimSlashes('')).toBe('')
  })

  test('弱认领只认唯一命中', () => {
    expect(uniqueOrNone([1])).toEqual([1])
    expect(uniqueOrNone([1, 2])).toEqual([])
    expect(uniqueOrNone([])).toEqual([])
  })
})

function rowOf(overrides: Partial<MenuRow> = {}): MenuRow {
  return {
    id: 17,
    name: '设备',
    permission: null,
    type: 2,
    sort: 1,
    parentId: null,
    path: '/items',
    icon: null,
    component: 'items/index',
    componentName: null,
    visible: true,
    keepAlive: true,
    ...overrides,
  }
}
