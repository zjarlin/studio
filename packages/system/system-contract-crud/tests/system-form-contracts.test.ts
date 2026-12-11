import { describe, expect, test } from 'bun:test'
import { readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { formOptionOf, type ContractProperty } from '../backend/index.ts'

/**
 * **系统管理域的契约到底有没有表单元数据** —— 直接读迁移文件，不连库。
 *
 * ## 为什么需要这一条（不依赖真库）
 *
 * `/system/post` 这类页面要改成 `MetadataForm`，前提是契约里 `formVisible` 有值。
 * 2026-12-10 之前系统管理域的 11 张契约（`post` / `systemRole` / `systemDept` /
 * `systemMenu` / `systemUser` / `tenant` / `tenantPackage` / `smsChannel` /
 * `smsTemplate` / `notice` / `area`）**`formVisible` 全是 `null`** —— 那些页是 JVM
 * 生成的，表单在 JVM 侧，契约只登记了表结构。于是 `formOptionOf` 对它们返回
 * `column: []`，`MetadataForm` 渲染出一张空表单。
 *
 * 补契约是**逐表**的活，最容易出的错是「补了一张、忘了另一张」或「补完
 * 标签抄错」。所以这里按表列清单：已经补好的表必须在，每张表的字段集合必须
 * 与页面实际渲染的字段一一对上。新增一张就加一行，不需要连库。
 *
 * ## 为什么读迁移文件而不是跑一遍 Flyway
 *
 * 连库用例（`contract-form-controller.test.ts`）只能证明「这一版的库里有这些字段」，
 * 而漏改一张表的契约在那边是**静默通过**的（它根本不会去查那张表）。这里读的是
 * 仓库里的事实源，改动与断言在同一个 diff 里，review 时能直接看到「这次补了谁」。
 */
const backendRoot = resolve(import.meta.dir, '../../../../..')
const POSTGRES_ROOT = join(backendRoot, 'backend-ts/migrations/platform/postgres')
const SQLITE_ROOT = join(backendRoot, 'backend-ts/migrations/platform/sqlite')

/** 一份契约在迁移里的样子：只要表单投影真正读的那几位。 */
interface RawProperty {
  readonly name: string
  readonly label?: string | null
  readonly orderNo?: number | null
  readonly formVisible?: boolean | null
  readonly formControl?: string | null
  readonly required?: boolean | null
  readonly dictionaryCode?: string | null
  readonly createWritable?: boolean | null
  readonly updateWritable?: boolean | null
  readonly maxLength?: number | null
  readonly enumValues?: readonly string[]
}

/**
 * 从一份迁移里取出某个 `MODEL:<code>` 的 `route_config.properties`。
 *
 * 两种方言的 JSON 字面量形状不同：PostgreSQL 用 `$lowcode$ … $lowcode$::JSONB`，
 * SQLite 镜像用 `' … '`（转写器把 dollar-quote 换成了单引号字符串）。这里两种都认，
 * 否则镜像一侧的断言会退化成「只测了 PG」。
 */
function propertiesOf(file: string, modelCode: string): readonly RawProperty[] {
  const text = readFileSync(file, 'utf8')
  const prefix = `('MODEL:${modelCode}', `
  const start = text.indexOf(prefix)
  if (start < 0) {
    throw new Error(`${file} 里没有 ${prefix}`)
  }
  const afterKey = start + prefix.length
  const dollar = text.indexOf('$lowcode$', afterKey)
  // SQLite 镜像的形状是 `('MODEL:x', ':模块', '<json>', NULL)`；JSON 以
  // `' {`（引号 + 空格）开头，而模块名以 `', `（引号 + 逗号）结尾，两者可区分。
  const single = text.indexOf("' {", afterKey)
  let json: string
  if (dollar >= 0 && (single < 0 || dollar < single)) {
    const close = text.indexOf('$lowcode$', dollar + '$lowcode$'.length)
    if (close < 0) throw new Error(`${prefix} 的 JSON 没有闭合的 $lowcode$`)
    json = text.slice(dollar + '$lowcode$'.length, close)
  } else {
    if (single < 0) throw new Error(`${prefix} 的 JSON 既不是 $lowcode$ 也不是单引号字符串`)
    const close = text.indexOf("'", single + 1)
    if (close < 0) throw new Error(`${prefix} 的 JSON 没有闭合的单引号`)
    json = text.slice(single + 1, close)
  }
  const route = JSON.parse(json.trim()) as { properties?: readonly RawProperty[] }
  if (!Array.isArray(route.properties)) {
    throw new Error(`${prefix} 的 route_config 没有 properties 数组`)
  }
  return route.properties
}

const FOUNDATION = join(POSTGRES_ROOT, 'system/foundation/R__lowcode_runtime_contract_lib_biz_system_foundation.sql')
const FOUNDATION_SQLITE = join(SQLITE_ROOT, 'system/foundation/R__lowcode_runtime_contract_lib_biz_system_foundation.sql')

describe('系统管理域契约的表单元数据', () => {
  test('post：5 个表单字段，标签 / 顺序 / 控件与岗位页面一致', () => {
    const spec = {
      modelCode: 'post',
      displayName: '系统岗位',
      properties: propertiesOf(FOUNDATION, 'post').map(toContractProperty),
    }
    const column = formOptionOf(spec).option.column
    expect(column.map((item) => item.prop)).toEqual(['code', 'name', 'sort', 'status', 'remark'])
    expect(column.map((item) => item.label)).toEqual(['岗位编码', '岗位名称', '岗位顺序', '状态', '备注'])
    expect(column.map((item) => item.type)).toEqual(['input', 'input', 'number', 'select', 'textarea'])
    // 字典码由请求期查库补进 dicData；这里验契约侧的事实：status 真的带
    // `common_status`，否则表单会退化成自由输入。
    const status = propertiesOf(FOUNDATION, 'post').find((item) => item.name === 'status')
    expect(status?.dictionaryCode).toBe('common_status')
    // 审计列与主键不上表单。
    const props = column.map((item) => item.prop)
    for (const hidden of ['id', 'createTime', 'updateTime', 'updater', 'creator']) {
      expect(props).not.toContain(hidden)
    }
  })

  test('post：必填只有 code / status（JVM 实测 name 可缺省）', () => {
    const spec = {
      modelCode: 'post',
      displayName: '系统岗位',
      properties: propertiesOf(FOUNDATION, 'post').map(toContractProperty),
    }
    const column = formOptionOf(spec).option.column
    const required = column.filter((item) => item.rules !== undefined).map((item) => item.prop)
    expect(required).toEqual(['code', 'status'])
  })

  test('SQLite 镜像里 post 的表单元数据与 PostgreSQL 逐项相同', () => {
    // SQLite 镜像由 `mirror-contract-migrations.ts` 从 PG 源转写；这里直接比
    // 「投影结果」，比逐字节更能说明用户看到的是同一张表单。
    const fromPostgres = formOptionOf({
      modelCode: 'post',
      displayName: '系统岗位',
      properties: propertiesOf(FOUNDATION, 'post').map(toContractProperty),
    })
    const fromSqlite = formOptionOf({
      modelCode: 'post',
      displayName: '系统岗位',
      properties: propertiesOf(FOUNDATION_SQLITE, 'post').map(toContractProperty),
    })
    expect(fromSqlite).toEqual(fromPostgres)
  })
})

/** 迁移里的原始属性 → 投影函数的入参（缺省值与 `propertiesOf()` 的解析口径一致）。 */
function toContractProperty(raw: RawProperty): ContractProperty {
  return {
    name: raw.name,
    type: 'string',
    format: null,
    required: raw.required === true,
    identifier: false,
    createWritable: raw.createWritable !== false,
    updateWritable: raw.updateWritable !== false,
    dictionaryCode: raw.dictionaryCode ?? null,
    referenceTarget: null,
    referenceProperty: null,
    arrayItemType: null,
    label: raw.label ?? null,
    orderNo: raw.orderNo ?? 0,
    formVisible: raw.formVisible === true,
    formControl: raw.formControl ?? null,
    maxLength: raw.maxLength ?? null,
    enumValues: raw.enumValues ?? [],
  }
}
