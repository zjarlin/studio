/**
 * IoT 产品与设备的 Excel 三端点（`export-excel` / `get-import-template` / `import`）。
 *
 * ## 两个模型走的是**两条不同的路**
 *
 * | | 产品（`customExport/Import = false`） | 设备（两者 = `true`） |
 * | --- | --- | --- |
 * | 模板列 | 契约 `importColumns ∪ exportColumns` 按标题合并（7 列） | 功能包给的 13 列常量 |
 * | 表头文案 | `备注 产品名称 产品标识 产品型号 产品图标 产品描述 产品图片` | `*设备名称 *设备编码 … 起始地址` |
 * | 导出 | 通用投影（7 列，`description` 去尾「。」） | 自定义投影（8 列，`status` 翻字典 label） |
 * | 0 数据行导入 | 回 `0`，不写库 | 回 `400 设备导入数据不能为空` |
 * | `updateSupport=true` | **JVM 500**（Jimmer `NeitherIdNorKey`）→ 本实现按 deviceKey UPSERT | 同左（JVM 500） |
 *
 * 产品的 `custom*` 是 `false`，所以**全部判据**（表头合并 / 必填 / 类型强转 / 容器编码）
 * 都在 `@zjarlin/system-api/backend` 的 `excel/` 里 —— 本文件只提供「行来源」与
 * 「行去处」两个回调。这是与 `system-post` / `system-role` 完全一样的那条通用路径。
 *
 * ## 设备的 13 列模板是**功能包常量**，不是契约
 *
 * `IotDeviceExcelImpl.DEVICE_IMPORT_COLUMNS` 逐条照抄（标题 / 必填 / 示例值）。
 * 示例值不是装饰：它决定列宽（`*心跳保活时间` 的 `60` 两字符、`*设备类型` 的
 * `[下拉选择]` 五字符），模板打开时一眼能看出来窄了。
 *
 * 五列带下拉，顺序就是 `_import_options` 的列序（**只数有 options 的列**）：
 *
 * | `_import_options` 列 | 数据表列 | 选项来源 |
 * | --- | --- | --- |
 * | 0 | `*设备类型` | 设备分类的**规范化路径**（`normalizeDeviceImportCategoryPath`），升序 |
 * | 1 | `*设备启用状态` | `common_status` 字典 label |
 * | 2 | `*所属产品` | 协议类型 ∈ {4,5} 的产品名，升序 |
 * | 3 | `PLC型号` | `iot_s7_plc_type` 字典 label |
 *
 * 导出**没有** `*所属产品` 的下拉（表头标题不同：模板 `*所属产品` ↔ 导出
 * `*所属产品`，规范化后相同，于是导出拿到模板那一列的下拉）。实测导出
 * `_import_options` 是 **2 列**（设备类型 + 启用状态）—— 因为导出的 8 个表头里
 * 只有这两列与模板同标题，`*心跳保活时间` 也是同标题但模板那一列没有 options。
 *
 * ## 导入判据的顺序（照抄 `IotDeviceExcelImpl.import` 的语句序）
 *
 * 1. `rows.isEmpty()` → `设备导入数据不能为空`；
 * 2. 设备编码**大小写不敏感**查重 → `Excel 中设备编码重复：<小写后的值>`
 *    （注意 JVM 报的是 `lowercase()` 之后的值，`DUP-1` / `dup-1` 报 `dup-1`）；
 * 3. 逐行 `toDevice()`：编码已存在且 `!updateSupport` → `设备编码已存在：<原值>`；
 *    设备类型 → `设备类型不存在或路径不唯一：<原值>`；所属产品 →
 *    `所属产品不存在或名称不唯一：<原值>`；状态 → `设备启用状态 必须是有效字典值`；
 *    保活 → `心跳保活时间 必须是整数`；日期 → `安装日期 格式错误`；协议参数 →
 *    `S7 产品不能填写从站ID（当前值：7）` 这类文案；
 * 4. 名称同分类唯一 → `同一设备类型下设备名称不能重复：<name.trim()>`；
 * 5. 落库（`updateSupport` 决定 UPSERT 还是 INSERT）并回**受影响行数**。
 *
 * 第 2 步在事务外、第 3 步逐行、第 4 步整批 —— 这个分组决定了「哪一条错先报」：
 * 编码重复总是先于任何行级错误。
 *
 * ## 设备导入的**四件本包特有的事**
 *
 * 1. **分类存 `device_category_mapping`**（多对多中间表，列名是历史后缀
 *    `iot_device_category_do_id`）；导入只提交**一个**分类（模板只有一个
 *    `*设备类型` 列），且是 `VIOLENTLY_REPLACE` 语义（Kotlin 显式设过）。
 * 2. **产品存 `base_node_relation(relation='PRODUCT')`**，经视图
 *    `iot_device_product_link` 读写。PG 那个视图是 `INSTEAD OF` 触发器，
 *    SQLite 侧是纯视图 —— 于是本实现**直接写图**（`iot_node` + `base_node_relation`），
 *    两种方言同形，不依赖视图触发器。
 * 3. **`iot_assembly_state` 的 revision 要 +1**（`iot_write_device_product_link()`
 *    在 PG 上的副作用）。`AssemblyWriteService` 拿它当乐观锁，漏掉这步的症状是
 *    「导入完成后装配页还停在旧 revision」，保存时回 `装配已被修改，请刷新后重试`。
 * 4. **导入完成通知**（`IotDeviceImportCompletionPublisher`）—— 写一条
 *    `system_user_message`（`type='notice'`），文案见
 *    {@link deviceImportNotification}。Kotlin 的 `publish` 在事务**之后**执行，
 *    所以通知失败只报错、不回滚已经提交的设备；本实现保持同一位置。
 *
 * ## 两处有意偏离（台账已记）
 *
 * - **`updateSupport = true` 的分支**：JVM 两支都是 500（产品 `NeitherIdNorKey`、
 *   设备在 `iot_device_product_link` 的 upsert 上）。本实现按**意图**实现：
 *   产品按 `productKey` 命中则 UPDATE、否则 INSERT；设备按 `deviceKey` 命中则
 *   UPDATE、否则 INSERT。判据是「导入同一份文件两次不炸」，而 JVM 的 500 是
 *   Jimmer 缺 `@Key` 的实现缺陷，不是业务语义。
 * - **`import` 的 0 数据行（设备）**：JVM 报 `设备导入数据不能为空`；平台层的
 *   `customImport` 分支会把空行集直接交给 sink，本实现照抄这句文案。
 */
import { inject, Single } from '@zjarlin/cordis-ext/backend'
import { GRM_DB, placeholderOf, saveModelOnSession, type Db, type FieldFilter, type OrmSession, namedResultOf } from '@zjarlin/tgm-ext/backend'
import type { HttpContext } from '@zjarlin/platform-http-contract/shared'
import { platformError, userIdOf, visitTenantIdOf } from '@zjarlin/platform-http-contract/shared'
import { MODBUS_ADDRESS_LIMITS, MODBUS_MBAP_STATION_RANGE } from '@zjarlin/plc4x-ts/shared'
import { optionalText } from '@zjarlin/scalar-kit/shared'
import {
  currentTimestamp,
  dictionaryCellOf,
  excelSpecOf,
  ExcelDictionarySnapshot,
  ExcelValidationError,
  exportExcel,
  grmContractSource,
  importExcel,
  importTemplate,
  legacyIdGenerator,
  LowcodeContractResolver,
  planOf,
  type DictionaryOption,
  type ExcelFile,
  type ExcelRowSink,
  type ExcelRowSource,
  type SheetCell,
  type TemplateColumn,
} from '@zjarlin/system-api/backend'
import '../model/asset-relations.ts'

const PRODUCT = 'IotProduct'
const DEVICE = 'IotDevice'
const PRODUCT_CATEGORY = 'IotProductCategory'
const DEVICE_CATEGORY = 'IotDeviceCategory'
const MAPPING = 'DeviceCategoryMapping'
const RELATION = 'BaseNodeRelation'
const NODE = 'IotNodeRef'
const ASSEMBLY_STATE = 'IotAssemblyState'
const PROTOCOL = 'IotProtocol'
const USER_MESSAGE = 'UserMessage'
const DICT_DATA = 'DictData'

/** 契约键前半段（`MODEL:<modelCode>` 的后半段）。 */
const PRODUCT_MODEL_CODE = 'iotProduct'
const DEVICE_MODEL_CODE = 'iotDevice'

/** 设备导入用到的两个字典码。 */
const COMMON_STATUS_DICT = 'common_status'
const S7_PLC_TYPE_DICT = 'iot_s7_plc_type'

/** 设备导入只认 Modbus TCP / S7 两种协议（`IMPORTABLE_PROTOCOL_TYPES`）。 */
const MODBUS_PROTOCOL_TYPE = 4
const S7_PROTOCOL_TYPE = 5

/**
 * 逻辑删除的判据：`deleted <> 1`，**不是** `deleted = 0`。
 *
 * Kotlin 那边这条语义是 Jimmer 的 `@LogicalDeleted("1")`（`BaseDeleted`），它给
 * **每一条实体读**自动补 `deleted <> 1`；Excel 的行来源是
 * `operations.page(1, -1, conditions).list`，也就是一条实体读，所以拿到的正是
 * `<> 1` 那一批。本包早先五处写成 `equals(0)`，症状是：
 *
 * - 导出的行比 JVM 少（本库真实存在 `deleted = 2/3` 的行 —— 早前探针留下的，
 *   它们语义上**没删**）；
 * - 实测 `GET /iot/device/export-excel`：JVM 112 行、TS 107 行，差的 5 行
 *   （`devDel3` / `devDel2` / `deleted3Dev` / `delTwoDev` / `faDevDeleted2`）
 *   全是 `deleted in (2,3)`。
 *
 * 与 `grm-asset-read.ts` 的 `NOT_DELETED` 是同一条判据的两种写法（那边是模块内
 * 常量，本文件原来没引它）。**不要**改回 `= 0`：那会让「按删除值分组的下拉、
 * 导出、查重」三处一起与 JVM 分叉，而每一处单看都「跑得通」。
 */
const NOT_DELETED: FieldFilter = { kind: 'notEquals', property: 'deleted', value: 1 }

/** 产品落库可写列（白名单之外的一律不写 —— 含 `id` / 审计列 / 关联列）。 */
const PRODUCT_IMPORT_COLUMNS = ['remark', 'name', 'productKey', 'model', 'icon', 'description', 'image'] as const

/** 设备导入能写的标量（13 列里除 `*设备类型` / `*所属产品` 两列关联之外的全部）。 */
const DEVICE_IMPORT_SCALARS = ['name', 'deviceKey', 'status', 'keepaliveTime', 'address', 'installDate'] as const

// ---------------------------------------------------------------- 设备模板的 13 列

/** 模板列标题常量（照抄 `IotDeviceExcelImpl` 的 `*_TITLE`）。 */
export const DEVICE_NAME_TITLE = '设备名称'
export const DEVICE_KEY_TITLE = '设备编码'
export const DEVICE_CATEGORY_TITLE = '设备类型'
export const STATUS_TITLE = '设备启用状态'
export const KEEPALIVE_TITLE = '心跳保活时间'
export const ADDRESS_TITLE = '设备地址'
export const INSTALL_DATE_TITLE = '安装日期'
export const PRODUCT_TITLE = '所属产品'
export const CONNECTION_ADDRESS_TITLE = '连接地址'
export const PORT_TITLE = '端口'
export const PLC_TYPE_TITLE = 'PLC型号'
export const MODBUS_UNIT_ID_TITLE = '从站ID'
export const MODBUS_BASE_ADDRESS_TITLE = '起始地址'

/**
 * 13 列模板（`DEVICE_IMPORT_COLUMNS` 逐条照抄）。
 *
 * `example` 决定列宽（见文件头），`Required` 决定表头前缀 `*`。
 * `dictionaryCode` / `catalog` 是给「去哪取下拉」用的两个标记，`null` 表示没有下拉。
 */
const DEVICE_IMPORT_COLUMNS: readonly (Omit<TemplateColumn, 'options'> & {
  readonly dictionaryCode: 'common_status' | 'iot_s7_plc_type' | null
  readonly catalog: 'category' | 'product' | null
})[] = [
  { title: DEVICE_NAME_TITLE, required: true, example: '示例：1号配电柜PLC', dictionaryCode: null, catalog: null },
  { title: DEVICE_KEY_TITLE, required: true, example: 'DEVICE-001', dictionaryCode: null, catalog: null },
  { title: DEVICE_CATEGORY_TITLE, required: true, example: '[下拉选择]', dictionaryCode: null, catalog: 'category' },
  { title: STATUS_TITLE, required: true, example: '开启/关闭', dictionaryCode: COMMON_STATUS_DICT, catalog: null },
  { title: KEEPALIVE_TITLE, required: true, example: '60', dictionaryCode: null, catalog: null },
  { title: ADDRESS_TITLE, required: false, example: '天津市滨海新区xxx', dictionaryCode: null, catalog: null },
  { title: INSTALL_DATE_TITLE, required: false, example: '2026/7/28', dictionaryCode: null, catalog: null },
  { title: PRODUCT_TITLE, required: true, example: '[下拉选择]', dictionaryCode: null, catalog: 'product' },
  { title: CONNECTION_ADDRESS_TITLE, required: false, example: '192.168.1.10', dictionaryCode: null, catalog: null },
  { title: PORT_TITLE, required: false, example: 'S7默认102/Modbus默认502', dictionaryCode: null, catalog: null },
  { title: PLC_TYPE_TITLE, required: false, example: '[S7产品下拉选择]', dictionaryCode: S7_PLC_TYPE_DICT, catalog: null },
  { title: MODBUS_UNIT_ID_TITLE, required: false, example: '[Modbus产品填写]', dictionaryCode: null, catalog: null },
  { title: MODBUS_BASE_ADDRESS_TITLE, required: false, example: '[Modbus产品填写]', dictionaryCode: null, catalog: null },
]

/** 导出的 8 列（`IotDeviceExcelExportImpl.toDeviceExportRow` 的逐列顺序）。 */
const DEVICE_EXPORT_PROPERTIES = [
  'deviceKey', 'name', 'categoryNames', 'address', 'status', 'keepaliveTime', 'productName', 'productModel',
] as const

/** 设备导出行的形状（`projectRow` 的入参）。 */
interface DeviceExportRow {
  readonly deviceKey?: string | null
  readonly name?: string | null
  readonly categoryNames?: string | null
  readonly address?: string | null
  readonly status?: number | null
  readonly keepaliveTime?: number | null
  readonly productName?: string | null
  readonly productModel?: string | null
}

/** 设备导入的目录（分类路径 / 产品名）。每趟请求现查，不缓存。 */
interface DeviceCatalog {
  readonly categoriesByPath: ReadonlyMap<string, readonly CategoryRow[]>
  readonly productsByName: ReadonlyMap<string, readonly ProductRow[]>
}

interface CategoryRow {
  readonly id: string
  readonly name?: string
}

interface ProductRow {
  readonly id: string
  readonly name?: string
  readonly model?: string
  /** 当前产品行的默认协议（`iot_product.protocol_id`），判「可导入」用。 */
  readonly protocolId?: unknown
  /** 判完 `∈ {4,5}` 后补上的协议类型（`iot_protocol.protocol_type`）。 */
  readonly protocolType?: number
}

/** 导入的产品/设备行（`sink` 的第二参之后的形状，与 `convertRow` 的产出一致）。 */
type ExcelRecord = Readonly<Record<string, unknown>>

/**
 * 产品与设备的 Excel 能力。
 *
 * 三个方法各自一趟请求、没有共享状态：字典快照与分类/产品目录都是**每趟现查**的
 * （字典、分类、产品都能在运行期改，缓存会让「改了字典但模板还是旧下拉」）。
 */
@Single()
export class AssetExcelService {
  private readonly contracts: LowcodeContractResolver

  constructor(@inject(GRM_DB) private readonly db: Db) {
    this.contracts = new LowcodeContractResolver(grmContractSource(db))
  }

  // ---------------------------------------------------------------- 产品

  /** `GET /iot/product/get-import-template`：7 列、没有示例行（`customImport = false`）。 */
  async productImportTemplate(): Promise<ExcelFile> {
    const { spec, plan } = await this.productPlan()
    return importTemplate(spec, plan)
  }

  /** `GET /iot/product/export-excel`：7 列，`description` 去尾「。」。 */
  async exportProduct(
    conditions: Readonly<Record<string, readonly string[]>>,
    tenantId: string | null,
  ): Promise<ExcelFile> {
    const { spec, plan, dictionary } = await this.productPlan()
    return exportExcel(spec, plan, {
      conditions,
      dictionary,
      rows: this.productRowSource(conditions, tenantId),
      projectRow: (row) => this.projectProductRow(row),
    })
  }

  /** `POST /iot/product/import`：回受影响行数（裸数字）。 */
  async importProduct(
    bytes: Uint8Array,
    updateSupport: boolean,
    context: HttpContext,
  ): Promise<number> {
    const { spec, dictionary } = await this.productPlan()
    return importExcel(spec, {
      bytes,
      updateSupport,
      dictionary,
      sink: this.productRowSink(context, updateSupport),
    })
  }

  // ---------------------------------------------------------------- 设备

  /** `GET /iot/device/get-import-template`：13 列 + 第 2 行示例值 + `_import_options`。 */
  async deviceImportTemplate(tenantId: string | null): Promise<ExcelFile> {
    const { spec, plan, columns } = await this.devicePlan(tenantId)
    return importTemplate(spec, plan, { templateColumns: columns })
  }

  /** `GET /iot/device/export-excel`：8 列投影 + `_import_options`（2 列）。 */
  async exportDevice(
    conditions: Readonly<Record<string, readonly string[]>>,
    tenantId: string | null,
  ): Promise<ExcelFile> {
    const { spec, plan, dictionary, columns } = await this.devicePlan(tenantId)
    return exportExcel(spec, plan, {
      conditions,
      dictionary,
      rows: this.deviceRowSource(conditions, tenantId),
      projectRow: (row) => this.projectDeviceRow(row as unknown as DeviceExportRow, dictionary),
      templateColumns: columns,
    })
  }

  /** `POST /iot/device/import`：回受影响行数（裸数字）。 */
  async importDevice(
    bytes: Uint8Array,
    updateSupport: boolean,
    context: HttpContext,
  ): Promise<number> {
    const { spec, dictionary, columns, catalog } = await this.devicePlan(visitTenantIdOf(context))
    return importExcel(spec, {
      bytes,
      updateSupport,
      dictionary,
      templateColumns: columns,
      sink: this.deviceRowSink(context, updateSupport, dictionary, catalog),
    })
  }

  // ---------------------------------------------------------------- 产品的规划与读写

  private async productPlan(): Promise<{
    readonly spec: NonNullable<ReturnType<typeof excelSpecOf>>
    readonly plan: ReturnType<typeof planOf>
    readonly dictionary: ExcelDictionarySnapshot
  }> {
    const spec = await this.requireExcelSpec(PRODUCT_MODEL_CODE)
    // 产品没有字典列（7 列全是文本）→ 快照为空，`planOf` 的 options 全是 `[]`。
    const dictionary = new ExcelDictionarySnapshot({})
    return { spec, plan: planOf(spec, dictionary), dictionary }
  }

  /**
   * 产品的行来源：`findExportRows` = `operations.page(1, -1, conditions).list`。
   *
   * 条件走**全量透传**（`excelExportConditionsOf` 在路由层做），与 `/page` 那条
   * 不同：导出不过滤契约 `queryFields`，任何键都进 `conditions` 再交给读侧。
   * 读侧对未知键是静默忽略（`parameterFilters` 只认那三个），所以多余的键无害。
   */
  private productRowSource(
    conditions: Readonly<Record<string, readonly string[]>>,
    tenantId: string | null,
  ): ExcelRowSource {
    return {
      list: async (current) => {
        void current
        const rows = await this.db.queries<ExcelRecord>(PRODUCT, productReadProperties()).list({
          filters: [
            NOT_DELETED,
            ...(tenantId === null ? [] : [{ kind: 'equals' as const, property: 'tenantId', value: String(tenantId) }]),
          ],
          orders: [{ property: 'id', direction: 'desc' }],
        })
        return rows
      },
    }
  }

  /**
   * 产品的导出行投影（`IotProductExcelExportImpl.toProductExportRow`）。
   *
   * 七列、顺序与契约 `exportColumns` 一致。`description` **去掉结尾的「。」** ——
   * 那是 Kotlin 侧的 `removeSuffix("。")`，不是 SQL 里的处理；导入时也不会补回来
   * （于是「导出再导入」是幂等的，描述文本会少一个句号，这是 JVM 的现状）。
   */
  private projectProductRow(row: ExcelRecord): readonly SheetCell[] {
    return [
      textOf(row.remark),
      textOf(row.name),
      textOf(row.productKey),
      textOf(row.model),
      textOf(row.icon),
      nullableTextOf(row.description)?.replace(/。$/, '') ?? null,
      textOf(row.image),
    ]
  }

  /**
   * 产品的行去处：`INSERT_ONLY` 或「按 `productKey` 命中则 UPDATE」。
   *
   * `updateSupport=false` 时**不查** `productKey`（Kotlin 的 `INSERT_ONLY` 直接
   * `saveEntities`，撞唯一索引才会 409；这里同样让库去拦 —— 多一层查重会让
   * 「同一批次里两行同键」的报错从 409 变成静默覆盖）。
   */
  private productRowSink(context: HttpContext, updateSupport: boolean): ExcelRowSink {
    return {
      insert: async (rows) => {
        const userId = userIdTextOf(context)
        const tenantId = visitTenantIdOf(context)
        let affected = 0
        for (const row of rows) {
          affected += await this.db.transaction(async (session) => {
            const values = productImportValues(row, userId, tenantId)
            if (updateSupport) {
              const existing = await this.findProductByKey(session, textOf(row.productKey), tenantId)
              if (existing !== undefined) {
                await this.saveOn(session, PRODUCT, { id: existing.id, ...values }, 'UPDATE')
                return 1
              }
            }
            await this.saveOn(session, PRODUCT, { id: legacyIdGenerator.next(), ...values }, 'INSERT')
            return 1
          })
        }
        return affected
      },
    }
  }

  /**
   * `deviceKey in (…)` → 已有设备（`findExistingDevices`）。
   *
   * 只在当前租户内查找。`deleted` 不参与命中判据，保留本租户软删除设备在
   * `updateSupport=false` 时报「设备编码已存在」、在 `true` 时被更新的既有语义。
   */
  private async findDevicesByKeys(
    session: OrmSession,
    keys: readonly string[],
    tenantId: string | null,
  ): Promise<ReadonlyMap<string, { readonly id: string }>> {
    const result = new Map<string, { readonly id: string }>()
    if (keys.length === 0) return result
    const rows = await this.db.queriesIn<{ id: unknown; deviceKey: unknown }>(session, DEVICE, ['id', 'deviceKey']).list({
      filters: [
        { kind: 'oneOf', property: 'deviceKey', value: [...keys] },
        ...(tenantId === null ? [] : [{ kind: 'equals' as const, property: 'tenantId', value: String(tenantId) }]),
      ],
    })
    for (const row of rows) {
      const key = textOf(row.deviceKey)
      if (key === null) continue
      result.set(key, { id: String(row.id) })
    }
    return result
  }

  /** `productKey` + 租户 + 未删除 → 已有行（`updateSupport` 分支的命中判据）。 */
  private async findProductByKey(
    session: OrmSession,
    key: string | null,
    tenantId: string | null,
  ): Promise<{ readonly id: string } | undefined> {
    if (key === null || key.length === 0) return undefined
    const rows = await this.db.queriesIn<{ id: unknown }>(session, PRODUCT, ['id']).list({
      filters: [
        { kind: 'equals', property: 'productKey', value: key },
        NOT_DELETED,
        ...(tenantId === null ? [] : [{ kind: 'equals' as const, property: 'tenantId', value: String(tenantId) }]),
      ],
    })
    const row = rows[0]
    return row === undefined ? undefined : { id: String(row.id) }
  }

  // ---------------------------------------------------------------- 设备的规划与读写

  private async devicePlan(tenantId: string | null): Promise<{
    readonly spec: NonNullable<ReturnType<typeof excelSpecOf>>
    readonly plan: ReturnType<typeof planOf>
    readonly dictionary: ExcelDictionarySnapshot
    readonly columns: readonly TemplateColumn[]
    readonly catalog: DeviceCatalog
  }> {
    const spec = await this.requireExcelSpec(DEVICE_MODEL_CODE)
    const dictionary = await this.dictionarySnapshot([COMMON_STATUS_DICT, S7_PLC_TYPE_DICT])
    const catalog = await this.loadDeviceCatalog(tenantId)
    const columns: readonly TemplateColumn[] = DEVICE_IMPORT_COLUMNS.map((column) => ({
      title: column.title,
      required: column.required,
      example: column.example,
      options: column.dictionaryCode !== null
        ? dictionary.labels(column.dictionaryCode)
        : catalogOptionsOf(column.catalog, catalog),
    }))
    return { spec, plan: planOf(spec, dictionary), dictionary, columns, catalog }
  }

  /** 设备的行来源：`operations.page(1, -1, conditions).list`（不带租户 —— 见下）。 */
  private deviceRowSource(
    conditions: Readonly<Record<string, readonly string[]>>,
    tenantId: string | null,
  ): ExcelRowSource {
    return {
      list: async (current) => {
        void current
        const rows = await this.db.queries<ExcelRecord>(DEVICE, deviceReadProperties()).list({
          filters: [
            NOT_DELETED,
            ...(tenantId === null ? [] : [{ kind: 'equals' as const, property: 'tenantId', value: String(tenantId) }]),
          ],
          orders: [{ property: 'id', direction: 'desc' }],
        })
        // 8 列里有 3 列（分类名 / 产品名 / 产品型号）不是本表的列，要现拼。
        return await this.decorateDeviceExportRows(rows)
      },
    }
  }

  /**
   * `IotDeviceExcelExportImpl` 拿的是**完整实体**（含 `categories` / `product`），
   * 这里按 ids 批量补三列。
   *
   * `categoryNames` 是 `joinToString { name.orEmpty() }`（默认分隔符 `", "`），
   * 顺序是关联表返回序（`device_category_mapping` 无 `sort` 列）。
   */
  private async decorateDeviceExportRows(rows: readonly ExcelRecord[]): Promise<readonly ExcelRecord[]> {
    if (rows.length === 0) return rows
    const ids = rows.map((row) => String(row.id))
    const categoryRows = await this.db.selects<{ deviceId: unknown; categoryId: unknown }>(
      MAPPING, ['deviceId', 'categoryId'],
    ).whereIn('deviceId', ids)
    const categoryIds = [...new Set(categoryRows.map((row) => String(row.categoryId)))]
    const categories = categoryIds.length === 0
      ? []
      : await this.db.queries<CategoryRow>(DEVICE_CATEGORY, ['id', 'name']).list({
        filters: [{ kind: 'oneOf', property: 'id', value: categoryIds }],
      })
    const categoryNameById = new Map(categories.map((row) => [String(row.id), row.name ?? null]))
    const categoriesOf = new Map<string, string[]>()
    for (const row of categoryRows) {
      const deviceId = String(row.deviceId)
      const name = categoryNameById.get(String(row.categoryId)) ?? ''
      categoriesOf.set(deviceId, [...(categoriesOf.get(deviceId) ?? []), name])
    }
    const products = await this.productsOfDevices(ids)
    return rows.map((row) => {
      const id = String(row.id)
      const product = products.get(id)
      return {
        ...row,
        categoryNames: (categoriesOf.get(id) ?? []).join(', '),
        productName: product?.name ?? null,
        productModel: product?.model ?? null,
      }
    })
  }

  /**
   * 设备 → 产品（走视图 `iot_device_product_link` 的两条边）。
   *
   * 不用 `View` 对象：SQLite 侧那个视图是纯 `SELECT`，PG 侧是 `INSTEAD OF` 触发器
   * 视图 —— 读都成立，但「读视图」在这一层没有额外语义（就是两条 `iot_node` +
   * 一条 `base_node_relation`），所以直接按图读，两种方言同一条语句。
   */
  private async productsOfDevices(
    deviceIds: readonly string[],
  ): Promise<ReadonlyMap<string, ProductRow>> {
    const empty = new Map<string, ProductRow>()
    if (deviceIds.length === 0) return empty
    // `IotNodeRef` 只有描述符、没有 ts-grm 模型（`iot_node` 属于 iot-assembly 包，
    // 本包不重复声明），所以走按描述符读的 `selects()`。它只有「等值 AND」与
    // 「单列 IN」两种形状，于是 `sourceType` 这一位在内存里筛。
    const deviceNodes = (await this.db.selects<{ id: unknown; sourceId: unknown; sourceType: unknown }>(
      NODE, ['id', 'sourceId', 'sourceType'],
    ).whereIn('sourceId', [...deviceIds]))
      .filter((row) => row.sourceType === 'iot_device')
    if (deviceNodes.length === 0) return empty
    const nodeIdByDevice = new Map(deviceNodes.map((row) => [String(row.sourceId), String(row.id)]))
    const relations = (await this.db.selects<{ fromNodeId: unknown; toNodeId: unknown; relation: unknown }>(
      RELATION, ['fromNodeId', 'toNodeId', 'relation'],
    ).whereIn('fromNodeId', [...nodeIdByDevice.values()]))
      .filter((row) => row.relation === 'PRODUCT')
    if (relations.length === 0) return empty
    const productNodes = await this.db.selects<{ id: unknown; sourceId: unknown }>(
      NODE, ['id', 'sourceId'],
    ).whereIn('id', [...new Set(relations.map((row) => String(row.toNodeId)))])
    const productIdByNode = new Map(productNodes.map((row) => [String(row.id), String(row.sourceId)]))
    const productIds = [...new Set(productIdByNode.values())]
    if (productIds.length === 0) return empty
    const products = await this.db.queries<ProductRow>(PRODUCT, ['id', 'name', 'model']).list({
      filters: [{ kind: 'oneOf', property: 'id', value: productIds }],
    })
    const productById = new Map(products.map((row) => [String(row.id), row]))
    const result = new Map<string, ProductRow>()
    for (const relation of relations) {
      const productId = productIdByNode.get(String(relation.toNodeId))
      const product = productId === undefined ? undefined : productById.get(productId)
      if (product === undefined) continue
      for (const [deviceId, nodeId] of nodeIdByDevice) {
        if (nodeId !== String(relation.fromNodeId)) continue
        result.set(deviceId, product)
      }
    }
    return result
  }

  /**
   * 设备的导出行投影（8 列，`toDeviceExportRow` 的逐列顺序）。
   *
   * `status` 走 `common_status` 的 label，查不到时**回原值**（Kotlin
   * `statusOptions[status.toString()]?.label ?: status`）—— 于是字典里没有的
   * `99` 导出成 `99` 而不是空单元格。
   */
  private projectDeviceRow(row: DeviceExportRow, dictionary: ExcelDictionarySnapshot): readonly SheetCell[] {
    return [
      textOf(row.deviceKey),
      textOf(row.name),
      nullableTextOf(row.categoryNames) ?? '',
      textOf(row.address),
      // 回退给的是**原始 `Int`**，不是它的字符串形式 —— 字典外的 `status = 99`
      // 必须仍是数字格（JVM `?:` 右边是 `Int`）。见 `dictionaryCellOf` 的注释。
      dictionaryCellOf(row.status ?? null, COMMON_STATUS_DICT, dictionary),
      row.keepaliveTime ?? null,
      textOf(row.productName),
      textOf(row.productModel),
    ]
  }

  /**
   * 设备的行去处：整批校验 + 落库，**一个事务**（对齐 Kotlin `IotDeviceExcelImpl.import`）。
   *
   * Kotlin 把编码查重、已有设备读取、逐行 `toDevice`、名称唯一校验和
   * `saveEntities(devices)` 一起包在 `transaction { ... }` 里，任一行失败都整体回滚。
   * 这里同样只开一个事务：写设备主行、分类映射、产品边与装配 revision 都落在同一个
   * `session` 上，第 N 行出错时前 N-1 行的写入不会留下。
   *
   * 逐行仍能报真实 Excel 行号：平台层把 `rowNumbers` 与 `rows` 同序传进来，
   * 第 2 个参数 `updateSupport` 与行号无关。**通知放在事务提交之后**，
   * 与 Kotlin 的 `importCompletionPublisher.publish` 位置一致；通知失败不回滚导入
   * （Kotlin 事务已提交，通知写失败同样只报错不撤销设备）。
   *
   * ## 返回值是 Jimmer 的 `totalAffectedRowCount`，不是「插了几台设备」
   *
   * JVM 最后一句是
   * `sqlClient.saveEntities(devices).getTotalAffectedRowCount()`，它把
   * **翻成 SQL 语句的每一行**都算进去，包括关联表。逐条实测（真库 `wt_imp_jvm`）：
   *
   * | 提交 | `data` | 拆解 | 库里的 Δ |
   * | --- | --- | --- | --- |
   * | 1 行（分类 A + 产品 P） | **3** | 设备 1 + `device_category_mapping` 1 + `base_node_relation` 1 | 设备 +1 / 边 +2 |
   * | 同上，两行、同一分类 | **6** | 每行都是 3 | 设备 +2 / 边 +4 |
   * | 三行（分类 A,A,B + 产品 P） | **9** | 每行都是 3 | 设备 +3 / 边 +6 |
   *
   * 所以这里不能只回 `rows.length`：那样两行会从 6 变成 2。
   * `bumpAssemblyState`（`iot_assembly_state` 的 revision+1）与 `linkProduct` 末尾
   * 那句 `update iot_node set tenant_id` **都不计**：前者是 Jimmer 视野外的裸 SQL，
   * 后者是 UPDATE 而不是关联边的 insert/delete。
   */
  private deviceRowSink(
    context: HttpContext,
    updateSupport: boolean,
    dictionary: ExcelDictionarySnapshot,
    catalog: DeviceCatalog,
  ): ExcelRowSink {
    return {
      insert: async (rows, update, rowNumbers) => {
        if (rows.length === 0) {
          throw new ExcelValidationError('设备导入数据不能为空')
        }
        const userId = userIdTextOf(context)
        const tenantId = visitTenantIdOf(context)
        // 行号与 `rows` 同序；平台层没有给时按「表头占第 1 行」兜底。
        const rowIndexOf = (index: number): number => rowNumbers?.[index] ?? (index + 2)
        // ① 编码查重（大小写不敏感，报 `lowercase()` 之后的值）与整批落库共用一个事务。
        const affected = await this.db.transaction(async (session) => {
          const duplicate = firstDuplicateDeviceKey(rows)
          if (duplicate !== null) {
            throw new ExcelValidationError(`Excel 中设备编码重复：${duplicate}`)
          }
          const keys = [...new Set(rows.map((row) => requiredCell(row, DEVICE_KEY_TITLE)))]
          const existingByKey = await this.findDevicesByKeys(session, keys, tenantId)
          // ② 逐行：校验 + 落库（全部在同一 `session` 上，任一行失败整批回滚）。
          let total = 0
          for (const [index, row] of rows.entries()) {
            const rowNumber = rowIndexOf(index)
            const device = this.toImportedDevice(row, rowNumber, catalog, dictionary, existingByKey, update, userId)
            await this.validateNameUniqueInCategories(session, device, tenantId)
            const values = deviceValues(
              device,
              userId,
              device.id === undefined ? tenantId : null,
            )
            const id = device.id ?? legacyIdGenerator.next()
            if (device.id === undefined) {
              // `node_type` 必须**显式**写：PG 的 `iot_device.node_type` 有列缺省
              // `'DEVICE'`，JVM 不赋这一位也能落库；SQLite 迁移链没有这个缺省
              // （`V20260927_010000` 建表时就写了 `NOT NULL` 无 default），
              // 漏写的症状是两条方言一边成功一边 `NOT NULL constraint failed`。
              await this.saveOn(session, DEVICE, { id, nodeType: 'DEVICE', ...values }, 'INSERT')
            } else {
              await this.db.updatesIn(session, DEVICE)
                .where({ id, ...(tenantId === null ? {} : { tenantId: String(tenantId) }) })
                .set(values)
            }
            const categories = await this.replaceCategories(session, id, [device.categoryId])
            const productEdge = await this.linkProduct(session, id, device.productId, tenantId)
            await this.bumpAssemblyState(session, id, tenantId)
            // 一行的「受影响行数」= 设备主行 1 + 分类边 + 产品边（见 `deviceRowSink` 的注释）。
            total += 1 + categories + productEdge
          }
          return total
        })
        // ③ 整批提交成功后才发通知（与 Kotlin 的 publish 位置一致）。
        await this.publishDeviceImportNotice(tenantId, userId, rows.length, update)
        return affected
      },
    }
  }

  /**
   * 一行的解析与校验（`CrudExcelRawRow.toDevice`）。
   *
   * 判据顺序与 Kotlin 的**语句序**一致，不是列序：编码 → 存在性 → 分类 → 产品 →
   * 状态 → 保活 → 其余标量 → 协议配置。前三条里任一失败都不再看后面 —— 于是
   * `设备类型` 与 `所属产品` 同时错时，报的是设备类型（实测）。
   */
  private toImportedDevice(
    row: ExcelRecord,
    rowNumber: number,
    catalog: DeviceCatalog,
    dictionary: ExcelDictionarySnapshot,
    existingByKey: ReadonlyMap<string, { readonly id: string }>,
    updateSupport: boolean,
    userId: string | null,
  ): ImportedDevice {
    const deviceKey = requiredCell(row, DEVICE_KEY_TITLE)
    const existing = existingByKey.get(deviceKey)
    if (existing !== undefined && !updateSupport) {
      throw new ExcelValidationError(`设备编码已存在：${deviceKey}`)
    }
    const category = requireCategory(catalog, requiredCell(row, DEVICE_CATEGORY_TITLE), rowNumber)
    const product = requireProduct(catalog, requiredCell(row, PRODUCT_TITLE), rowNumber)
    const statusText = dictionaryValueOf(dictionary, COMMON_STATUS_DICT, requiredCell(row, STATUS_TITLE), STATUS_TITLE)
    const status = Number.parseInt(statusText, 10)
    if (!Number.isFinite(status)) {
      throw new ExcelValidationError(`Excel第${rowNumber}行：${STATUS_TITLE} 必须是有效字典值`)
    }
    const keepaliveText = requiredCell(row, KEEPALIVE_TITLE)
    const keepaliveTime = Number.parseInt(keepaliveText, 10)
    if (!Number.isFinite(keepaliveTime) || String(keepaliveTime) !== keepaliveText.trim()) {
      throw new ExcelValidationError(`Excel第${rowNumber}行：${KEEPALIVE_TITLE} 必须是整数`)
    }
    const installDateText = optionalCell(row, INSTALL_DATE_TITLE)
    return {
      ...(existing === undefined ? {} : { id: existing.id }),
      name: requiredCell(row, DEVICE_NAME_TITLE),
      deviceKey,
      status,
      keepaliveTime,
      address: optionalCell(row, ADDRESS_TITLE),
      installDate: installDateText === null ? null : parseImportDate(installDateText, rowNumber),
      categoryId: category.id,
      productId: product.id,
      config: buildImportedDeviceConfig(rowNumber, product.protocolType, row, dictionary),
      userId,
    }
  }

  /** 名称同分类唯一（`IotDeviceMutationValidator.validateNameUniqueInCategories`）。 */
  private async validateNameUniqueInCategories(
    session: OrmSession,
    device: ImportedDevice,
    tenantId: string | null,
  ): Promise<void> {
    const name = device.name?.trim()
    if (name === undefined || name.length === 0) return
    const mappings = await this.db.selectsIn(session, MAPPING, ['deviceId', 'categoryId'])
      .whereIn('categoryId', [device.categoryId])
    const candidates = mappings
      .map((row) => String(row.deviceId))
      .filter((deviceId) => deviceId !== device.id)
    if (candidates.length === 0) return
    const duplicated = await this.db.queriesIn(session, DEVICE, ['id', 'name'])
      .list({
        filters: [
          { kind: 'equals', property: 'name', value: device.name },
          { kind: 'oneOf', property: 'id', value: candidates },
          NOT_DELETED,
          ...(tenantId === null ? [] : [{ kind: 'equals' as const, property: 'tenantId', value: String(tenantId) }]),
        ],
      })
    if (duplicated.length > 0) {
      throw new ExcelValidationError(`同一设备类型下设备名称不能重复：${name}`)
    }
  }

  /**
   * `device_category_mapping` 的整体替换（导入只有一列分类，等价于「清空再插一条」）。
   *
   * 回**被写的边数**（新增 + 删除）：Jimmer 的 `VIOLENTLY_REPLACE` 会让这两类行
   * 都进 `totalAffectedRowCount`，而导入的返回值就是那个和（见 `deviceRowSink`）。
   */
  private async replaceCategories(session: OrmSession, deviceId: string, categoryIds: readonly string[]): Promise<number> {
    const wanted = new Set(categoryIds.filter((id) => id.length > 0))
    const existing = await this.db.selectsIn(session, MAPPING, ['deviceId', 'categoryId'])
      .whereIn('deviceId', [deviceId])
    const current = new Set(existing.map((row) => String(row.categoryId)))
    let changed = 0
    for (const categoryId of current) {
      if (!wanted.has(categoryId)) {
        await this.db.deletesIn(session, MAPPING).where({ deviceId, categoryId })
        changed += 1
      }
    }
    const added = [...wanted].filter((categoryId) => !current.has(categoryId))
    if (added.length > 0) {
      await this.db.insertsIn(session, MAPPING).values(added.map((categoryId) => ({ deviceId, categoryId })))
      changed += added.length
    }
    return changed
  }

  /**
   * 设备 → 产品的归属边（`iot_write_device_product_link()` 的翻译，**不用视图**）。
   *
   * 三条副作用逐条照 PG 的 `INSTEAD OF` 触发器：
   *
   * 1. 取设备的 `iot_node`（不存在则抛 —— 触发器用的也是 `STRICT`）；
   * 2. 取产品的 `iot_node`（**要求 `archived = false`**；已归档的产品挂不上）；
   * 3. `delete` 设备的旧 `PRODUCT` 边 → `insert` 新边。
   *
   * 第 3 步先删后插是必须的：`uk_iot_single_target(from_node_id, relation)`
   * 让同一设备只能有一条 `PRODUCT` 边。
   *
   * **`productId: null` 表示「不设产品」**（导入模板里 `*所属产品` 是必填，所以
   * 实际走不到；保留这条分支是为了 `updateSupport` 的 UPDATE 路径能显式解绑）。
   *
   * 回**被写的边数**（删 + 插）：Jimmer 的 `AssociatedSaveMode.MERGE` 把两类行都
   * 计入 `totalAffectedRowCount`，而导入的返回值就是那个和（见 `deviceRowSink`）。
   */
  private async linkProduct(
    session: OrmSession,
    deviceId: string,
    productId: string | null,
    tenantId: string | null,
  ): Promise<number> {
    const deviceNode = await this.nodeOfSource(session, 'iot_device', deviceId, tenantId)
    if (deviceNode === undefined) {
      throw platformError('validation', `设备节点不存在：${deviceId}`)
    }
    if (productId !== null) {
      const productNode = await this.nodeOfSource(session, 'iot_product', productId, tenantId)
      if (productNode === undefined) {
        throw platformError('validation', `产品节点不存在：${productId}`)
      }
    }
    // 旧边（不论目标是谁）先删 —— `delete from base_node_relation where from_node_id = ? and relation = 'PRODUCT'`。
    const removed = namedResultOf(await session.sql.rawSql(
      `delete from base_node_relation where from_node_id = ${this.placeholder(1)} and relation = 'PRODUCT'`,
      [deviceNode.id],
    ))
    // `DbQueryResult` 只承诺 `rowCount`（两种驱动都有），`affected` 是 pg 特有的。
    let changed = Number(removed.rowCount ?? 0) || 0
    if (productId === null) return changed
    const productNode = await this.nodeOfSource(session, 'iot_product', productId, tenantId)
    if (productNode === undefined) return changed
    await this.db.insertsIn(session, RELATION).values([{
      id: legacyIdGenerator.next(),
      createTime: currentTimestamp(),
      graphId: null,
      graphVersion: 1,
      fromNodeId: deviceNode.id,
      toNodeId: productNode.id,
      relation: 'PRODUCT',
      slot: '',
      sort: 0,
    }])
    changed += 1
    // 图节点登记与租户继承：`iot_node.tenant_id` 为 NULL 时补上当前租户
    // （`AssemblyWriteService` 首次保存时同一个动作，Kotlin `Writer :52`）。
    // 这一句是 `update`（不是 insert/delete 的关联边），Jimmer 不计入受影响行数。
    if (tenantId !== null) {
      namedResultOf(await session.sql.rawSql(
        `update iot_node set tenant_id = ${this.placeholder(1)} where id = ${this.placeholder(2)}`
        + ' and tenant_id is null',
        [String(tenantId), deviceNode.id],
      ))
    }
    return changed
  }

  /**
   * 一个占位符，风格由**连接**决定（PG `$1` / sql.js `?`）。
   *
   * `namedResultOf(await session.sql.rawSql())` 不替调用方改写占位符（见 `OrmSession.query` 的契约），所以每一条
   * 裸 SQL 都得自己按连接的 `placeholder` 拼。手写 `?` 在 sql.js 上是对的，在 PG 上
   * 直接 `syntax error at or near "and"` —— 本文件那四条裸 SQL 原来全都手写了 `?`。
   */
  private placeholder(index: number): string {
    return placeholderOf(this.db.connection().placeholder, index)
  }

  /**
   * `iot_node` 按 `(source_type, source_id)` 取一行（视图 `iot_device_product_link` 的 join 键）。
   *
   * `iot_node.tenant_id` 是图上的租户事实。请求带租户时只接受该租户的节点，
   * 防止已存在的跨租户 `source_id` 命中后误删对方的 `PRODUCT` 边。迁移前的共享
   * 节点（`tenant_id IS NULL`）仍按可见语义接受，并由调用方在写边时完成归属。
   */
  private async nodeOfSource(
    session: OrmSession,
    sourceType: string,
    sourceId: string,
    tenantId: string | null,
  ): Promise<{ readonly id: string } | undefined> {
    const rows = (await this.db.selectsIn<{
      id: unknown
      sourceType: unknown
      sourceId: unknown
      tenantId: unknown
    }>(
      session, NODE, ['id', 'sourceType', 'sourceId', 'tenantId'],
    ).whereIn('sourceId', [sourceId]))
      .filter((row) => row.sourceType === sourceType)
      .filter((row) => tenantId === null
        || row.tenantId === null
        || String(row.tenantId) === String(tenantId))
    const row = rows[0]
    return row === undefined ? undefined : { id: String(row.id) }
  }

  /**
   * `iot_assembly_state` 的 revision +1（`iot_write_device_product_link()` 的第四步）。
   *
   * `AssemblyWriteService` 用 `(owner_id, revision)` 做乐观锁，而 `enabled` 会被
   * **强制置 false**（Kotlin `UPDATE ... enabled=false`）—— 换了产品之后旧的采集
   * 配置必然失效，所以这不是「顺手重置」而是安全语义。
   */
  private async bumpAssemblyState(
    session: OrmSession,
    deviceId: string,
    tenantId: string | null,
  ): Promise<void> {
    const node = await this.nodeOfSource(session, 'iot_device', deviceId, tenantId)
    if (node === undefined) return
    const existing = namedResultOf<{ revision?: unknown }>(await session.sql.rawSql(
      `select CAST(revision AS TEXT) AS revision from iot_assembly_state where owner_id = ${this.placeholder(1)}`,
      [node.id],
    ))
    if (existing.rows.length === 0) {
      namedResultOf(await session.sql.rawSql(
        `insert into iot_assembly_state(owner_id, revision, enabled)`
        + ` values (${this.placeholder(1)}, ${this.placeholder(2)}, ${this.placeholder(3)})`,
        [node.id, 1, false],
      ))
      return
    }
    const currentRevision = BigInt(textOf(existing.rows[0]?.revision) ?? '0')
    const nextRevision = (currentRevision + 1n).toString()
    namedResultOf(await session.sql.rawSql(
      `update iot_assembly_state set revision = ${this.placeholder(1)}, enabled = false`
      + ` where owner_id = ${this.placeholder(2)}`,
      [nextRevision, node.id],
    ))
  }

  /**
   * 导入完成通知（`IotDeviceImportCompletionPublisherImpl.publish`）。
   *
   * 写一条 `system_user_message`（`type='notice'`），四列由通知携带：
   * `title` / `content` / `params` / 两列审计 id。`sourceId` 与 `urgentStatus`
   * 是显式 `null`（Kotlin 的 default 是 `null`，这里照写）。
   *
   * **`operatorUserId` 为空时 JVM 抛 `AuthorizationException`** —— 导入是写操作，
   * 没有主体根本进不来，所以这里只做「有就发」的简化：无主体直接跳过（不会发生）。
   *
   * ## 三列必须显式写，否则整条导入 500
   *
   * `system_user_message` 在两条方言链上都是
   * `read_status NOT NULL`（无列缺省）、`type NOT NULL`、`user_id NOT NULL`，
   * 而 `system_user_message` **没有** `deleted` 列（实体 `UserMessage` 也没声明它
   * —— 那一族只有 `BASE_AUDIT + TENANT`，不是 `BASE_DELETED`）。所以：
   *
   * - `readStatus` 恒 `false`（新消息未读）；
   * - `userId` 是**接收人**，取操作人自己（通知是发给「发起导入的这个人」的）；
   * - 千万不要顺手写 `deleted: 0`：`inserts()` 会当场报
   *   `模型 UserMessage 没有属性 "deleted"`，而错的是通知而不是导入本身。
   */
  private async publishDeviceImportNotice(
    tenantId: string | null,
    userId: string | null,
    importedDeviceCount: number,
    updateSupport: boolean,
  ): Promise<void> {
    if (userId === null) return
    const notice = deviceImportNotification(importedDeviceCount, updateSupport)
    const now = currentTimestamp()
    await this.db.inserts(USER_MESSAGE).values([{
      id: legacyIdGenerator.next(),
      createTime: now,
      updateTime: now,
      creator: userId,
      updater: userId,
      readStatus: false,
      userId,
      type: 'notice',
      title: notice.title,
      content: notice.content,
      params: JSON.stringify(notice.params),
      ...(tenantId === null ? {} : { tenantId: String(tenantId) }),
    }])
  }

  // ---------------------------------------------------------------- 目录与字典

  private async loadDeviceCatalog(tenantId: string | null): Promise<DeviceCatalog> {
    // 分类是 `BaseNode`（无 `tenant_id` 列），所以这一条**不带租户判据** —— 与 JVM
    // 的 `TenantFilter` 一致：那是 `KShardingFilter<BaseTenant>`，`IotDeviceCategory`
    // 根本不实现 `BaseTenant`，谓词加不上去。
    const categories = await this.db.queries<CategoryRow>(DEVICE_CATEGORY, ['id', 'name']).list({})
    const categoriesByPath = new Map<string, CategoryRow[]>()
    for (const category of categories) {
      const path = normalizeDeviceImportCategoryPath(category.name ?? '')
      categoriesByPath.set(path, [...(categoriesByPath.get(path) ?? []), category])
    }
    // 只取协议类型 ∈ {4,5} 的产品（`where(table.productProtocol.protocolType valueIn …)`）。
    // 产品是 `BaseTenant`：JVM 的 `TenantFilter` 会自动给这条查询补
    // `tenant_id = <visit tenant>`，所以下拉里只可能出现当前租户的产品。
    const products = await this.importableProducts(tenantId)
    const productsByName = new Map<string, ProductRow[]>()
    for (const product of products) {
      const name = (product.name ?? '').trim()
      if (name.length === 0) continue
      productsByName.set(name, [...(productsByName.get(name) ?? []), product])
    }
    return { categoriesByPath, productsByName }
  }

  /**
   * 「可导入的产品」= 其 `protocol` 的 `protocolType ∈ {4,5}`。
   *
   * 判据是 `iot_product.protocol_id`（**默认协议那一列**），取它的 `protocol_type`,
   * 只留 `∈ {4,5}`（Modbus TCP / S7）。
   *
   * ## 早先这里是错的：走的是关联表，不是这一列
   *
   * 本文件早先写「走关联 `iot_product_protocol`」并给了两条理由，两条都站不住：
   *
   * | 当时的说法 | 事实 |
   * | --- | --- |
   * | JVM 的 `productProtocol` 是 `@ManyToMany` | Kotlin 里 `IotProduct.protocol` 是 `@ManyToOne`（`@JoinColumn(name = "protocol_id")`），`protocols` 才是 `@ManyToMany`；`IotDeviceExcelImpl` 里 `import … product.generated.entity.protocol as productProtocol` 是**给 `protocol` 起的别名**，取的正是那一列 |
   * | `protocol_id` 与关联边不一致 | 正因为不一致，两者的结果**不同**才必须逐字照抄 JVM —— 实测可导入产品：`protocol_id` 口径 3 条（`演示 Modbus 电力采集产品` / `演示 S7 电力采集产品` / `r368S7P`），关联表口径 1 条（`r359proto3`） |
   *
   * 症状是设备导入模板的「所属产品」下拉只有一个值，且是**错的那一个**：
   *
   * ```
   * GET /iot/device/get-import-template   _import_options col2
   *   JVM → ["r368S7P"]
   *   TS  → ["r359proto3"]        ← 修前
   * ```
   *
   * ## 形状：一次 `oneOf` 读协议就够
   *
   * 产品行里本来就有 `protocolId`（`PRODUCT_PROPERTIES` 声明过那一列），所以不必
   * 再去读边表：先取全部未删除产品，收集它们的 `protocolId`，一次 `oneOf` 拿到
   * 各协议的 `protocolType`，最后在 JS 里按 `∈ {4,5}` 过滤。两次往返，与原来相同。
   *
   * `protocolId` 为 `null` 的产品**不进入**候选（Kotlin 那边 `product.protocol`
   * 为空时 `checkNotNull(protocol.protocolType)` 会抛，但那条查询 `where` 已经把
   * 空协议的产品筛掉了，所以到不了那一句）。
   */
  private async importableProducts(tenantId: string | null): Promise<readonly ProductRow[]> {
    const products = await this.db.queries<ProductRow>(PRODUCT, ['id', 'name', 'model', 'protocolId']).list({
      filters: [
        NOT_DELETED,
        ...(tenantId === null ? [] : [{ kind: 'equals' as const, property: 'tenantId', value: String(tenantId) }]),
      ],
    })
    if (products.length === 0) return []
    const protocolIds = [...new Set(
      products
        .map((product) => textOf(product.protocolId))
        .filter((id): id is string => id !== null && id.length > 0),
    )]
    if (protocolIds.length === 0) return []
    const protocols = await this.db.queries<{ id: unknown; protocolType: unknown }>(
      PROTOCOL, ['id', 'protocolType'],
    ).list({ filters: [{ kind: 'oneOf', property: 'id', value: protocolIds }] })
    const protocolTypeById = new Map(protocols.map((row) => [String(row.id), Number(row.protocolType)]))

    return products.flatMap((product): ProductRow[] => {
      const protocolId = textOf(product.protocolId)
      if (protocolId === null) return []
      const type = protocolTypeById.get(protocolId)
      if (type !== MODBUS_PROTOCOL_TYPE && type !== S7_PROTOCOL_TYPE) return []
      return [{ ...product, protocolType: type }]
    })
  }

  /**
   * 字典快照：只查**契约/模板点名的**字典码。
   *
   * 条件与 `CrudExcelDictionaryImpl` 逐字一致：`dictType in codes AND status = 1
   * ORDER BY dictType asc, sort asc, id asc`。注意**不过滤 `deleted`** —— 那是
   * Kotlin 侧的现状（与读侧的 `deleted = 0` 不同，两处各自成立）。
   */
  private async dictionarySnapshot(codes: readonly string[]): Promise<ExcelDictionarySnapshot> {
    const rows = await this.db
      .queries<{ dictType: unknown; value: unknown; label: unknown }>(DICT_DATA, ['dictType', 'value', 'label'])
      .list({
        filters: [
          { kind: 'oneOf', property: 'dictType', value: [...codes] },
          { kind: 'equals', property: 'status', value: 1 },
        ],
        orders: [
          { property: 'dictType', direction: 'asc' },
          { property: 'sort', direction: 'asc' },
          { property: 'id', direction: 'asc' },
        ],
      })
    const options: Record<string, readonly DictionaryOption[]> = {}
    for (const code of codes) options[code] = []
    for (const row of rows) {
      const code = String(row.dictType)
      options[code] = [...(options[code] ?? []), { value: String(row.value), label: String(row.label) }]
    }
    return new ExcelDictionarySnapshot(options)
  }

  // ---------------------------------------------------------------- 写库工具

  private async saveOn(
    session: OrmSession,
    model: string,
    values: Record<string, unknown>,
    mode: 'INSERT' | 'UPDATE',
  ): Promise<number> {
    const result = await saveModelOnSession(this.db, session)(
      this.db.modelNamed(model),
      clean(values),
      { root: mode },
    )
    return result.affected.$total
  }

  /** 契约缺失是部署事故（迁移没跑或模型没启用 Excel），抛 500 而不是 400。 */
  private async requireExcelSpec(modelCode: string): Promise<NonNullable<ReturnType<typeof excelSpecOf>>> {
    const contract = await this.contracts.requireModel(modelCode)
    const spec = excelSpecOf(contract.route)
    if (spec === null) {
      throw new Error(`Excel 能力未在契约中启用：MODEL:${modelCode}`)
    }
    return spec
  }
}

// ------------------------------------------------------------------ 导入行形状

/** 一行解析后的设备（`IotDevice` draft 的最小形状）。 */
interface ImportedDevice {
  /** 有值 = UPDATE 那条路（`updateSupport` 命中已有编码时）。 */
  readonly id?: string
  readonly name: string
  readonly deviceKey: string
  readonly status: number
  readonly keepaliveTime: number
  readonly address: string | null
  readonly installDate: string | null
  readonly categoryId: string
  readonly productId: string
  readonly config: Record<string, unknown>
  readonly userId: string | null
}

/**
 * 一行导入设备 → 落库列（`toDevice` 的赋值清单）。
 *
 * 列白名单是 `DEVICE_IMPORT_SCALARS`；`config` 是 JSONB，两种方言都写**原文**
 * （PG 的 `jsonb` 列收字符串会自己 parse，SQLite 收 TEXT）。
 *
 * ## 审计列必须**显式**给
 *
 * Kotlin 侧 `createTime` / `deleted` 由 Jimmer 的 `BaseCreateTime` / `BaseDeleted`
 * 草稿语义自动填，`toDevice()` 一个字都不写；TS 侧没有那一层，而
 * `iot_device.create_time` 在**两条方言链上都是 `NOT NULL` 且无列缺省**
 * （`V20260927_010000`）。漏写的症状是 SQLite 上每一条设备导入都
 * `NOT NULL constraint failed: iot_device.create_time`（PG 上同样会炸，
 * 只是 PG 的报错文案里带表名，更容易认出来）。
 *
 * 新建时写入当前租户，已有行只更新导入字段而不改变归属；这样同租户的
 * `device_key` 能被下一次导入找到，跨租户的同键记录则不会命中。
 */
function deviceValues(
  device: ImportedDevice,
  userId: string | null,
  insertTenantId: string | null,
): Record<string, unknown> {
  const now = currentTimestamp()
  return {
    createTime: now,
    updateTime: now,
    deleted: 0,
    ...(insertTenantId === null ? {} : { tenantId: String(insertTenantId) }),
    ...(device.name.length === 0 ? {} : { name: device.name }),
    deviceKey: device.deviceKey,
    status: device.status,
    keepaliveTime: device.keepaliveTime,
    address: device.address,
    installDate: device.installDate,
    config: JSON.stringify(device.config),
    ...(userId === null ? {} : { updater: userId }),
    ...(device.id === undefined && userId !== null ? { creator: userId } : {}),
  }
}

/**
 * 一行导入产品 → 落库列。
 *
 * 七个标量全写（含 `null`）：`INSERT_ONLY` 与 `UPDATE` 两条路共用同一份值，
 * 于是「导出再导入」是幂等的。审计列与租户由调用方补。
 */
function productImportValues(
  row: ExcelRecord,
  userId: string | null,
  tenantId: string | null,
): Record<string, unknown> {
  const values: Record<string, unknown> = {
    createTime: currentTimestamp(),
    updateTime: currentTimestamp(),
    deleted: 0,
    nodeType: 'PRODUCT',
    ...(userId === null ? {} : { updater: userId, creator: userId }),
    ...(tenantId === null ? {} : { tenantId: String(tenantId) }),
  }
  for (const column of PRODUCT_IMPORT_COLUMNS) {
    if (!Object.hasOwn(row, column)) continue
    const text = nullableTextOf(row[column])
    // `description` 导出时去掉了尾「。」，导入**不补**（JVM 就这样）。
    values[column] = text
  }
  return values
}

/** 设备的读列（导出行来源要的那 6 个标量）。 */
function deviceReadProperties(): readonly string[] {
  return ['id', ...DEVICE_IMPORT_SCALARS]
}

/** 产品的读列（导出行来源要的那 7 个标量）。 */
function productReadProperties(): readonly string[] {
  return ['id', ...PRODUCT_IMPORT_COLUMNS]
}

// ------------------------------------------------------------------ 判据工具

/** 设备编码查重：大小写不敏感，返回 `lowercase()` 之后的**第一个**重复值。 */
function firstDuplicateDeviceKey(rows: readonly ExcelRecord[]): string | null {
  const counts = new Map<string, number>()
  for (const row of rows) {
    const key = requiredCell(row, DEVICE_KEY_TITLE).toLowerCase()
    const count = (counts.get(key) ?? 0) + 1
    if (count > 1) return key
    counts.set(key, count)
  }
  return null
}

/**
 * 设备分类的路径规范化（`normalizeDeviceImportCategoryPath`）。
 *
 * 去掉**所有空白**、把 `/ - ， , .` 五种分隔符统一成 `/`、丢空段。
 * `配电设备 / 开关柜` 与 `配电设备-开关柜` 于是指向同一个分类 —— 这是模板
 * 「路径」列的设计意图，也是唯一被允许的模糊匹配。
 */
export function normalizeDeviceImportCategoryPath(source: string): string {
  return source
    .replace(/\s+/g, '')
    .split(/[/\-，,.]/)
    .filter((segment) => segment.length > 0)
    .join('/')
}

/** 分类查找：规范化后**必须唯一命中**，否则报「不存在或路径不唯一」。 */
function requireCategory(catalog: DeviceCatalog, path: string, rowNumber: number): CategoryRow {
  const normalized = normalizeDeviceImportCategoryPath(path)
  const matches = catalog.categoriesByPath.get(normalized) ?? []
  const category = matches.length === 1 ? matches[0] : undefined
  if (category === undefined) {
    throw new ExcelValidationError(`Excel第${rowNumber}行：设备类型不存在或路径不唯一：${path}`)
  }
  return category
}

/** 产品查找：按**trim 后**的名称**唯一命中**（`productsByName` 已按 trim 名分组）。 */
function requireProduct(catalog: DeviceCatalog, name: string, rowNumber: number): ProductRow {
  const matches = catalog.productsByName.get(name.trim()) ?? []
  const product = matches.length === 1 ? matches[0] : undefined
  if (product === undefined) {
    throw new ExcelValidationError(`Excel第${rowNumber}行：所属产品不存在或名称不唯一：${name}`)
  }
  return product
}

/**
 * 字典值归一（`IotDeviceExcelCatalog.dictionaryValue`）。
 *
 * 三种输入：已经是 value → 原样；label 命中唯一的 value → 换成 value；
 * 什么都没命中 → **原样**（由调用方决定「不是有效字典值」还是「不是整数」）。
 * label 命中多条时 JVM 报 `Excel 列 <title> 的字典标签 '<value>' 对应多个值`。
 */
function dictionaryValueOf(
  dictionary: ExcelDictionarySnapshot,
  code: string,
  rawValue: string,
  title: string,
): string {
  const value = rawValue.trim()
  const options = dictionary.optionsOf(code)
  if (options.some((option) => option.value === value)) return value
  const matches = options.filter((option) => option.label === value)
  if (matches.length > 1) {
    throw new ExcelValidationError(`Excel 列 ${title} 的字典标签 '${value}' 对应多个值`)
  }
  return matches[0]?.value ?? value
}

/**
 * 安装日期（`String.toImportDate`）：先试 `yyyy-MM-dd`，再试 `yyyy/M/d`，
 * 两条都不成立才报 `安装日期 格式错误`。
 *
 * 输出统一成 `yyyy-MM-dd`（落 `date` 列时两种方言都接受这个形状；PG 的 `date`
 * 会按服务器时区解释，而 `2026-07-28` 在两种时区下都是同一天）。
 */
function parseImportDate(source: string, rowNumber: number): string {
  const trimmed = source.trim()
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed) && isRealDate(trimmed)) return trimmed
  const slash = /^(\d{4})\/(\d{1,2})\/(\d{1,2})$/.exec(trimmed)
  if (slash !== null) {
    const [, year, month, day] = slash
    const normalized = `${year}-${month!.padStart(2, '0')}-${day!.padStart(2, '0')}`
    if (isRealDate(normalized)) return normalized
  }
  throw new ExcelValidationError(`Excel第${rowNumber}行：${INSTALL_DATE_TITLE} 格式错误`)
}

/** `LocalDate` 的合法性：`2026-02-30` 与 `2026-13-01` 都非法。 */
function isRealDate(value: string): boolean {
  const [year, month, day] = value.split('-').map((part) => Number.parseInt(part, 10))
  if (year === undefined || month === undefined || day === undefined) return false
  if (month < 1 || month > 12 || day < 1) return false
  const date = new Date(Date.UTC(year, month - 1, day))
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day
}

/**
 * 一行设备的 `config`（`buildImportedDeviceConfig`）。
 *
 * 两种协议各自**只认自己的列**，另一族的列**必须为空**（非空是 400，
 * 文案 `S7 产品不能填写从站ID（当前值：7）`）。端口区间 `1..65535`；
 * 从站 ID 与起始地址的区间取 `@zjarlin/plc4x-ts/shared` 里的
 * `MODBUS_MBAP_STATION_RANGE` / `MODBUS_ADDRESS_LIMITS`（协议事实只有一份）。
 *
 * `plcType` 走 `iot_s7_plc_type` 的字典归一（value 命中原样，label 命中换 value，
 * 都没命中**原样** —— 于是自定义机型也能导进来，与 JVM 一致）。
 */
function buildImportedDeviceConfig(
  rowNumber: number,
  protocolType: number | undefined,
  row: ExcelRecord,
  dictionary: ExcelDictionarySnapshot,
): Record<string, unknown> {
  if (protocolType === MODBUS_PROTOCOL_TYPE) {
    requireBlankProtocolValue(rowNumber, row, PLC_TYPE_TITLE, 'Modbus')
    return {
      modbus: {
        host: requiredCellWithRow(row, CONNECTION_ADDRESS_TITLE, rowNumber),
        port: optionalIntegerOf(row, PORT_TITLE, rowNumber, 1, 65535),
        // 区间来自 plc4x-ts（`MODBUS_MBAP_STATION_RANGE` / `MODBUS_ADDRESS_LIMITS`）：
        // 设备导入的是 Modbus **TCP** 机型，unit id 是一整字节，地址空间是一整字。
        // 这里再写一份 `0..255` 的话，库放宽/收紧时导入会把「配了就采不到」的库照收进来，
        // 而症状要等到现场点表跑起来才出现。
        unitId: optionalIntegerOf(
          row,
          MODBUS_UNIT_ID_TITLE,
          rowNumber,
          MODBUS_MBAP_STATION_RANGE.min,
          MODBUS_MBAP_STATION_RANGE.max,
        ),
        baseAddress: optionalIntegerOf(
          row,
          MODBUS_BASE_ADDRESS_TITLE,
          rowNumber,
          0,
          MODBUS_ADDRESS_LIMITS.maxOffset,
        ),
      },
      s7: null,
    }
  }
  if (protocolType === S7_PROTOCOL_TYPE) {
    requireBlankProtocolValue(rowNumber, row, MODBUS_UNIT_ID_TITLE, 'S7')
    requireBlankProtocolValue(rowNumber, row, MODBUS_BASE_ADDRESS_TITLE, 'S7')
    const plcType = optionalCell(row, PLC_TYPE_TITLE)
    return {
      modbus: null,
      s7: {
        ip: requiredCellWithRow(row, CONNECTION_ADDRESS_TITLE, rowNumber),
        port: optionalIntegerOf(row, PORT_TITLE, rowNumber, 1, 65535),
        plcType: plcType === null ? null : dictionaryValueOf(dictionary, S7_PLC_TYPE_DICT, plcType, PLC_TYPE_TITLE),
      },
    }
  }
  throw new ExcelValidationError(`Excel第${rowNumber}行：所属产品协议不是S7或Modbus`)
}

function requireBlankProtocolValue(
  rowNumber: number,
  row: ExcelRecord,
  title: string,
  protocol: string,
): void {
  const value = optionalCell(row, title)
  if (value === null) return
  throw new ExcelValidationError(`Excel第${rowNumber}行：${protocol} 产品不能填写${title}（当前值：${value}）`)
}

/** `optionalInteger`：缺省 → `null`；非整数或越界 → 400（文案带区间）。 */
function optionalIntegerOf(
  row: ExcelRecord,
  title: string,
  rowNumber: number,
  min: number,
  max: number,
): string | null {
  const raw = optionalCell(row, title)
  if (raw === null) return null
  const value = Number.parseInt(raw, 10)
  if (!Number.isFinite(value) || String(value) !== raw.trim()) {
    throw new ExcelValidationError(`Excel第${rowNumber}行：${title}'${raw}'不是合法整数`)
  }
  if (value < min || value > max) {
    throw new ExcelValidationError(`Excel第${rowNumber}行：${title} 必须在 ${min}~${max} 之间`)
  }
  return String(value)
}

/** 必填单元格（`Map<String, String>.required`）：trim 后为空即 400。 */
function requiredCell(row: ExcelRecord, title: string): string {
  const value = optionalCell(row, title)
  if (value === null) {
    // 平台层已经把「缺必填」拦成 `Excel 第N行必填字段不能为空：<标题>`，
    // 走不到这里；保留兜底是为了「表头在但空格子」那条（平台层也拦了，双保险）。
    throw new ExcelValidationError(`Excel 必填字段不能为空：${title}`)
  }
  return value
}

function requiredCellWithRow(row: ExcelRecord, title: string, rowNumber: number): string {
  const value = optionalCell(row, title)
  if (value === null) {
    throw new ExcelValidationError(`Excel第${rowNumber}行：${title}不能为空`)
  }
  return value
}

/** 可空单元格：缺省 / 空串 → `null`；否则 trim 后的文本。 */
function optionalCell(row: ExcelRecord, title: string): string | null {
  const raw = row[title]
  if (raw === undefined || raw === null) return null
  const text = String(raw).trim()
  return text.length === 0 ? null : text
}

// ------------------------------------------------------------------ 杂项工具

/** 模板/导出的下拉列：先字典、再目录（两个来源互斥，`column` 上只有一个非 null）。 */
function catalogOptionsOf(
  catalog: 'category' | 'product' | null,
  deviceCatalog: DeviceCatalog,
): readonly string[] {
  if (catalog === 'category') {
    return [...deviceCatalog.categoriesByPath.keys()].filter((path) => path.length > 0).sort()
  }
  if (catalog === 'product') {
    return [...deviceCatalog.productsByName.keys()].sort()
  }
  return []
}

/** 设备导入完成通知的文案（`IotDeviceImportCompletedNotification.title/content/params`）。 */
export function deviceImportNotification(
  importedDeviceCount: number,
  updateSupport: boolean,
): { readonly title: string; readonly content: string; readonly params: Readonly<Record<string, string>> } {
  return {
    title: '设备导入完成',
    content: `设备导入成功，共处理 ${importedDeviceCount} 台设备`
      + (updateSupport ? '，已允许更新已有设备' : '') + '。',
    params: { importedDeviceCount: String(importedDeviceCount), updateSupport: String(updateSupport) },
  }
}

/**
 * 当前主体的 id（`CallContext.userId` 的翻译）。
 *
 * `tgm-ext` 的审计列是 BIGINT，而 `save` 收的是字符串（19 位不丢精度）；
 * `userIdOf()` 给的是 `number | null`，这里转成十进制字符串。
 */
function userIdTextOf(context: HttpContext): string | null {
  const id = userIdOf(context)
  return id === null || id === undefined ? null : String(id)
}

/** 单元格 → 文本：`null` / `undefined` → `null`，其余 `String()`（口径见 `@zjarlin/scalar-kit` 的 `optionalText`）。 */
const textOf = optionalText

/** 单元格 → 可空文本（trim 后空串 → `null`）。 */
function nullableTextOf(value: unknown): string | null {
  const text = textOf(value)
  if (text === null) return null
  const trimmed = text.trim()
  return trimmed.length === 0 ? null : trimmed
}

/** 去掉值为 `undefined` 的键（`saveOn` 的入参要「显式给 null、不给 undefined」）。 */
function clean(values: Record<string, unknown>): Record<string, unknown> {
  return Object.fromEntries(Object.entries(values).filter(([, value]) => value !== undefined))
}
