import { dto, model, prop, ScalarProvider, ScalarType, type AnyModel, type View } from '@ts-grm/core'
import type { spi } from '@ts-grm/core'
import { applyPatches } from 'ts-grm-patches'
import { z } from 'zod'
import { snakeCase, type NamingOverrides } from './naming.ts'
import { textOf } from './text.ts'

// `default()` / 其他 prop 增强来自 ts-grm-patches，必须在**任何** prop 定义之前调一次（幂等）。
applyPatches()

/**
 * 从「纯数据描述符」生成 ts-grm 模型。
 *
 * ## 为什么需要这一层
 *
 * 本仓已有 **129 张表**（系统域 17 + 租户 2 + SCADA 4 + 低代码动态表…）的列声明。
 * 形状是 `@zjarlin/entity-model` 的 `EntityDescriptor`：`{ name, tableName, traits,
 * columns }`，列是 `{ type, name?, nullable?, primary?, default? }`；trait 展开后的
 * 形态是 `EntityDefinition`（列上直接带算好的 `name`）。
 *
 * 换 ORM 时若按「每张表手写一个 `model(...)` + 一个 class」迁，那 129 份声明要
 * 逐字重抄一遍 —— 抄错一列不会报错，只会在某个端点上静默少一个字段。所以这一层
 * 把**已有声明**当成唯一真相：描述符进、ts-grm 模型出。
 *
 * ## 为什么描述符形状在这里重新声明，而不是 import `entity-model`
 *
 * 三条理由，任一条都够：
 *
 * 1. **依赖方向**。`entity-model/backend/grm.ts` 的 `GrmModelDescriptor` 逐字对齐
 *    本文件的 `DescriptorColumn`（两个包各自声明自己的形状，靠结构匹配）。反过来让
 *    `tgm-ext` import `entity-model` 就是一条真实的环，而环的坏处不是 lint 报错，
 *    是「先求值哪一边」变成要靠打包器猜的事。
 * 2. **本包要能进浏览器产物、也要能在 `entity-model` 整个换掉之后继续存在**。
 *    `tgm-ext` 是纯端口层，它不该知道系统域有哪 17 张表。
 * 3. **形状是可核对的最小面**。四条字段（`type` / `name` / `nullable` / `primary`）
 *    加 `default`，多一个键就会被本文件的 `modelOfDescriptor()` 忽略 —— 那是
 *    「声明里有、模型里没有」的静默丢列，所以宁可让结构窄到写不下别的。
 *
 * 这是「按形状收，不按包收」：`entity-model` 与 `tgm-ext` 各自声明自己的描述符形状，
 * 靠结构匹配而不是互相 import（互相 import 就是一条真实的环）。
 *
 * ## 复合主键：明确拒绝，不猜
 *
 * ts-grm 的 `model(name, idKey, ctor)` 只收**一个**主键属性名。复合主键要表达成
 * `prop.embedded({...})`（实测可行：`c.$flat('pk', …)` 的投影能正常读回
 * `pkUserId` / `pkRoleId`），但那样一来 `dto.input` 侧就要改写成按子属性映射，
 * 而 `@zjarlin/tgm-ext` 的 `planOf()` 目前对嵌入属性是显式抛错的。
 *
 * 两种做法都「能跑」，但都会让**写侧定位条件只剩半个主键** —— 而那是静默写错行，
 * 不是报错。所以复合主键在这里**抛错并点名是哪张表**：本仓有 5 张关联表
 * （`role_menu_mapping` / `system_user_role` / `system_user_dept` /
 * `system_user_post` / `system_user_preference`）属于这一类，它们继续走显式的
 * 参数化写入口，等 `save` 侧把嵌入主键支持补齐再切过来。
 */

/**
 * 一列的声明（纯数据）。
 *
 * 字段语义与 `entity-model` 的 `ColumnSpec` 逐字一致，取值域也一样：
 * `nullable` 省略 = `NOT NULL`（与 SQL DDL 和 TypeORM 两边都对得上）。
 */
export interface DescriptorColumn {
  readonly type: DescriptorColumnType
  /** 列名。**必须给**：本仓的列名不总是蛇形推导的结果（`SystemConfig.key → config_key`）。 */
  readonly name: string
  readonly nullable?: boolean
  readonly primary?: boolean
  /** 库侧默认值。只有字面量 —— ts-grm 的 prop 没有「让库算」的位置。 */
  readonly default?: string | number | boolean
  /**
   * 读侧把这个列**当文本取**（投影成 `cast(<列> as text)`），而不是让驱动先解析成 `Date`。
   *
   * ## 为什么需要它
   *
   * 声明成 `varchar` 的「低代码时间列」在库里其实是 `timestamp` / `date` / `time`
   * （登记表 `runtime_resource.definition` 只说 `storage.type: "datetime"`，不区分三者）。
   * `pg` 遇到 `timestamp` 会解析成 JS `Date`，而 `Date` **只有毫秒精度** ——
   * 实测（`okm252`，PG 15.19，`iot_work_order.create_time`）：
   *
   * | 语句 | 读到 |
   * | --- | --- |
   * | `select create_time …` | `2026-11-30T03:44:29.683Z`（`.683802` 的第 4~6 位没了） |
   * | `select create_time::text …` | `2026-11-30 11:44:29.683802`（原文完好） |
   *
   * 而 JVM 那条运行期 CRUD 的出口是 `java.sql.Timestamp.toString()`，它给的是
   * **库里的真值**（`.683802`）。少三位不是「格式差异」，是**信息丢失**：任何后置
   * 补零都补不回来（`Date` 里那三位已经是 0）。所以这一位让「这一列按文本读」
   * 显式挂在描述符上，投影层照办。
   *
   * ## 为什么不是新增一个 `timestamp` 列类型
   *
   * 列类型是**模型**层的词表（`entity-model` 的 `ColumnType` 逐字对齐），加一个词
   * 就要同时改 `basePropOf()` 的穷尽 switch、`ts-grm-migrate` 的 `scalarKindOf()` 与
   * `modelFamily()` —— 三处都会因为「这个类型到底对应哪种 ts-grm 标量」而只能抛错。
   * 而这件事根本不是类型问题：列的类型没变（`varchar` 的绑定与写侧一字不改），
   * 变的只是**读的时候取哪一列**（表达式而不是裸列）。
   *
   * 只对**描述符端口**（`pages` / `selects` / `inserts` / `updates` 的 `returning`）
   * 生效：那四条端口都按描述符拼投影。静态实体建的模型（`modelOfDescriptor`）
   * 走 ts-grm 自己的查询，不看这一位 —— 那里的时间列本来就声明成 `varchar`，
   * 库里也是 `varchar`（见 `entity-model/traits.ts` 的 `CREATE_TIME`）。
   */
  readonly readAs?: 'text'
}

const BUILT_MODELS = new Map<string, AnyModel>()

/**
 * 只给 **DML**（`createInsert` / `createUpdate` / `createDelete`）用的复合主键模型。
 *
 * 与 {@link BUILT_MODELS} 分开存：普通 `modelOfDescriptor()` 仍必须拒绝复合主键，
 * 因为 `writes().update(model, id, …)` 只按一个 `idKey` 定位会静默改到别的行。
 * DML 的列集合与条件都由调用方显式给出，`idKey` 不参与写条件，所以可以选第一列
 * 作为 ts-grm 的占位 `idKey`。该缓存不会进入 `BUILT_MODELS`，因此不会破坏
 * `modelOfDescriptor()` 的拒绝语义。
 */
const DML_MODELS = new Map<string, AnyModel>()

/** 按 `(descriptor, conflictOn)` 缓存的 upsert 专用模型（带显式唯一约束）。 */
const UPSERT_MODELS = new Map<string, AnyModel>()

/** 普通模型（`BUILT_MODELS`）对应的描述符签名，用来避免同名不同表的串用。 */
const BUILT_MODEL_SIGNATURES = new Map<string, string>()

/** 描述符签名 → 已分配的 ts-grm 模型名；以及反向占用表。 */
const MODEL_NAMES = new Map<string, string>()
const USED_MODEL_NAMES = new Map<string, string>()

function descriptorSignatureOf(descriptor: ModelDescriptor): string {
  const columns = Object.entries(descriptor.columns)
    .map(([property, column]) => (
      `${property}:${column.name}:${column.type}:${column.nullable === true ? 'n' : '!'}:${column.primary === true ? 'p' : '-'}`
    ))
    .sort()
    .join('|')
  return `${descriptor.name}\u0000${descriptor.tableName}\u0000${columns}`
}

function uniqueModelNameOf(baseName: string, signature: string): string {
  const existing = MODEL_NAMES.get(signature)
  if (existing !== undefined) return existing
  const cleaned = baseName.replace(/[^A-Za-z0-9]/g, '') || 'GrmDmlModel'
  const base = /^[A-Z]/.test(cleaned) ? cleaned : `${cleaned[0]?.toUpperCase() ?? 'G'}${cleaned.slice(1)}`
  let candidate = base
  let suffix = 1
  while (USED_MODEL_NAMES.has(candidate) && USED_MODEL_NAMES.get(candidate) !== signature) {
    suffix += 1
    candidate = `${base}${suffix}`
  }
  MODEL_NAMES.set(signature, candidate)
  USED_MODEL_NAMES.set(candidate, signature)
  return candidate
}

/**
 * 已建模型 → 它是由哪份描述符建出来的。
 *
 * 功能包按**模型名**声明视图时需要描述符里的列类型（`bigint` 要走 `cast(… as text)`，
 * 见 {@link viewOfDescriptor}）。把这份对照留在这里，功能包就不必 import
 * `@zjarlin/entity-model` 的实体声明 —— 那正是本包刻意隔开的依赖方向：
 * 「表声明」属于装配层，「怎么读这张表」属于功能包。
 */
const BUILT_DESCRIPTORS = new Map<string, ModelDescriptor>()

/**
 * 运行期登记的描述符，按**所有者**分组（`useModelDescriptors()` 写、卸载时摘）。
 *
 * 与 {@link BUILT_DESCRIPTORS} 分开而不是合并成一份带 owner 的 Map：静态实体的
 * 登记没有卸载语义（`splitModelsOfDescriptors()` 的「跳过」分支要它一直在），
 * 合在一起之后「静态那份被谁摘掉了」会变成要先分辨 owner 才能查的问题。
 *
 * 查找顺序见 {@link descriptorOfModelNamed}：**先运行期、后静态** —— 同一个模型名
 * 两边都有时，后登记的那份（运行期）应当生效。
 */
const OWNED_DESCRIPTORS = new Map<string, ReadonlyMap<string, ModelDescriptor>>()

/** 本仓用到的列类型（与 `entity-model/traits.ts` 的 `ColumnType` 逐字一致）。 */
export type DescriptorColumnType =
  | 'bigint'
  | 'varchar'
  | 'integer'
  | 'boolean'
  | 'simple-json'
  | 'double precision'
  /**
   * 高精度十进制（低代码登记里的 `storage.type: "decimal"`）。
   *
   * **本仓的静态实体里没有这种列**（`entity-model/traits.ts` 的 `ColumnType` 只有前
   * 六个词），它只出现在运行期登记的动态表上 —— 而动态表**不建模型**
   * （见文件头「复合主键」与 `registerDescriptors`），所以
   * {@link basePropOf} 对它显式抛错：`prop.num(precision, scale)` 要两个精度位，
   * 描述符里没有位置存它们，随手填一个数字就是「元数据里写着 38,9、库里其实是
   * 任意精度」的静默谎报。
   */
  | 'numeric'

/** 一张表的声明（纯数据）。 */
export interface ModelDescriptor {
  /** 模型名（`spi.Entity.of(...).name` 与错误文案里的那个名字）。 */
  readonly name: string
  /** 表名。 */
  readonly tableName: string
  /** 属性名 → 列声明。属性名是驼峰（`createTime`），与协议里的键一致。 */
  readonly columns: Readonly<Record<string, DescriptorColumn>>
}

/**
 * 描述符 → ts-grm 模型。
 *
 * 属性集合是运行期给的，所以 `ctor` 在构造期按属性表逐键赋值 ——
 * ts-grm 的 `Entity._createDeclaredProps()` 就是 `new this._ctor()` 之后
 * `for (const propName in instance)`，所以「实例上有哪些键」**就是**属性表本身。
 * 实测（`/tmp/grmprobe/dynmodel.ts`）：这样建出的模型 `declaredPropMap` 恰好是
 * 声明的那 10 个属性，且 `findMany` / `findRange` 在真 PG 上正常出 SQL（表名与
 * 列名都按策略翻译正确）。
 *
 * `idKey` 取**唯一**那个 `primary: true` 的列；零个或多个都抛错（见文件头的
 * 「复合主键」一节）。
 */
export function modelOfDescriptor(descriptor: ModelDescriptor): AnyModel {
  /**
   * **同名复用**，且这一步在函数最前面 —— 先于任何校验。
   *
   * ## 为什么缓存必须在这里，而不是只在调用方的 `buildOrReuse()` 里
   *
   * 缓存原来只包在 `splitModelsOfDescriptors()` 内部（`BUILT_MODELS` + `buildOrReuse`），
   * 于是**直接调用本函数**的路径全都不受保护。本仓就有这样的路径：用例与
   * `entity-model-bridge.test.ts` 都直接 `modelOfDescriptor(...)`。它一旦跑过，
   * ts-grm 的进程级 `ALL_MODEL_MAP` 里就已经有这个名字，而缓存里没有 ——
   * 之后装配层再走 `splitModelsOfDescriptors()`，`buildOrReuse` 查不到缓存、
   * 去建同名模型，拿到
   *
   * ```
   * 装配失败：以下实体建不出 ts-grm 模型，但不在预期的复合主键清单里
   *   （SystemUser, Post, SystemConfig）。原始原因：Duplicate models with same name: "SystemUser" | …
   * ```
   *
   * 这条实测过（`bun test tests/database`：先跑 `entity-model-bridge.test.ts`、
   * 再跑 `grm-registration.test.ts`，后者 3 条全红；单独跑后者 4 条全绿）。
   * 症状随**文件执行顺序**变化，是最难查的一类。
   *
   * 把缓存移到入口处之后，「谁先建」都不影响结果：第二个调用者拿到同一个实例。
   * 代价是本函数对「同一名字、不同列集合」不再报错 —— 但那本来就只会发生在
   * 代码热替换时，而那时 ts-grm 自己的全局登记已经不一致了。
   *
   * ## 描述符登记**先于**建模型
   *
   * 顺序不能反过来。复合主键那 5 张表会在 {@link buildModelOfDescriptor} 里抛错，
   * 而它们的删除 / 级联清表仍然需要描述符（`db.deletes()` 从描述符取表名与列名，
   * 见 `delete.ts` 文件头）。登记放在建模型之前之后都能让「模型建成时描述符也在」，
   * 但放在**之后**会让「建模型失败」连带丢掉描述符 —— 症状是装配层
   * `splitModelsOfDescriptors()` 明明把这张表登记进了清单，
   * `db.deletes('SystemUserPost')` 却报「没有对应的描述符」。
   */
  const cached = BUILT_MODELS.get(descriptor.name)
  if (cached !== undefined) return cached
  /** 描述符**先**登记，再建模型 —— 见下面的注释。 */
  BUILT_DESCRIPTORS.set(descriptor.name, descriptor)
  const signature = descriptorSignatureOf(descriptor)
  if (Object.keys(descriptor.columns).length === 0) {
    throw new Error(`tgm-ext: 模型 ${descriptor.name} 没有任何列，无法构造 ts-grm 模型`)
  }
  const primaryKeys = primaryKeysOf(descriptor)
  if (primaryKeys.length === 0) {
    throw new Error(
      `tgm-ext: 模型 ${descriptor.name}（表 ${descriptor.tableName}）没有主键列，`
      + 'ts-grm 的 model() 需要一个 idKey',
    )
  }
  if (primaryKeys.length > 1) {
    throw new Error(
      `tgm-ext: 模型 ${descriptor.name}（表 ${descriptor.tableName}）是复合主键`
      + `（${primaryKeys.join(' + ')}），而 ts-grm 的 model() 只收一个 idKey。`
      + '复合主键表请继续走显式参数化写入口，不要用本函数 —— '
      + '只取其中一列当主键会让写侧的条件少一半，静默改到别的行',
    )
  }
  const built = buildModelOfDescriptor(descriptor, primaryKeys[0] as string)
  BUILT_MODELS.set(descriptor.name, built)
  BUILT_MODEL_SIGNATURES.set(descriptor.name, signature)
  MODEL_NAMES.set(signature, descriptor.name)
  USED_MODEL_NAMES.set(descriptor.name, signature)
  return built
}

/**
 * 给显式 DML 用的模型：单主键表与 {@link modelOfDescriptor} 共用同一个模型实例，
 * 复合主键表用第一主键作占位 `idKey`。
 *
 * 只应当把返回值传给 `createInsert` / `createUpdate` / `createDelete`；不要把
 * 它交给按主键定位的 `writes().update(model, id, …)`。
 */
export function dmlModelOfDescriptor(descriptor: ModelDescriptor): AnyModel {
  if (Object.keys(descriptor.columns).length === 0) {
    throw new Error(`tgm-ext: 模型 ${descriptor.name} 没有任何列，无法构造 ts-grm 模型`)
  }
  const signature = descriptorSignatureOf(descriptor)
  const cached = DML_MODELS.get(signature)
  if (cached !== undefined) return cached
  const regular = BUILT_MODELS.get(descriptor.name)
  if (regular !== undefined && BUILT_MODEL_SIGNATURES.get(descriptor.name) === signature) {
    DML_MODELS.set(signature, regular)
    return regular
  }
  const primaryKeys = primaryKeysOf(descriptor)
  const hasNumeric = Object.values(descriptor.columns).some((column) => column.type === 'numeric')
  if (primaryKeys.length === 1 && !BUILT_MODELS.has(descriptor.name) && !hasNumeric) {
    const model = modelOfDescriptor(descriptor)
    DML_MODELS.set(signature, model)
    return model
  }
  const firstColumn = Object.keys(descriptor.columns)[0] as string
  const idKey = primaryKeys[0] ?? firstColumn
  const modelName = uniqueModelNameOf(`${descriptor.name}Dml`, signature)
  const built = buildModelOfDescriptor(descriptor, idKey, { name: modelName, allowNumeric: true })
  DML_MODELS.set(signature, built)
  return built
}

/**
 * 给 `upsert.ts` 用的模型：把调用方给的 `conflictOn` 显式声明为唯一约束。
 *
 * 0.0.15 的 `onConflict(...keys)` 会校验 keys 是否等于模型的主键或某个
 * `uniqueConstraints`。描述符端口允许调用方按「本次语义」指定冲突列，而实体
 * 描述符未必携带数据库的所有唯一索引，所以这里按 `(模型签名 + 冲突列集合)` 建一个
 * 专用模型。模型名只含字母数字，并随冲突列集合稳定分配。
 */
export function upsertModelOfDescriptor(
  descriptor: ModelDescriptor,
  conflictOn: readonly string[],
): AnyModel {
  const conflict = [...new Set(conflictOn)].sort()
  if (conflict.length === 0) {
    throw new Error(`tgm-ext: 模型 ${descriptor.name} 的 upsert 没有给出任何冲突列`)
  }
  for (const property of conflict) {
    if (descriptor.columns[property] === undefined) {
      throw new Error(`tgm-ext: 模型 ${descriptor.name} 没有属性 "${property}"，无法构造 upsert 冲突列`)
    }
  }
  const signature = `${descriptorSignatureOf(descriptor)}\u0000upsert\u0000${conflict.join(',')}`
  const cached = UPSERT_MODELS.get(signature)
  if (cached !== undefined) return cached
  const primaryKeys = primaryKeysOf(descriptor)
  const idKey = primaryKeys[0] ?? conflict[0] as string
  const conflictSuffix = conflict
    .map((property) => `${property[0]?.toUpperCase() ?? ''}${property.slice(1)}`)
    .join('')
  const modelName = uniqueModelNameOf(`${descriptor.name}Upsert${conflictSuffix}`, signature)
  const built = buildModelOfDescriptor(descriptor, idKey, {
    name: modelName,
    unique: [conflict],
    allowNumeric: true,
  })
  UPSERT_MODELS.set(signature, built)
  return built
}

function primaryKeysOf(descriptor: ModelDescriptor): string[] {
  return Object.entries(descriptor.columns)
    .filter(([, column]) => column.primary === true)
    .map(([property]) => property)
}

/** 真正建模型的实现；主键判据与缓存登记在各入口。 */
function buildModelOfDescriptor(
  descriptor: ModelDescriptor,
  idKey: string,
  options: {
    readonly name?: string
    readonly unique?: readonly (readonly string[])[]
    readonly allowNumeric?: boolean
  } = {},
): AnyModel {
  const entries = Object.entries(descriptor.columns)
  if (entries.length === 0) {
    throw new Error(`tgm-ext: 模型 ${descriptor.name} 没有任何列，无法构造 ts-grm 模型`)
  }

  /**
   * **列类型在这里就校验**，不留给 `propOf()`。
   *
   * `propOf()` 的调用点在 `ModelClass` 的构造器里（属性表是「实例上有哪些键」，
   * 见文件头），所以那里抛错要等到**第一次实例化**才发生 —— 而实例化发生在
   * 某个类的 `new` 里，堆栈离「哪张表声明错了」很远。本仓已经吃过这个形状的亏
   * （静默少一列 / 少一张表），所以把「建不出来」的判断提到建模这一步。
   *
   * 现在只有 `numeric` 一条：`prop.num(precision, scale)` 要两个精度位，描述符里
   * 没有位置存它们。低代码动态表**不建模型**（见 `useModelDescriptors`），所以这条
   * 在正常路径上走不到；走到了就说明有人给运行期表建了模型。
   */
  for (const [property, column] of entries) {
    if (column.type === 'numeric' && options.allowNumeric !== true) {
      throw new Error(
        `tgm-ext: 模型 ${descriptor.name} 的属性 ${property} 是 numeric，`
        + '而 ts-grm 的 prop.num(precision, scale) 需要精度与标度 —— 描述符里没有这两个位。'
        + '运行期登记的动态表请只 registerDescriptors()/useDescriptors()，不要 modelOfDescriptor()。',
      )
    }
  }

  /**
   * 属性表在构造期展开成实例字段。
   *
   * 用 `Object.defineProperty` 给类改名，是为了让 ts-grm 的错误文案与
   * `spi.Entity.of(...).name` 报出**模型名**而不是 `class`：`Entity` 的构造器会用
   * 传进去的 `name` 参数，但 `class {}` 的 `.name` 会是空串 —— 排查时
   * 「哪个模型没解析」全靠这个名字。
   */
  const ModelClass = class {
    constructor() {
      for (const [property, column] of entries) {
        Object.defineProperty(this, property, {
          value: propOf(column, options.allowNumeric === true),
          enumerable: true,
          writable: true,
          configurable: true,
        })
      }
    }
  }
  Object.defineProperty(ModelClass, 'name', { value: `${descriptor.name}Model` })

  return model(
    (options.name ?? descriptor.name) as never,
    idKey as never,
    ModelClass as never,
    // 表名显式给：默认策略是 `snakeCase(模型名)`，而 `SystemUser → system_users`
    // （复数）与 `system_tenant_package` 这类名字推不出来。
    (ctx) => {
      ctx.table(descriptor.tableName)
      for (const keys of options.unique ?? []) {
        (ctx.unique as unknown as (...paths: string[]) => void)(...keys)
      }
    },
  )
}

/**
 * 一列的 prop。
 *
 * `bigint` 一律 `.asString()`：不加时 JS 侧类型是 `number`，19 位雪花编号越过 2^53
 * 后读出来末几位被舍入（实测 `prop.i64()` 读 `2080523674778288146` 得到
 * `2080523674778288000`，`.asString()` 得到精确字符串）。本仓所有对外编号都是
 * 字符串，所以这条不是「按需开」而是默认。
 *
 * `varchar` 走 `prop.str(255)`：长度**不进 DDL**（本仓 DDL 归迁移引擎），
 * 只影响元数据。写 `255` 而不是真实长度，是因为 `EntityDescriptor` 里没有长度位
 * 可读（`ColumnSpec` 不存它），而 255 对 SQL 侧无影响。
 *
 * `boolean` 见 {@link booleanPropOf}：**可空布尔列不能用 `prop.bool().nullable()`**。
 */
function propOf(column: DescriptorColumn, allowNumeric = false): unknown {
  const base = basePropOf(column, allowNumeric)
  return column.nullable === true ? base.nullable() : base
}

interface NullableCapable {
  nullable(): unknown
}

function basePropOf(column: DescriptorColumn, allowNumeric = false): NullableCapable {
  switch (column.type) {
    case 'bigint':
      return prop.i64().asString() as unknown as NullableCapable
    case 'integer':
      return prop.i32() as unknown as NullableCapable
    case 'varchar':
    case 'simple-json':
      // `simple-json` 在本仓也是**文本列**（`data_scope_dept_ids` / `websites` /
      // `menu_ids` 都由写侧自己 `JSON.stringify`，见 `entity-model/entities.ts`
      // 的 `SystemRole` 注释）。声明成 str 而不是 `prop.json(...)`：后者要求一个
      // StandardSchema 校验器并在读侧解成对象，而协议要的是「原文交给 service 自己解析」。
      return prop.str(255) as unknown as NullableCapable
    case 'boolean':
      return booleanPropOf(column) as unknown as NullableCapable
    case 'double precision':
      return prop.f64() as unknown as NullableCapable
    case 'numeric':
      if (allowNumeric) return prop.str(255) as unknown as NullableCapable
      // **理论不可达**：`buildModelOfDescriptor()` 在建模型之前就把 numeric 拒了
      // （那里有完整理由）。这一支留着是为了让本 switch 对
      // `DescriptorColumnType` 保持穷尽 —— 删掉它，加新类型时编译期就不再提醒。
      throw new Error(
        'tgm-ext: `numeric` 列不能建 ts-grm 模型（prop.num 需要精度与标度，描述符里没有这两个位）。'
        + '运行期登记的动态表请只 registerDescriptors()/useDescriptors()，不要 modelOfDescriptor()。',
      )
    default: {
      // 穷尽检查：将来 `ColumnType` 加了新成员，这里编译期就会红，
      // 而不是运行时静默落到某个 default 分支上。
      const unreachable: never = column.type
      throw new Error(`tgm-ext: 未支持的列类型 ${String(unreachable)}`)
    }
  }
}

/**
 * 布尔列的 prop。
 *
 * ## 可空布尔列**必须**走 `ScalarProvider`，不能用 `prop.bool().nullable()`
 *
 * 实测（`okm252`，两种方言各一次，`.probe/bool-pg.ts` / `.probe/scalar-null.ts`）：
 * `prop.bool()` 声明了 `explicitDataType: BOOL`，而 `@ts-grm/sql` 的
 * `DataRowReader.get()` 对 `BOOL` 一律调它的 `toBoolean()`：
 *
 * ```
 * function toBoolean(value) {
 *   if (value == null) … 没有这一支 → 落到最后一行
 *   return value != "0" && value !== "false"     // null != "0" → true
 * }
 * ```
 *
 * 于是 `null` 读成 **`true`**。实测三行 `(1,null) (2,false) (3,true)`：
 *
 * | 方言 | 裸列 | `prop.bool()` 读回 | 本文件的 `ScalarProvider` 读回 |
 * | --- | --- | --- | --- |
 * | PostgreSQL 15.19 | `null` | `true` | `null` |
 * | sql.js 1.17 | `null` | `true` | `null` |
 *
 * 这不是理论缺陷：`system_menu.visible` / `keep_alive` 是**可空**
 * 布尔列，而 `system-user` 的菜单读侧按「`null` 时整个键不出现」输出协议
 * （`menu-read.test.ts` 有一条用例专门钉这条：三个键必须缺席）。修之前那条用例红。
 *
 * ## 为什么用 `ScalarProvider` 而不是 `.nullable()` 之后的补丁
 *
 * `prop.bool().nullable()` 只改可空位，`explicitDataType` 仍是 `BOOL`，所以
 * `toBoolean` 照样跑。`ScalarProvider` 没有 `explicitDataType`（`prop.scalar()`
 * 的分支不设它），于是 `DataRowReader.get()` 走「原值直出」那条 —— 需要的正是
 * 「`null` 就是 `null`」。`toValue` 只处理非空值的归一（PG 给 `true`/`false`、
 * sql.js 给 `1`/`0`），`toSql` 把布尔按方言交给驱动（两个驱动自己会转）。
 *
 * 非空布尔列仍用 `prop.bool()`：那里 `toBoolean` 的语义是对的，而且声明
 * `explicitDataType: BOOL` 会在写侧把 `1` / `'1'` 也归一。
 */
function booleanPropOf(column: DescriptorColumn): unknown {
  if (column.nullable !== true) {
    return prop.bool()
  }
  return prop.scalar(ScalarProvider.of({
    valueType: z.boolean(),
    sqlType: ScalarType.BOOL,
    toValue: (value: unknown): boolean => value === true || value === 1 || value === '1' || value === 't',
    toSql: (value: boolean): boolean => value,
  })).nullable()
}

/**
 * 按模型名取它建出来时用的**描述符**。
 *
 * 只在模型建过之后有值（`modelOfDescriptor` 登记）。找不到返回 `undefined`：
 * 这是给「装配层调过来的内部路径」用的，调用方（`Db.viewOf`）已经有
 * {@link modelOfDescriptor} 的同类错误文案，不需要这里再抛一次。
 */
export function descriptorOfModelNamed(name: string): ModelDescriptor | undefined {
  for (const list of OWNED_DESCRIPTORS.values()) {
    const owned = list.get(name)
    if (owned !== undefined) return owned
  }
  return BUILT_DESCRIPTORS.get(name)
}

/** 一批描述符 → 模型清单。任一失败即整体失败（不做「跳过坏的继续」）。 */
export function modelsOfDescriptors(descriptors: readonly ModelDescriptor[]): readonly AnyModel[] {
  return descriptors.map((descriptor) => modelOfDescriptor(descriptor))
}

/** 一次「能建就建、不能建就点名」的结果。 */
export interface SplitModelsResult {
  /** 建成模型的表。 */
  readonly models: readonly AnyModel[]
  /**
   * 建不出来的表 → 原因（`modelOfDescriptor` 的原文，含模型名与表名）。
   *
   * **不是**「被静默丢弃」：调用方必须显式处理这份清单 —— 要么断言它等于
   * 预期的已知集合，要么把它写进启动日志。装配层用的是前者（见
   * `backend-ts/src/app/assembly.ts` 的 `registerGrmModels`）。
   */
  readonly skipped: readonly { readonly model: string; readonly reason: string }[]
}

/**
 * 一批描述符 → 模型清单，**允许一部分建不出来**。
 *
 * ## 为什么需要这个入口
 *
 * 本仓 17 张系统域表里有 5 张是复合主键（`role_menu_mapping` / `system_user_role` /
 * `system_user_dept` / `system_user_post` / `system_user_preference`），而 ts-grm 的
 * `model(name, idKey, ctor)` 只收一个主键属性名。实测这 5 张全部命中
 * {@link modelOfDescriptor} 的拒绝分支：
 *
 * ```
 * ok count: 12  SystemDept,SystemUser,SystemMenu,SystemRole,Area,Post,DictData,
 *               DictType,SystemConfig,MenuMetadata,LowcodeRuntimeContract,RuntimeResource
 * skipped count: 5
 *  - tgm-ext: 模型 RoleMenuMapping（表 role_menu_mapping）是复合主键（roleId + menuId）…
 * ```
 *
 * 装配层要注册的是**全部**系统实体（`SYSTEM_ENTITIES` 一份清单），所以需要一个
 * 「能建的建、建不了的带着原因交回」的入口。**不能**让调用方自己对每个描述符
 * try/catch：那样「跳过了哪些」消失在调用点里，而这正是本仓反复踩的坑
 * （静默少一列 / 少一张表）。
 *
 * 复合主键那 5 张表继续走显式参数化写入口（`db.writes()` 的 `raw` / `deleteWhere`
 * 与 `transaction` 里的 `session.query`），等上游支持嵌入主键再切过来。
 */
export function splitModelsOfDescriptors(
  descriptors: readonly ModelDescriptor[],
): SplitModelsResult {
  const models: AnyModel[] = []
  const skipped: { model: string; reason: string }[] = []
  for (const descriptor of descriptors) {
    try {
      models.push(modelOfDescriptor(descriptor))
    } catch (error) {
      // 建不出模型的表**仍然登记描述符**：它的删除 / 级联清表还要用
      // （`db.deletes()` 从描述符取表名与列名）。少了这一句，装配层明明把这张表
      // 放进了清单，`db.deletes('SystemUserPost')` 却报「没有对应的描述符」——
      // 而那张表正是最需要它的那类（复合主键，建不出模型）。
      registerDescriptors([descriptor])
      skipped.push({
        model: descriptor.name,
        reason: error instanceof Error ? error.message : String(error),
      })
    }
  }
  return { models, skipped }
}

/**
 * 只登记**描述符**，不建模型。
 *
 * 给两类调用方：
 *
 * 1. {@link splitModelsOfDescriptors} 的「跳过」分支（复合主键表）；
 * 2. 用例夹具：只想测 `db.deletes()` / `db.queries()` 的表结构时，不必为了拿一个
 *    描述符而先建一个永远不会被读的模型。
 *
 * 与 {@link modelOfDescriptor} 的先后无关：那边先登记再建模型，这里只登记。
 */
export function registerDescriptors(descriptors: readonly ModelDescriptor[]): void {
  for (const descriptor of descriptors) {
    BUILT_DESCRIPTORS.set(descriptor.name, descriptor)
  }
}

/**
 * 按**所有者**登记描述符：同名再登记是替换，卸载整组摘除。
 *
 * ## 为什么 `registerDescriptors()` 不够用
 *
 * `BUILT_DESCRIPTORS` 是模块级 `Map`，只进不出 —— 它服务的是**静态**实体
 * （`SYSTEM_ENTITIES` 那些，进程活多久它就活多久）。而低代码的动态表名与列名来自
 * `runtime_resource.definition`，**运行期才有**，且同一编码被编辑器改了列之后要能
 * **覆盖**，编码被删掉之后要能**摘除**。三条都需要「谁登记的」这个概念：
 *
 * - 不给 owner：改列只能覆盖，但资源删了之后那份表名会永远留在登记表里
 *   （下一次同编码、不同表名的登记会被「已存在」判重，症状是查询打到一张旧表）；
 * - 给 owner：`useDescriptors('runtime-crud', [...])` 每次把该 owner 的整组换掉，
 *   返回的 disposer 整组摘除。与 `Db.registerModels(owner, models)` 是**同一套语义**，
 *   差值只有「建不建模型」这一步 —— 动态表不建（理由见下）。
 *
 * ## 动态表为什么不建模型
 *
 * `@ts-grm/core` 的 `ALL_MODEL_MAP` 是**模块级** Map，`model(name, …)` 重名时抛
 * `Duplicate models with same name: "RuntimeTable:orders"`（实测 `dist/index.mjs:1151`）。
 * 低代码编辑器改一次列就会撞上这条；而且 `model()` 只收一个静态 `idKey`，
 * 复合主键表根本进不去（见文件头）。所以动态表只登记描述符，读走
 * `db.pages()` / `db.selects()`，写走 `db.inserts()` / `db.updates()` /
 * `db.deletes()` —— 这五条端口都只读描述符。
 *
 * 返回值是**幂等**的卸载函数：重复调用不抛错、不动别人的项（与
 * `Db.registerModels()` 的 disposer 同一口径）。
 */
export function useModelDescriptors(
  owner: string,
  descriptors: readonly ModelDescriptor[],
): () => void {
  const installed = new Map(descriptors.map((item) => [item.name, item] as const))
  OWNED_DESCRIPTORS.set(owner, installed)
  return () => {
    /**
     * 只摘**本次**登记的那一份。
     *
     * 同一个 owner 会换好几轮（低代码编辑器每改一次列就重新登记一次），而
     * 早先那轮的 disposer 可能这时才被调到（插件卸载顺序与登记顺序无关）。
     * 按身份比而不是按 owner 名删：否则旧 disposer 会把新登记整组摘掉 ——
     * 症状是「改完列再保存，下一次请求报没有对应的描述符」。
     * 重复调用同一个 disposer 也是幂等的（第二次时 `current` 已经不是 `installed`）。
     */
    if (OWNED_DESCRIPTORS.get(owner) === installed) OWNED_DESCRIPTORS.delete(owner)
  }
}

/** 当前按 owner 登记着的描述符数（诊断用；`Db.inspect()` 会带上它）。 */
export function ownedDescriptorCount(): number {
  return [...OWNED_DESCRIPTORS.values()].reduce((sum, list) => sum + list.size, 0)
}

/**
 * 由描述符推导出的**命名覆盖**，交给 `DbConnectOptions.naming`。
 *
 * ## 为什么必须有它（本轮实测的缺陷）
 *
 * `modelOfDescriptor()` 只能把**表名**交给 `model(...)` 的 `ctx.table(...)`：
 * `prop` 没有列名入口（见 `naming.ts` 里 `NamingOverrides` 的说明），所以列名一律
 * 由**连接的命名策略**翻译。于是一张描述符里写了 `key → config_key` 的表，
 * 建出的模型仍会把属性 `key` 翻成列 `key` —— 真库上报：
 *
 * ```
 * error: column tb_1_.key does not exist
 *   code: "42703", file: "parse_relation.c", routine: "errorMissingColumn"
 * ```
 *
 * 这不是「哪个用例写错了」，而是**桥上少了一根线**：描述符里那一条列名例外，
 * 没有任何路径流到查询生成器。补法只有一条 —— 把描述符里的例外**收集**成命名覆盖，
 * 在装配层与 `driver` / `options` 一起交给 `Db`，让建模型与建客户端用同一份例外。
 *
 * ## 只收「默认规则算不出来」的那部分
 *
 * 表名默认 `snakeCase(模型名)`、列名默认 `snakeCase(属性名)`（见 `naming.ts`
 * 的 `lowerSnakeCaseNaming`）。推一遍、与描述符里的名字比，只把**不一致**的写进
 * 覆盖表。这样覆盖表本身就是一份「本仓有哪些名字例外」的清单，而不是把 129 张表
 * 的列全部登记一遍 —— 后者会让「标出来的东西都是例外」这条信息消失。
 *
 * 实测（`okm252`，17 张 `SYSTEM_ENTITIES`）：表名例外 7 张、列名例外 1 处
 * （`SystemConfig.key → config_key`）。与 `naming.ts` 文件头写的「全域只有一处」
 * 对得上。
 */
export function namingOverridesOfDescriptors(
  descriptors: readonly ModelDescriptor[],
): NamingOverrides {
  const tables: Record<string, string> = {}
  const columns: Record<string, Record<string, string>> = {}

  for (const descriptor of descriptors) {
    // 表名：默认规则与声明不符才登记。`SystemUser → system_users`（复数）、
    // `SystemConfig → infra_config`（完全另一个词）都属于这一类。
    if (descriptor.tableName !== snakeCase(descriptor.name)) {
      tables[descriptor.name] = descriptor.tableName
    }
    for (const [property, column] of Object.entries(descriptor.columns)) {
      if (column.name === snakeCase(property)) continue
      const bucket = columns[descriptor.name] ?? {}
      bucket[property] = column.name
      columns[descriptor.name] = bucket
    }
  }

  return {
    ...(Object.keys(tables).length === 0 ? {} : { tables }),
    ...(Object.keys(columns).length === 0 ? {} : { columns }),
  }
}

/**
 * 描述符上的**视图**（投影声明）。
 *
 * ## 为什么不能直接 `dto.view(modelOfDescriptor(...), ...)`
 *
 * `dto.view` 的第二个参数带一个**按模型推导**的上下文类型：`c.id` / `c.code` 之所以
 * 可用，是因为 `TModel` 是 `model(...)` 那句字面量推出来的具名模型。而
 * `modelOfDescriptor()` 的返回类型是 `AnyModel` —— 属性集合在**运行期**才知道，
 * 类型层面没有键可推。实测（`okun252`，`@ts-grm/core@0.0.13`）：
 *
 * ```
 * dto.view(modelOfDescriptor(d), (c) => [c.code])
 *   TS2322: Type '… | undefined' is not assignable to type '__DtoMappingContract<AnyModel>'
 * ```
 *
 * 报错点是**每一个**映射项，看起来像「映射写错了」，实际是「模型类型太宽」。
 * 129 张表全走这条路，所以这里必须有一个收得住的入口，而不是让每个调用点写 `as never`。
 *
 * ## 编号列自动走 `textOf`
 *
 * 描述符里声明成 `bigint` 的列一律投影成 `cast(… as text)`：本仓的 `bigint` 都是
 * 雪花编号（19 位，越过 2^53），裸投影在两种方言上都会舍入（见 `text.ts` 文件头）。
 * 这条规则从**描述符的类型**推出来，与「哪一列是编号」不需要第二处声明 —— 声明成
 * `bigint` 就是编号，这是本仓既有的口径（`entity-model/traits.ts` 的 `SNOWFLAKE_ID`）。
 *
 * 其余列按属性名直投影。需要别的写法（`case when` 之类）时，调用方用
 * `dto.view` 自己声明 —— 那是具名模型才能做的事，不在这一层的职责里。
 */
export function viewOfDescriptor(
  descriptor: ModelDescriptor,
  model: AnyModel,
  properties: readonly string[],
): View<AnyModel, Record<string, unknown>> {
  const unknownProperties = properties.filter((property) => descriptor.columns[property] === undefined)
  if (unknownProperties.length > 0) {
    throw new Error(
      `tgm-ext: 模型 ${descriptor.name} 没有属性 ${unknownProperties.join(', ')}，无法声明视图`,
    )
  }
  // 逐类型决定的投影；`bigint` 走 `textOf`（`cast(… as text)`），其余直投影。
  const textProperties = new Set(
    properties.filter((property) => {
      const column = descriptor.columns[property]
      // 与 `query.ts` 的 `projectionOf()` 逐字同口径（两处必须一起改，
      // 否则同一个属性在 `findMany` 与 `createQuery` 两条读路径上一个精确一个舍入）。
      return column?.type === 'bigint' || column?.readAs === 'text'
    }),
  )

  /**
   * `dto.view` 的类型在这里被**故意**放宽成结构化形状。
   *
   * 不是绕过类型检查：`View<AnyModel, Record<string, unknown>>` 就是本函数承诺的东西
   * —— 一张运行期才知道列集合的表，投影结果的键也只能是运行期才知道的。上一条注释里
   * 那个 TS2322 说明「不放宽就根本拿不到 View」；放宽之后对外仍然是 `View`，
   * 调用方只能把它交给 `db.reads(...)`，拿不到 `any`。
   */
  type LooseView = (
    model: AnyModel,
    fn: (context: Record<string, unknown>) => readonly unknown[],
  ) => View<AnyModel, Record<string, unknown>>
  const build = dto.view as unknown as LooseView

  return build(model, (context) => properties.map((property) => {
    if (!textProperties.has(property)) return context[property]
    const formula = context.$formula as { sql: (projection: unknown) => unknown }
    return formula.sql(textOf(property))
  }))
}

/**
 * 描述符与命名策略的**对拍**：返回所有「策略翻译结果 ≠ 描述符声明」的项。
 *
 * 用途是当断言，不是当运行时校验：空数组 = 建模型用的描述符与建客户端用的覆盖
 * 是同一份。非空就是上一条注释里那个 `42703`，而这里会在**发 SQL 之前**说出来，
 * 并点名哪张表、哪个属性、期望什么列名。
 */
export function namingMismatchesOfDescriptors(
  descriptors: readonly ModelDescriptor[],
  naming: spi.DatabaseNamingStrategy,
): readonly string[] {
  const mismatches: string[] = []
  for (const descriptor of descriptors) {
    // `tableName()` 收的是 `Entity`，而这里只有描述符 —— 用一张最小替身即可：
    // 默认策略只读 `entity.name`（见 `naming.ts` 的 `lowerSnakeCaseNaming`）。
    const entityLike = { name: descriptor.name } as unknown as spi.Entity
    const table = naming.tableName(entityLike)
    if (table !== descriptor.tableName) {
      mismatches.push(`${descriptor.name} 的表名：策略给 ${table}，声明是 ${descriptor.tableName}`)
    }
    for (const [property, column] of Object.entries(descriptor.columns)) {
      const propLike = { name: property, declaringEntity: entityLike } as unknown as spi.EntityProp
      const name = naming.columnName(propLike)
      if (name !== column.name) {
        mismatches.push(`${descriptor.name}.${property} 的列名：策略给 ${name}，声明是 ${column.name}`)
      }
    }
  }
  return mismatches
}
