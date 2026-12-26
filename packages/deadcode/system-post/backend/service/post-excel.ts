/**
 * `/system/post` 的 Excel 三端点（`export-excel` / `get-import-template` / `import`）。
 *
 * ## 为什么这个包只有三个方法
 *
 * 全部**通用**判据（模板列取 `importColumns`、必填表头、字典归一、类型强转、容器编码）都在
 * `@zjarlin/system-api/backend` 的 `excel/` 里 —— 那是平台能力，服务任何低代码模型。
 * 本文件只做三件「岗位特有」的事：
 *
 * 1. **导出走自定义投影**（契约 `MODEL:post.excel.customExport = true`）：
 *    Kotlin 的 `PostExcelExportImpl` 把 state 翻成字典 label、只给四列
 *    （`code` / `name` / `sort` / `status`），而模板是五列（多 `remark`）。
 *    这条不对齐会让「导出的文件直接再导入」丢掉 `remark` —— JVM 上就是这样。
 * 2. **导入的写入语义**：`importRows` 逐行 `INSERT_ONLY`（`updateSupport = false`）
 *    或 `UPSERT`（`true`）。JVM 的 `true` 分支 500（`SaveException$NeitherIdNorKey`，
 *    Jimmer 缺 `@Key`）—— 本文件按**意图**实现：按 `code` 判「已有行」，
 *    命中就 PATCH，否则 INSERT。台账已记这处有意偏离。
 * 3. **契约的取法**：`MODEL:post` 走 `LowcodeContractResolver`（进程级缓存），
 *    与写侧共用同一个来源，不另建一条读库路径。
 *
 * ## 导入的 CREATE 校验
 *
 * Kotlin `importRows` 在 `INSERT_ONLY` 分支上做 `keyUniqueValidator.validate` +
 * `mutationSpi.beforeCreate`（= `LowcodeRuntimeValidator.validateModel(code, CREATE, …)`）。
 * 也就是**与 `POST /create` 同一套必填判据**。这里复用写侧的
 * {@link PostWriteService.importRows}（它内部就走同一条 `validate`），
 * 于是「Excel 导入的校验」与「表单提交的校验」结构上是同一份。
 */
import type { HttpContext } from '@zjarlin/platform-http-contract/shared'
import { inject, Single } from '@zjarlin/cordis-ext/backend'
import { GRM_DB } from '@zjarlin/tgm-ext/backend'
import {
  excelSpecOf,
  ExcelDictionarySnapshot,
  ExcelValidationError,
  exportExcel,
  grmContractSource,
  importExcel,
  importTemplate,
  LowcodeContractResolver,
  planOf,
  type DictionaryOption,
  type ExcelColumnSpec,
  type ExcelFile,
  type ExcelRowSink,
  type ExcelRowSource,
  type SheetCell,
} from '@zjarlin/system-api/backend'

import type { PostConditions, PostDbConnection } from './post-read.ts'
import { PostReadService } from './post-read.ts'
import { PostWriteService } from './post-write.ts'
import type { PostView } from '../model/post-model.ts'

/** `MODEL:post` 的契约键后半段（与写侧同一个常量值）。 */
const POST_MODEL_CODE = 'post'

/** `common_status`：岗位唯一的字典列。 */
const COMMON_STATUS_DICT = 'common_status'

/** 字典表的模型名（`db.modelNamed()` 的口径）。 */
const DICT_DATA_MODEL = 'DictData'

/**
 * 岗位的 Excel 能力。
 *
 * 三个方法分别对应三个端点，没有共享状态 —— `ExcelDictionarySnapshot` 是**每趟请求**
 * 现查的（字典可以在运行期改，缓存会让「改了字典但导出还是旧文案」）。
 */
@Single()
export class PostExcelService {
  /** 契约解析器：与写侧同一条来源（`grmContractSource`），但**各自一个实例**。 */
  private readonly contracts: LowcodeContractResolver

  constructor(
    @inject(GRM_DB) private readonly db: PostDbConnection,
    @inject(PostReadService) private readonly read: PostReadService,
    @inject(PostWriteService) private readonly write: PostWriteService,
  ) {
    this.contracts = new LowcodeContractResolver(grmContractSource(db))
  }

  /** `GET /system/post/get-import-template`：五列模板（**只有** `importColumns`，见 `planOf()`）。 */
  async importTemplate(): Promise<ExcelFile> {
    const { spec, plan } = await this.plan()
    return importTemplate(spec, plan)
  }

  /** `GET /system/post/export-excel`：四列数据（`customExport` 的投影）。 */
  async export(conditions: PostConditions): Promise<ExcelFile> {
    const { spec, plan, dictionary } = await this.plan()
    return exportExcel(spec, plan, {
      conditions,
      dictionary,
      rows: this.rowSource(),
      projectRow: (row) => this.projectRow(row as unknown as PostView),
    })
  }

  /** `POST /system/post/import`：返回受影响行数（裸数字）。 */
  async import(bytes: Uint8Array, updateSupport: boolean): Promise<number> {
    const { spec, dictionary } = await this.plan()
    return importExcel(spec, {
      bytes,
      updateSupport,
      dictionary,
      sink: this.rowSink(),
    })
  }

  /**
   * `PostExcelExportImpl.toPostExportRow` 的翻译。
   *
   * 四列、顺序与契约 `exportColumns` 一致。`status` 用字典 label；查不到时**回原值**
   * （Kotlin `statusOptions[status.toString()]?.label ?: status`）—— 于是「字典里没有
   * 99」导出成 `99` 而不是空单元格。
   */
  private projectRow(row: PostView): readonly SheetCell[] {
    return [row.code, row.name ?? null, row.sort ?? null, row.status_dictText || row.status]
  }

  /** 导出与模板都要的行来源（`operations.page(1, -1, conditions).list`）。 */
  private rowSource(): ExcelRowSource {
    return {
      list: async (conditions) => {
        const page = await this.read.findPage(1, -1, conditions as PostConditions)
        // `PostView` 是**封闭接口**（没有索引签名），而 `ExcelRowSource` 要的是
        // 「属性名 → 值」的开放映射。形状一致、只是类型的宽窄，所以这里是一次有意的
        // 显式宽化而不是 `as any`：下面的 `projectRow` 仍然按 `PostView` 取值。
        return page.list as unknown as readonly Readonly<Record<string, unknown>>[]
      },
    }
  }

  /** 导入的行去处：逐行 INSERT 或「按 code 命中则 PATCH」。 */
  private rowSink(): ExcelRowSink {
    return {
      insert: async (rows, updateSupport) =>
        await this.write.importRows(rows as readonly Readonly<Record<string, unknown>>[], updateSupport),
    }
  }

  /** 契约 → `ExcelSpec` + 规划 + 字典快照。契约缺 `excel` 段是部署事故，抛 500。 */
  private async plan(): Promise<{
    readonly spec: NonNullable<ReturnType<typeof excelSpecOf>>
    readonly plan: ReturnType<typeof planOf>
    readonly dictionary: ExcelDictionarySnapshot
  }> {
    const contract = await this.contracts.requireModel(POST_MODEL_CODE)
    const spec = excelSpecOf(contract.route)
    if (spec === null) {
      // 与 `LowcodeContractResolver.requireModel` 的缺失分支同一处置：500，
      // 因为「契约里没有 excel 段」意味着迁移没跑或模型没启用 Excel。
      throw new Error(`Excel 能力未在契约中启用：MODEL:${POST_MODEL_CODE}`)
    }
    const dictionary = await this.dictionarySnapshot()
    return { spec, plan: planOf(spec, dictionary), dictionary }
  }

  /**
   * 字典快照：只查**契约里点名的**字典码（岗位只有 `common_status`）。
   *
   * 条件与 `CrudExcelDictionaryImpl` 逐字一致：`dictType in codes AND status = 1
   * ORDER BY dictType asc, sort asc, id asc` —— 注意**不过滤 `deleted`**，
   * 那是 Kotlin 侧的现状（与读侧的 `deleted = 0` 不同，两处各自成立）。
   */
  private async dictionarySnapshot(): Promise<ExcelDictionarySnapshot> {
    return new ExcelDictionarySnapshot(await this.dictionaryOptions())
  }

  private async dictionaryOptions(): Promise<Readonly<Record<string, readonly DictionaryOption[]>>> {
    const rows = await this.db
      .queries<{ dictType: unknown; value: unknown; label: unknown }>(DICT_DATA_MODEL, [
        'dictType', 'value', 'label',
      ])
      .list({
        filters: [
          { kind: 'equals', property: 'dictType', value: COMMON_STATUS_DICT },
          { kind: 'equals', property: 'status', value: 1 },
        ],
        orders: [
          { property: 'dictType', direction: 'asc' },
          { property: 'sort', direction: 'asc' },
          { property: 'id', direction: 'asc' },
        ],
      })
    return {
      [COMMON_STATUS_DICT]: rows.map((row) => ({
        value: String(row.value),
        label: String(row.label),
      })),
    }
  }
}

/** 导出列的属性名（只给用例与诊断用）。 */
export function postExportProperties(spec: { readonly exportColumns: readonly ExcelColumnSpec[] }): readonly string[] {
  return spec.exportColumns.map((column) => column.propertyName)
}

/** 导入的 `ExcelValidationError` 判定（路由层据此翻 400 而不是 500）。 */
export function isExcelValidationError(error: unknown): error is ExcelValidationError {
  return error instanceof ExcelValidationError
}

/** `import` 端点用不到 `HttpContext`，但 Controller 的注入签名要它占位（见 route 注释）。 */
export type PostExcelContext = HttpContext
