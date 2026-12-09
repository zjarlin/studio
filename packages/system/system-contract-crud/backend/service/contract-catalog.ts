/**
 * 契约**目录**：把「库里的 `lowcode_runtime_contract` 契约 + 真表结构」一次性投影成
 * 运行期要用的 {@link ContractCrudSpec} 表，并顺手把每张表的**描述符**登记进 `grm-db`。
 *
 * ## 为什么要有「一次全量、同步可得」的目录
 *
 * `ApiController.routeApp` 是**同步**求值的东西（`routeAppsOf()` 在装配期一次取齐），
 * 而读契约是异步的。所以「注册端点」这件事必须发生在一个**先于** Controller 构造的
 * 异步阶段：本文件的 {@link loadContractCrudCatalog} 在宿主的一个编译期插件里跑完，
 * 把结果绑成 `CONTRACT_SNAPSHOT`；Controller 构造期只是从容器里读那份快照。
 *
 * 另一种做法是让 Controller 自己 `await` 契约 —— 那要求 `routeApp` 变成 Promise，
 * 等于把「路由表在装配期就是确定的」这条前提推翻（适配器的 404/405 判定、OpenAPI
 * 文档、匿名矩阵都建立在它上面）。
 *
 * ## 描述符名为什么带 `Contract` 前缀
 *
 * 本包给每张表登记一份描述符（`db.useDescriptors()`），读走 `db.pages()`、写走
 * `db.inserts()` —— 三条端口都只读描述符、不建模型（理由见 `grm-db/backend/model.ts`）。
 *
 * 名字**不能**直接用契约的 `className`：`IotProtocol` / `IotThingModel` /
 * `IotDriverBinding` / `IotThingBinding` 四张表已经有**静态**实体声明
 * （`iot-device` / `iot-assembly` 的 `backend/entities.ts`），而那两份声明覆盖
 * 各自的**全部**列。`descriptorOfModelNamed()` 的查找顺序是「先运行期、后静态」，
 * 于是同名登记会让静态那份被这 17 张表的**契约子集**盖掉 —— 症状是别的包按列名
 * 取类型时突然取不到（`viewOfDescriptor()` 抛「没有属性」）。
 *
 * 带前缀之后两套并存、互不影响，而「哪份描述符属于谁」在错误文案里也一眼可辨。
 */

import type { Db, ModelDescriptor, DescriptorColumn } from '@zjarlin/grm-db/backend'
import {
  grmContractSource,
  loadContractOperations,
  type ContractOperationSpec,
} from '@zjarlin/system-api/backend'
import { tableColumnsOf, type TableColumn } from './contract-schema.ts'
import {
  CONTRACT_CRUD_MODELS,
  partialSpecOf,
  propertiesOf,
  specOf,
  type ContractCrudSpec,
} from '../model/contract-spec.ts'
import type { ContractFormSpec } from '../model/contract-form.ts'
import { associationDescriptors } from '../model/declaration.ts'
import { bindModelNameOf } from './contract-model-name.ts'

/**
 * 本包在 `grm-db` 里登记描述符的 owner（`db.useDescriptors()` 的整组替换单位）。
 *
 * 单次加载会生成带唯一后缀的 owner（见 {@link ContractCrudCatalogResult.descriptorOwner}）：
 * 同一个进程里两个宿主同时加载契约时，它们各自拥有独立的描述符组，不会把对方整组替换掉。
 * owner 之外，主表描述符名也绑定到本次规格（见 `contract-model-name.ts`），因为
 * `descriptorOfModelNamed()` 是跨 owner 的名称查找。两层缺一都会让同名宿主的读写串表。
 * 这个固定值只保留给诊断与兼容旧调用方，不再用于实际登记。
 */
export const CONTRACT_CRUD_DESCRIPTOR_OWNER = 'system-contract-crud'

/**
 * 契约表的**表名**（`LowcodeRuntimeContract` 实体 → 命名策略蛇形）。
 *
 * 只用于装配期的**存在性探测**：这一列没有任何业务语义，它回答的是「库建出来了没有」。
 * 其余所有契约读都走 `system-api` 的 `grmContractSource()`（按模型名读，不认表名），
 * 所以这里写死一个表名不会变成第二处「表名真相」——它是唯一一处，而且只在这一条探测里出现。
 *
 * 派生不出来的原因：模型名 → 表名要过 `grm-db` 的命名策略（`SystemConfig` 那类有例外），
 * 而本包不持有那个策略实例；`db.modelNamed(name)` 也拿不到表名（`AnyModel` 没暴露）。
 */
const CONTRACT_TABLE = 'lowcode_runtime_contract'
/** 契约表的模型名与两列属性名；与 `system-api` 的契约来源使用同一口径。 */
const CONTRACT_MODEL = 'LowcodeRuntimeContract'
const CONTRACT_KEY_PROPERTY = 'contractKey'
const CONTRACT_ROUTE_PROPERTY = 'routeConfig'

/** CRUD 目录（模型码 → 规格）。 */
export type ContractCrudCatalog = ReadonlyMap<string, ContractCrudSpec>

/** 表单目录（模型码 → 只需表单字段的契约半边）。 */
export type ContractFormCatalog = ReadonlyMap<string, ContractFormSpec>

/** 一次加载的结果：目录 + 登记过的描述符 + 自定义操作（供 `useDescriptors` 与用例断言）。 */
export interface ContractCrudCatalogResult {
  readonly catalog: ContractCrudCatalog
  /** 全部 `MODEL:*` 契约的表单半边；与 CRUD 目录分开，避免扩大端点注册范围。 */
  readonly formCatalog: ContractFormCatalog
  readonly descriptors: readonly ModelDescriptor[]
  /** 本次加载在 `grm-db` 里登记描述符时使用的唯一 owner。 */
  readonly descriptorOwner: string
  /** 按需摘除本次登记：快照来源持有它，在宿主卸载时调用；释放后调用幂等。 */
  releaseDescriptors(): void
  /** 被跳过的模型（契约缺、或表在库里不存在），键是模型码。 */
  readonly skipped: readonly { readonly modelCode: string; readonly reason: string }[]
  /**
   * 契约里声明的自定义操作（`transport === 'HTTP'`）。
   *
   * 在这一层读而不是让 `ContractOperationController` 自己读：Controller 的
   * `routeApps` 是**同步**求值的，而读契约是异步的 —— 必须由先于它的编译期插件
   * 把结果算好绑进快照（理由与 `catalog` 逐字相同，见 `contract-snapshot.ts`）。
   *
   * 与 `catalog` 的失败口径一致：读不到就回空表，不抛。空表 → 一条操作端点都不注册，
   * 与「JVM 上没有这些端点」同形。
   */
  readonly operations: readonly ContractOperationSpec[]
}

/**
 * 读全部契约 → 内省真表 → 产出规格表 + 描述符。
 *
 * ## 失败口径：缺表跳过、缺契约跳过
 *
 * 两种都**不抛**，而是进 {@link ContractCrudCatalogResult.skipped}：
 *
 * | 情形 | 症状 | 谁该负责 |
 * | --- | --- | --- |
 * | 契约**表**不存在 | 整库空着（`createSqliteConnection()`、单机包首启） | 正常状态：18 条全进 `skipped`，端点全 404 |
 * | 契约行缺失 | 迁移没跑 / 模型没发布 | 部署事故，日志里能看到 |
 * | 表不存在 | 迁移没跑（该模块的 DDL 缺） | 同上 |
 *
 * 第一行是**装配期**唯一一条「库是空的」入口：不认它的话，宿主用空库起
 * `createApp()` 会在启动期抛 `no such table: lowcode_runtime_contract`，
 * 而那正是 `backend-ts/tests/contracts/app.test.ts` 与
 * `tests/database/grm-assembly.test.ts` 的姿态（不跑迁移，只验接线）。
 *
 * 抛错会让**一条**契约的缺失把其余十六个模型的端点一起弄没 —— 而那 16 条在 JVM 上
 * 是好的。跳过的代价是「这个模块的端点是 404」，与 JVM 上没有该端点时的表现一致，
 * 而 `skipped` 与日志给出根因。
 *
 * 与 `LowcodeContractResolver.requireModel()` 的「缺契约抛 500」不冲突：那条是
 * **写请求期**的判据（一次写请求拿不到契约就不能校验），这里是**装配期**的清单。
 */
export async function loadContractCrudCatalog(
  db: Pick<Db, 'queries' | 'useDescriptors' | 'connection' | 'dialect'>,
  options: { readonly descriptorOwner?: string } = {},
): Promise<ContractCrudCatalogResult> {
  const source = grmContractSource(db)
  const connection = db.connection()
  const catalog = new Map<string, ContractCrudSpec>()
  const descriptors: ModelDescriptor[] = []
  const skipped: { modelCode: string; reason: string }[] = []
  const descriptorOwner = options.descriptorOwner ?? uniqueDescriptorOwner()

  // 契约表**自己**不存在时，`grmContractSource()` 的第一条读就抛
  // `no such table: lowcode_runtime_contract`（sqlite）/ `relation … does not exist`
  // （postgres，42P01）。而那是本文件失败口径里**最该**跳过的一种：宿主用一份空库
  // 起 `createApp()`（用例里的 `createSqliteConnection()`、单机包首次启动、迁移还没跑）
  // 时「没有契约」是正常状态，不是装配事故。
  //
  // 判据只能是探测：`information_schema` / `pragma` 对不存在的表都只是「查不到行」，
  // 而按错误文案判要同时匹配两种方言的两种拼法（还有一个会随驱动版本变的 SQLSTATE），
  // 那比多一条内省语句脆得多。
  //
  // **不能**改成逐模型 try/catch：那会把真的装配事故（列名拼错、权限不足）吞成
  // 18 条 skipped，症状是「所有端点 404 而日志里只有『契约缺失』」。
  if ((await tableColumnsOf(connection, CONTRACT_TABLE)).length === 0) {
    const reason = `契约表 ${CONTRACT_TABLE} 不存在（迁移没跑或库是空的）`
    return {
      catalog,
      formCatalog: new Map(),
      descriptors,
      descriptorOwner,
      releaseDescriptors: () => {},
      skipped: CONTRACT_CRUD_MODELS.map((modelCode) => ({ modelCode, reason })),
      operations: [],
    }
  }

  // 一次全量读同时服务两个目录：读全部 `MODEL:*` 行既让手写资源能查表单，
  // 又让 CRUD 清单只按自己的白名单消费，不会因为「可见」而得到端点。
  const formCatalog = await loadFormCatalog(db)

  // 空表 / 部分表都可返回可调用的清理器，调用方不必区分「没有登记」与「已释放」。
  let releaseDescriptors = (): void => {}
  for (const modelCode of CONTRACT_CRUD_MODELS) {
    const route = await routeConfigOf(source, modelCode)
    if (route === null) {
      skipped.push({ modelCode, reason: '契约缺失（lowcode_runtime_contract 没有这一行）' })
      continue
    }
    const shape = partialSpecOf(route)
    const columns = await tableColumnsOf(connection, shape.table)
    if (columns.length === 0) {
      skipped.push({ modelCode, reason: `表 ${shape.table} 不存在（information_schema 查不到列）` })
      continue
    }
    const spec = specOf(shape, columns)
    catalog.set(modelCode, spec)
    descriptors.push(descriptorOf(spec, columns))
  }

  // 关联目标表的描述符**必须**一起登记：读侧 `associationViewsOf()` 走的是
  // `db.selects('ContractViewIotDevice', …)`，而 `selects()` 只认已登记的描述符。
  // 少了这一步，任何带 `fetchPaths` 的读都会抛
  // `grm-db: 模型 "ContractViewIotDevice" 没有对应的描述符`（`iotFaultAlarm` /
  // `iotDeviceCommandLog` / `iotThingBinding` / `mailLog` / `mailTemplate` /
  // `iotAlertConfig` 六条基址全部 500）。
  //
  // 与主表同一组登记：同一个 owner 再登记是**整组替换**，所以两者必须在这一次
  // `useDescriptors()` 里一起给 —— 分两次给会让后一次把前一次整组换掉。
  const all = [...descriptors, ...associationDescriptors()]
  if (all.length > 0) {
    releaseDescriptors = db.useDescriptors(descriptorOwner, all)
  }
  // 自定义操作在**同一趟**里读：它同样只依赖契约表，而分成两次读会让「契约表刚建好、
  // 目录读完了、操作还没读」的窗口期里出现「18 个基址有端点、自定义操作全 404」。
  const operations = await loadContractOperations(db)
  return { catalog, formCatalog, descriptors: all, descriptorOwner, releaseDescriptors, skipped, operations }
}

let descriptorOwnerSequence = 0

/** 每次加载唯一的 owner：同一进程内的多个宿主必须各有一组描述符。 */
function uniqueDescriptorOwner(): string {
  descriptorOwnerSequence += 1
  return `${CONTRACT_CRUD_DESCRIPTOR_OWNER}:${descriptorOwnerSequence}`
}

/**
 * 全部 `MODEL:*` 契约 → 表单目录。
 *
 * 只投影表单真正需要的 `modelCode` / `displayName` / `properties`，不做表结构
 * 内省，也不生成描述符。这样即使手写资源的表根本不是本包接管的形状，表单端点
 * 仍然只依赖契约本身；反过来，表单目录也不会让任何 CRUD 路由出现。
 *
 * 读法是 `routeConfigOf` 做不到的一条全表读：逐个模型查会随模块增长变成 N 条
 * 往返。`queries()` 在 SQLite 上也交回文本，因此两种方言都先解析再取键。
 */
async function loadFormCatalog(
  db: Pick<Db, 'queries'>,
): Promise<ContractFormCatalog> {
  const rows = await db.queries<{ contractKey: unknown; routeConfig: unknown }>(
    CONTRACT_MODEL,
    [CONTRACT_KEY_PROPERTY, CONTRACT_ROUTE_PROPERTY],
  ).list()
  const formCatalog = new Map<string, ContractFormSpec>()
  for (const row of rows) {
    const contractKey = textValueOf(row.contractKey)
    if (contractKey === null || !contractKey.startsWith('MODEL:')) continue
    const route = routeOf(row.routeConfig, contractKey)
    if (route === null) continue
    const modelCode = textValueOf(route.modelCode) ?? contractKey.slice('MODEL:'.length)
    formCatalog.set(modelCode, {
      modelCode,
      displayName: textValueOf(route.displayName) ?? modelCode,
      properties: propertiesOf(route.properties),
    })
  }
  return formCatalog
}

/** 读一行的 `route_config`；畸形行在装配期响亮失败，避免表单静默缺字段。 */
function routeOf(raw: unknown, contractKey: string): Readonly<Record<string, unknown>> | null {
  if (raw === null || raw === undefined) return null
  const value = typeof raw === 'string' ? parseJson(raw, contractKey) : raw
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    throw new Error(`system-contract-crud: 契约 ${contractKey} 的 route_config 不是对象`)
  }
  return value as Readonly<Record<string, unknown>>
}

function textValueOf(value: unknown): string | null {
  if (typeof value !== 'string') return null
  const text = value.trim()
  return text === '' ? null : text
}

/** 规格 → `grm-db` 的描述符（只含**契约里声明过**的那些列）。 */
export function descriptorOf(
  spec: ContractCrudSpec,
  columns: readonly TableColumn[],
): ModelDescriptor {
  const byColumn = new Map(columns.map((column) => [column.name, column] as const))
  const declared: Record<string, DescriptorColumn> = {}
  for (const property of spec.properties) {
    if (!spec.columnTypes.has(property.name)) continue
    const column = byColumn.get(columnNameOfProperty(property.name))
    if (column === undefined) continue
    declared[property.name] = {
      type: descriptorTypeOf(column.dataType, property.name),
      name: column.name,
      ...(column.nullable ? { nullable: true } : {}),
      ...(property.identifier ? { primary: true } : {}),
      // 时间列**按文本**读：`pg` 把 `timestamp` 交给 JS 时只剩毫秒精度，
      // 而 `iot_fault_alarm.alarm_time` 上有微秒（`.123456`）—— 自定义导出
      // （`customExport = true`）要那份原文，而 `Date` 里没有第 4~6 位。
      //
      // 对 DTO 读侧**没有影响**：`dateTimeText()` 对文本同样截到秒，两种输入
      // 给出同一个 `yyyy-MM-dd HH:mm:ss`（实测 `/system/user/page` 改前改后一致）。
      ...(isTemporalColumn(column.dataType) ? { readAs: 'text' as const } : {}),
      // `jsonb` 同理，但丢的不是毫秒而是**整数原文**：驱动先 `JSON.parse`，
      // `2121000000000000009` 当场舍成 `…000`，而 JVM（Jackson 的 `Object` /
      // `Long` 通道）给的是原文。`cast(列 as text)` 交回库渲染的文本，
      // 读侧再用 `parseJsonPreservingNumbers()` 解回来（`contract-rows.ts`）。
      ...(isJsonColumn(column.dataType) ? { readAs: 'text' as const } : {}),
    }
  }
  return {
    // `Contract` 前缀避开同名静态实体；后缀把名称绑定到本次规格，
    // 避免两个宿主的同 className 描述符在全局查找中互相串用。
    name: bindModelNameOf(spec),
    tableName: spec.table,
    columns: declared,
  }
}

/**
 * 库侧 `data_type` → 描述符列类型。
 *
 * 三条映射看着像妥协，每条都有具体原因：
 *
 * | 库侧 | 描述符 | 为什么 |
 * | --- | --- | --- |
 * | `timestamp*` / `date` | `varchar` | 描述符没有时间类型（见 `grm-db` 的 `DescriptorColumnType`）。落 `varchar` 之后两种方言都交**原文**，读侧再按契约类型序列化 —— 与静态实体把 `create_time` 声明成 `varchar` 是同一条口径。 |
 * | `jsonb` / `json` | `varchar` | 同 `iot-device` 的 `IotThingModel.*_spec`：`simple-json` 会在写出前 `JSON.stringify`，而这 18 个模型的契约要的是「原样交给调用方」。 |
 * | `numeric` | `double precision` | `numeric` 在本仓静态实体里根本不存在，`grm-db` 的 `basePropOf()` 对它显式抛错（`prop.num` 需要精度位，描述符没有位置存）。 |
 *
 * `bigint` 保持 `bigint`：投影会自动 `cast(… as text)`，19 位编号不丢精度。
 */
/** 库侧是不是 JSON 列（`jsonb` / `json`）。判据与 {@link descriptorTypeOf} 同一行。 */
function isJsonColumn(dataType: string): boolean {
  return dataType.toLowerCase().includes('json')
}

function isTemporalColumn(dataType: string): boolean {
  const text = dataType.toLowerCase()
  return text.includes('timestamp') || text === 'date' || text.includes('time')
}

function descriptorTypeOf(dataType: string, property: string): DescriptorColumn['type'] {
  const text = dataType.toLowerCase()
  if (isTemporalColumn(dataType)) return 'varchar'
  if (text.includes('json')) return 'varchar'
  if (text.includes('bool')) return 'boolean'
  if (text === 'bigint') return 'bigint'
  if (text.includes('int')) return 'integer'
  if (text.includes('double') || text.includes('real') || text.includes('numeric')
    || text.includes('decimal')) {
    return 'double precision'
  }
  if (text.includes('char') || text.includes('text') || text.includes('uuid')) return 'varchar'
  throw new Error(
    `system-contract-crud: 属性 ${property} 的列类型 "${dataType}" 没有对应的描述符类型。`
    + '新增一种列类型时要在 descriptorTypeOf() 里显式给出映射 —— 猜一个会在读回时静默走错序列化分支。',
  )
}

/** 属性名 → 列名。与 `contract-spec.ts` 的 `columnNameOf()` 同一规则（那里是导出点）。 */
function columnNameOfProperty(property: string): string {
  let out = ''
  for (const char of property) {
    if (char >= 'A' && char <= 'Z') out += `_${char.toLowerCase()}`
    else out += char
  }
  return out
}

/** 读一行契约的 `route_config` 原文（`routeConfigOf` 已经返回解析后的对象或字符串）。 */
async function routeConfigOf(
  source: ReturnType<typeof grmContractSource>,
  modelCode: string,
): Promise<Readonly<Record<string, unknown>> | null> {
  const contractKey = `MODEL:${modelCode}`
  const raw = await source.routeConfigOf(contractKey)
  if (raw === null || raw === undefined) return null
  const value = typeof raw === 'string' ? parseJson(raw, contractKey) : raw
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    throw new Error(`system-contract-crud: 契约 MODEL:${modelCode} 的 route_config 不是对象`)
  }
  return value as Readonly<Record<string, unknown>>
}

function parseJson(text: string, contractKey: string): unknown {
  try {
    return JSON.parse(text)
  } catch {
    throw new Error(`system-contract-crud: 契约 ${contractKey} 的 route_config 不是合法 JSON`)
  }
}
