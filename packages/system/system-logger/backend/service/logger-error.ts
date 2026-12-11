/**
 * `PUT /infra/api-error-log/update-status` —— 四个日志模型里**唯一**的手写写端点。
 *
 * 与 `ApiErrorLogCommandsImpl`（`ApiErrorLogCommands.kt`）逐行对应：
 *
 * ```kotlin
 * val current = sqlClient.createQuery(ApiErrorLog::class) {
 *     where(table.id eq id)
 *     context.visitTenantId?.let { tenantId -> where(table.tenantId eq tenantId) }
 *     select(table)
 * }.execute().firstOrNull() ?: throw BusinessException(API_ERROR_LOG_NOT_FOUND, "API 错误日志不存在")
 * if (current.processStatus != INITIAL_PROCESS_STATUS) {
 *     throw BusinessException(API_ERROR_LOG_PROCESSED, "API 错误日志已处理")
 * }
 * … save { processStatus, processTime = now, processUser = userId, updater = userId, updateTime = now }
 * ```
 *
 * ## 两个业务码的实测（`/root/wt-probe/logger/l1.py` / `p5.py`）
 *
 * | 输入 | 结果 |
 * | --- | --- |
 * | `?id=1`（不存在） | `{"code":1001002000,"msg":"API 错误日志不存在"}`，HTTP 200 |
 * | 真实未处理 id + `processStatus=1` | `{"code":0,"data":true}`，库里 `process_status=1`、`process_time`/`process_user_id`/`updater` 都写了 |
 * | 同一个 id 再来一次 | `{"code":1001002001,"msg":"API 错误日志已处理"}` |
 * | 已处理的行 + `processStatus=7` | **也是** `1001002001` —— 先判「已处理」，不校验目标状态 |
 * | 缺 `processStatus` | 400 `请求参数 processStatus 不能为空`（Kotlin 侧 `val processStatus: Int by …` 非空） |
 * | `?id=abc` | 400 `请求参数 id 格式错误` |
 *
 * 其它三个模型**没有**这条端点：`PUT /system/operate-log/update-status`、
 * `/system/login-log/update-status`、`/infra/api-access-log/update-status` 在 JVM 上
 * 都是 404（`l1.py` 逐格实测）。
 */
import { visitTenantIdOf, userIdOf, type HttpContext } from '@zjarlin/platform-http-contract/shared'
import { inject, Single } from '@zjarlin/cordis-ext/backend'
import { GRM_DB } from '@zjarlin/tgm-ext/backend'
import { saveModelOnSession } from '@zjarlin/tgm-ext/backend'
import { businessError, currentTimestamp } from '@zjarlin/system-api/backend'
import {
  API_ERROR_LOG_MODEL,
  API_ERROR_LOG_NOT_FOUND,
  API_ERROR_LOG_PROCESSED,
  INITIAL_PROCESS_STATUS,
  type LoggerDbConnection,
} from '../contract.ts'

/**
 * `ApiErrorLogCommands` 的翻译。
 *
 * 「先取当前行、再按主键 UPDATE 一列」落在**同一个事务**里：两次调用之间的
 * 并发（两个人都点「已处理」）在 JVM 上是靠事务 + 行读判的，拆成两条独立语句
 * 会让第二次也读到 `0` 然后都成功。
 */
@Single()
export class ApiErrorLogCommandService {
  constructor(@inject(GRM_DB) private readonly db: LoggerDbConnection) {}

  /**
   * 把一行「未处理」的错误日志标成已处理。
   *
   * 返回 `true`（Controller 的 `call.respond(true)`）；失败走业务码错误，
   * **不是**抛平台错误 —— 前端按 `body.code` 分支（HTTP 恒 200）。
   */
  async updateProcessStatus(id: string, processStatus: number, context: HttpContext): Promise<boolean> {
    const tenantId = visitTenantIdOf(context)
    const userId = userIdOf(context)
    return await this.db.transaction(async (session) => {
      const rows = await this.db
        .queriesIn<{ id: unknown; processStatus: unknown }>(
          session,
          API_ERROR_LOG_MODEL,
          ['id', 'processStatus'],
        )
        .list({
          filters: [
            { kind: 'equals', property: 'id', value: id },
            // `deleted <> 1`：Jimmer 的 `@LogicalDeleted` 在 `createQuery` 上也生效，
            // 逻辑删掉的行按「不存在」处理（回 `1001002000`，不是 `1001002001`）。
            { kind: 'notEquals', property: 'deleted', value: 1 },
            ...(tenantId === null
              ? []
              : [{ kind: 'equals' as const, property: 'tenantId', value: tenantId }]),
          ],
        })
      const [current] = rows
      if (current === undefined) {
        throw businessError(API_ERROR_LOG_NOT_FOUND, 'API 错误日志不存在')
      }
      if (Number(current.processStatus) !== INITIAL_PROCESS_STATUS) {
        throw businessError(API_ERROR_LOG_PROCESSED, 'API 错误日志已处理')
      }
      const now = currentTimestamp()
      const save = saveModelOnSession(this.db, session)
      const patch: Record<string, unknown> = {
        id: String(current.id),
        processStatus,
        processTime: now,
        updateTime: now,
      }
      if (userId !== null) {
        patch.processUserId = userId
        patch.updater = userId
      }
      await save(this.db.modelNamed(API_ERROR_LOG_MODEL), patch, { root: 'UPDATE' })
      return true
    })
  }
}
