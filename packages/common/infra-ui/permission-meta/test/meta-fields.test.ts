// @vitest-environment node
import { afterEach, describe, expect, it } from 'vitest'
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import {
  BUILTIN_META_FIELDS,
  MetaFieldRegistry,
  metaBoolean,
  metaFields,
  registerMetaField,
  validateMetaFields,
} from '../frontend/catalog/meta-fields.ts'
import { collectMenuCatalog } from '../frontend/menu-catalog.ts'

const roots: string[] = []
afterEach(() => roots.splice(0).forEach((root) => rmSync(root, { recursive: true, force: true })))

/**
 * 造一个最小宿主。目录 URL 全部由页面自己的 `parent` 钉住，所以这组用例不需要 pinyin-pro：
 * 它们要验的是「字段怎么解释」，不是「中文名怎么转拼音」。
 */
function host(files: Record<string, string>) {
  const root = mkdtempSync(path.join(tmpdir(), 'meta-fields-'))
  roots.push(root)
  writeFileSync(path.join(root, 'package.json'), JSON.stringify({ name: 'demo', dependencies: {} }))
  for (const [relative, content] of Object.entries(files)) {
    const file = path.join(root, 'src/views', relative)
    mkdirSync(path.dirname(file), { recursive: true })
    writeFileSync(file, content)
  }
  return collectMenuCatalog(root, [], ['src/views'])
}

const page = (meta: string) => `<template><div ${meta} /></template>`
const meta = (extra: string, name = '巡检路线') => `v-meta="{ name: '${name}', ${extra} }"`

describe('字段注册表：内置表不是白名单', () => {
  it('内置移动布局字段有类型与页面作用域', () => {
    expect(BUILTIN_META_FIELDS.mobileScreen).toMatchObject({ type: 'boolean', scope: ['page'] })
    expect(BUILTIN_META_FIELDS.layout).toMatchObject({
      type: 'string',
      scope: ['page'],
      values: ['admin', 'mobile', 'fullscreen'],
    })
    expect(BUILTIN_META_FIELDS.mobileFooter).toMatchObject({ type: 'boolean', scope: ['page'] })
    expect(BUILTIN_META_FIELDS.name?.type).toBe('string')
    expect(BUILTIN_META_FIELDS.order?.type).toBe('number')
    // 归属：icon / order 以后端菜单配置为准，v-meta 只作首扫默认值。
    expect(BUILTIN_META_FIELDS.icon?.backendOwned).toBe(true)
  })

  it('注册表问得出「有没有登记」，不登记就是没有', () => {
    const registry = new MetaFieldRegistry({ known: { type: 'string', summary: '已知字段' } })
    expect(registry.has('known')).toBe(true)
    expect(registry.has('unknown')).toBe(false)
    expect(registry.names()).toEqual(['known'])
  })

  it('扩展可以登记自己的字段，也可以收紧内置字段的作用域', () => {
    const registry = new MetaFieldRegistry(BUILTIN_META_FIELDS)
    registry.register('scene', { type: 'string', summary: '现场场景编码' })
    expect(registry.get('scene')?.type).toBe('string')
    registry.register('hidden', { type: 'boolean', summary: '只允许页面用', scope: ['page'] })
    expect(registry.get('hidden')?.scope).toEqual(['page'])
  })

  it('字段名必须是标识符：拼成 `my-field` 在登记时就失败，不留到采集期', () => {
    const registry = new MetaFieldRegistry()
    expect(() => registry.register('my-field', { type: 'string', summary: '带连字符' })).toThrow(/标识符/)
    expect(() => registry.register('my field', { type: 'string', summary: '带空格' })).toThrow(/标识符/)
  })
})

describe('校验：登记过的按类型判，未登记的透传', () => {
  const where = 'X.vue:1'
  const node = () => '<div>'

  it('布尔字段写字符串：构建期直接报，不静默按 false 处理', () => {
    expect(() => validateMetaFields({ mobileScreen: 'yes' }, where, 'page', node)).toThrow(/布尔字段/)
    expect(() => validateMetaFields({ mobileFooter: 'yes' }, where, 'page', node)).toThrow(/布尔字段/)
  })

  it('整数字段写小数或文字：报整数字段', () => {
    expect(() => validateMetaFields({ order: '1.5' }, where, 'page', node)).toThrow(/整数字段/)
    expect(() => validateMetaFields({ order: 'first' }, where, 'page', node)).toThrow(/整数字段/)
    // 负数与 0 是合法整数（后端 sort 就是整数列）。
    expect(() => validateMetaFields({ order: '-3' }, where, 'page', node)).not.toThrow()
  })

  it('作用域不匹配：把页面字段写在按钮上报错，并说清楚它只对谁有意义', () => {
    expect(() => validateMetaFields({ mobileScreen: 'true' }, where, 'action', node)).toThrow(/只对 page 有意义/)
    expect(() => validateMetaFields({ mobileFooter: 'false' }, where, 'action', node)).toThrow(/只对 page 有意义/)
  })

  it('未登记字段完全透传：扩展可能自己解释它，采集器不越权判定', () => {
    expect(() => validateMetaFields({ scene: 'any', 'x-y': 'z' }, where, 'page', node)).not.toThrow()
  })

  it('metaBoolean 只认注册表里的布尔字段', () => {
    expect(metaBoolean({ mobileScreen: 'true' }, 'mobileScreen')).toBe(true)
    expect(metaBoolean({ mobileScreen: 'false' }, 'mobileScreen')).toBe(false)
    expect(metaBoolean({}, 'mobileScreen')).toBeUndefined()
    expect(metaBoolean({ mobileFooter: 'false' }, 'mobileFooter')).toBe(false)
    expect(metaBoolean({}, 'mobileFooter')).toBeUndefined()
    // 字符串字段即使值是 'true' 也不能当布尔读：那会让 `path: 'true'` 变成开关。
    expect(metaBoolean({ path: 'true' }, 'path')).toBeUndefined()
    expect(metaBoolean({ mobileScreen: 'true' }, 'unknown')).toBeUndefined()
  })

  it('注册表是进程级单例：registerMetaField 装上的字段当场可见', () => {
    expect(metaFields().has('scene')).toBe(false)
    registerMetaField('scene', { type: 'string', summary: '现场场景编码' })
    expect(metaFields().has('scene')).toBe(true)
    expect(metaBoolean({ scene: 'true' }, 'scene')).toBeUndefined()
  })
})

describe('mobileScreen：源码声明 → 菜单声明', () => {
  it('写了 true 就是 true；不写与写 false 都是 false（目录/按钮恒 false 也一样）', () => {
    const catalog = host({
      'Field/task/index.vue': page(meta("parentName: '现场作业', parent: '/field', mobileScreen: true", '现场任务')),
      'Field/report/index.vue': page(meta("parentName: '现场作业', mobileScreen: false", '现场上报')),
      'Field/plain/index.vue': page(meta("parentName: '现场作业'", '普通页')),
    })
    const pageOf = (name: string) => catalog.menus.find((menu) => menu.name === name)
    expect(pageOf('现场任务')?.mobileScreen).toBe(true)
    expect(pageOf('现场上报')?.mobileScreen).toBe(false)
    expect(pageOf('普通页')?.mobileScreen).toBe(false)
    // 目录没有「移动壳」这件事，恒为 false。
    expect(catalog.menus.find((menu) => menu.type === 1)?.mobileScreen).toBe(false)
  })

  it('按钮不会因为页面上有 mobileScreen 跟着变 true', () => {
    const catalog = host({
      'Field/task/index.vue': `<template><div v-meta="{ parentName: '现场作业', parent: '/field', name: '现场任务', mobileScreen: true }">
        <el-button v-meta:id="'submit'" v-if="$hasPermi(['field:task:submit'])">提交</el-button>
      </div></template>`,
    })
    const button = catalog.menus.find((menu) => menu.type === 3)
    expect(button?.mobileScreen).toBe(false)
    expect(button?.permission).toBe('field:task:submit')
  })

  it('写成字符串会构建失败：这是本字段唯一容易写错的地方', () => {
    expect(() =>
      host({ 'Field/task/index.vue': page(meta("parentName: '现场作业', parent: '/field', mobileScreen: 'yes'")) }),
    ).toThrow(/布尔字段/)
  })
})

describe('mobileFooter：源码声明 → 菜单声明', () => {
  it('false 透传到页面声明；未声明保持默认关闭', () => {
    const catalog = host({
      'Mobile/me/index.vue': page(meta("parentName: '移动端', parent: '/m', mobileScreen: true, mobileFooter: false", '我的')),
      'Mobile/home/index.vue': page(meta("parentName: '移动端', mobileScreen: true", '主页')),
    })
    const pageOf = (name: string) => catalog.menus.find((menu) => menu.name === name)
    expect(pageOf('我的')?.mobileFooter).toBe(false)
    expect(pageOf('主页')?.mobileFooter).toBeUndefined()
  })
})

describe('目录 URL 钉在源码里：只钉一处，冲突就失败', () => {
  it('同目录任意一页写 parent，其余页面跟着走', () => {
    const catalog = host({
      'Repair/repair-task/index.vue': page(meta("parentName: '维修管理', parent: '/Repair'", '维修任务')),
      'Repair/faultList/index.vue': page(meta("parentName: '维修管理'")),
    })
    const dirs = catalog.menus.filter((menu) => menu.type === 1)
    expect(dirs).toHaveLength(1)
    expect(dirs[0]).toMatchObject({ name: '维修管理', path: '/Repair', metaId: 'directory:/Repair' })
    expect(catalog.menus.filter((menu) => menu.type === 2).every((menu) => menu.path !== '')).toBe(true)
  })

  it('两页写不同 parent：点名两个文件，不按「后写的赢」', () => {
    expect(() =>
      host({
        'Repair/a/index.vue': page(meta("parentName: '维修管理', parent: '/Repair'", 'A')),
        'Repair/b/index.vue': page(meta("parentName: '维修管理', parent: '/repair2'", 'B')),
      }),
    ).toThrow(/目录「维修管理」的 URL 冲突/)
  })

  it('parent 必须是绝对 URL：写相对前缀时指路 parentName', () => {
    expect(() => host({ 'Repair/a/index.vue': page(meta("parentName: '维修管理', parent: 'Repair'")) })).toThrow(
      /parent 是目录的绝对 URL/,
    )
  })

  it('parentName 不能写成路径：指路「要在某一页写 parent」', () => {
    expect(() => host({ 'Repair/a/index.vue': page(meta("parentName: '/Repair'")) })).toThrow(
      /parentName 是另一个节点的中文名/,
    )
  })
})

describe('layout：选壳声明 → 菜单声明', () => {
  const pageOf = (catalog: { menus: readonly { name: string; type: number; layout?: string }[] }, name: string) =>
    catalog.menus.find((menu) => menu.name === name)

  it('三个合法字面量原样落到声明上；不写就是 admin', () => {
    const catalog = host({
      'Cockpit/main/index.vue': page(
        meta("parentName: '驾驶舱', parent: '/cockpit', path: '/cockpit/main', layout: 'fullscreen'", '大屏驾驶舱'),
      ),
      'Field/task/index.vue': page(meta("parentName: '现场作业', parent: '/field', layout: 'mobile'", '现场任务')),
      'System/plain/index.vue': page(meta("parentName: '系统', parent: '/system'", '普通页')),
    })
    expect(pageOf(catalog, '大屏驾驶舱')?.layout).toBe('fullscreen')
    expect(pageOf(catalog, '现场任务')?.layout).toBe('mobile')
    expect(pageOf(catalog, '普通页')?.layout).toBe('admin')
  })

  it('`mobileScreen: true` 是 `layout: mobile` 的旧写法：采集时归一到 layout', () => {
    const catalog = host({
      'Field/legacy/index.vue': page(meta("parentName: '现场作业', parent: '/field', mobileScreen: true", '旧写法页')),
    })
    const legacy = pageOf(catalog, '旧写法页')
    expect(legacy?.layout).toBe('mobile')
    // 旧字段照旧输出，读它的页面（页签 / 第三方包）不受影响。
    expect((legacy as { mobileScreen?: boolean }).mobileScreen).toBe(true)
  })

  it('目录恒为 admin：目录没有自己的视口，写了 layout 也不生效', () => {
    const catalog = host({
      'Cockpit/main/index.vue': page(
        meta("parentName: '驾驶舱', parent: '/cockpit', layout: 'fullscreen'", '大屏驾驶舱'),
      ),
    })
    expect(catalog.menus.find((menu) => menu.type === 1)?.layout).toBe('admin')
  })

  it('写错字面量在构建期就失败：`string` 字段不再是「什么都收」', () => {
    expect(() =>
      host({
        'Cockpit/main/index.vue': page(
          meta("parentName: '驾驶舱', parent: '/cockpit', layout: 'fulscreen'", '大屏驾驶舱'),
        ),
      }),
    ).toThrow(/只能写 'admin' \/ 'mobile' \/ 'fullscreen'/)
  })
})

describe('页面形状：正式位置是 defineOptions，v-meta 只是兼容别名', () => {
  const pageOf = (catalog: { menus: readonly { name: string; type: number; layout?: string }[] }, name: string) =>
    catalog.menus.find((menu) => menu.name === name)
  /** 带 `<script setup>` 的页面：`defineOptions` 里放页面形状。 */
  const pageWith = (options: string, metaText: string) =>
    `<script setup lang="ts">\ndefineOptions({ ${options} })\n</script>\n${page(metaText)}`

  it('defineOptions 提供 layout / mobileFooter / keepAlive，三个字段都落到声明上', () => {
    const catalog = host({
      'Mobile/home/index.vue': pageWith(
        "name: 'MobileHome', layout: 'mobile', mobileFooter: true, keepAlive: false",
        meta("parentName: '移动端', parent: '/m', name: '移动首页'"),
      ),
    })
    expect(pageOf(catalog, '移动首页')).toMatchObject({
      layout: 'mobile',
      mobileScreen: true,
      mobileFooter: true,
      keepAlive: false,
    })
  })

  it('只写 v-meta 仍被采集（存量不打断），但形状字段的值与 defineOptions 等价', () => {
    const catalog = host({
      'Mobile/legacy/index.vue': page(
        meta("parentName: '移动端', parent: '/m', mobileScreen: true, mobileFooter: true, keepAlive: false", '旧页'),
      ),
    })
    expect(pageOf(catalog, '旧页')).toMatchObject({
      layout: 'mobile',
      mobileScreen: true,
      mobileFooter: true,
      keepAlive: false,
    })
  })

  it('两边都写且不一致时构建失败：运行期听谁的不能靠运气', () => {
    expect(() =>
      host({
        'Mobile/x/index.vue': pageWith(
          "name: 'X', layout: 'mobile'",
          meta("parentName: '移动端', parent: '/m3', layout: 'admin'", 'X'),
        ),
      }),
    ).toThrow(/defineOptions/)
  })

  it('defineOptions 里写错的字面量同样在构建期失败（枚举校验不放过组件选项）', () => {
    expect(() =>
      host({
        'Mobile/y/index.vue': pageWith("name: 'Y', layout: 'fulscreen'", meta("parentName: '移动端', parent: '/m2'", 'Y')),
      }),
    ).toThrow(/只能写 'admin' \/ 'mobile' \/ 'fullscreen'/)
  })

  it('defineOptions 里写表达式（读不出字面量）按未声明处理，不猜值', () => {
    const catalog = host({
      'Mobile/z/index.vue': pageWith('name: "Z", layout: shellName', meta("parentName: '移动端', parent: '/m'", 'Z')),
    })
    expect(pageOf(catalog, 'Z')?.layout).toBe('admin')
  })
})
