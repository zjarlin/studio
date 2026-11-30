/**
 * 「邮件」的契约操作内核**注册入口**（`exports["./operations"]`）。
 *
 * 只有一条：`MODEL:mailTemplate` 的 `createTestMailLog`
 * （`POST /system/mail-template/send-mail`）。
 *
 * ## 键是 `MODEL:mailTemplate`，不是 `CONTRACT:mailApplication`（实测更正）
 *
 * 这两行契约里**都**声明了 `createTestMailLog`，但只有一行是 HTTP 端点：
 *
 * ```sql
 * -- MODEL:mailTemplate 的 route_config.customOperations[]
 * {"path":"/system/mail-template/send-mail","method":"POST","transport":"HTTP",
 *  "operationCode":"createTestMailLog","implementation":"EXISTING_REST", …}
 *
 * -- CONTRACT:mailApplication 的 contract_config.operations[]
 * {"operationCode":"createTestMailLog","transport":"INTERNAL", …}   ← 不是 HTTP
 * ```
 *
 * `operationsOfContractConfig()` 有一条 `transport !== 'HTTP' → 跳过` 的判据，所以
 * `CONTRACT:mailApplication` 那一行**根本不会**进端点清单。把内核注册在它下面，
 * 症状是路由装配时 `contractOperationHandlerOf()` 查不到 → 该端点不注册 → 404，
 * 而库里那条 HTTP 声明明明存在。实测（`wt_user_probe`）：
 *
 * | 契约键 | `transport` | 会注册成端点 |
 * | --- | --- | --- |
 * | `MODEL:mailTemplate` | `HTTP` | ✓ ← 内核必须挂这里 |
 * | `CONTRACT:mailApplication` | `INTERNAL` | ✗ |
 *
 * 同一批里的 `findEnabledTemplates`（`GET /system/mail-template/simple-list`）**不注册** ——
 * 它已经有手写实现（`system-contract-crud` 的 `EXTRA_ENDPOINTS` 注册端点、
 * `SIMPLE_LIST_SEMANTICS` 给行集与排序），再注册一次会在装配期撞端点，
 * `routeAppsOf()` 直接抛。
 */
import { registerContractOperation } from '@zjarlin/system-api/backend'
import { createTestMailLog } from './service/mail-send.ts'

/**
 * 契约键与操作码。
 *
 * 键取 `MODEL:mailTemplate` 而不是 `CONTRACT:mailApplication`，逐字依据见文件头。
 */
export const MAIL_TEMPLATE_CONTRACT = 'MODEL:mailTemplate'
export const CREATE_TEST_MAIL_LOG_OPERATION = 'createTestMailLog'

registerContractOperation(MAIL_TEMPLATE_CONTRACT, CREATE_TEST_MAIL_LOG_OPERATION, createTestMailLog)
