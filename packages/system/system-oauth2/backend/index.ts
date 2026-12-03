/**
 * `/system/oauth2-token` 的功能包后端入口。
 *
 * 三层的职责与其余功能包一致：`controller/`（端点编排与入参解析）、
 * `service/`（判据与库访问）、`model/`（行形状与键序）。Controller 只认 Service，
 * Service 只认连接，Model 谁都可以 import 但它自己不含逻辑。
 *
 * ## 库访问：ts-grm 的描述符端口，没有 `repository/`
 *
 * ```
 * 读 → db.pages(modelName).page({properties, filters, orders, limit, offset})
 * 删 → db.deletes(modelName).where(match) / .whereIn(prop, values, match)
 * 时钟 → databaseNowOf(db.connection())
 * ```
 *
 * **删走池上的 `deletes()`，不是 `deletesIn()` + `transaction()`**：本包一个模型都没有
 * （三条端口全按描述符工作），而 `db.transaction()` 开头就 `requireModels()`。
 * 另外每条删除本身只有一条语句，事务不提供额外保证。理由见 `service/token-read.ts`。
 *
 * 三样都只认**模型属性名**（驼峰），表名 / 列名 / 引号风格由连接的命名策略给，
 * 本包没有一处 `access_token` 或 `expires_time` 出现在业务代码里（只出现在
 * 「实测依据」的注释与 SQL 探针里）。
 *
 * ## 前端半边
 *
 * `frontend/views/system/oauth2/token/index.vue` 有两个调用：`getAccessTokenPage`
 * 与 `deleteAccessToken`。**没有第三个** —— 所以本包只迁这三条端点，
 * 不补 `get` / `create` / `update`（JVM 上它们都是 404，见控制器文件头的表）。
 */
export { TokenController } from './controller/token-controller.ts'
export { OAuth2ProtocolController } from './controller/protocol-controller.ts'
export { OAuth2ProtocolService } from './service/protocol-service.ts'
export type { TokenExchangeRequest, ProtocolDb } from './service/protocol-service.ts'
export type {
  OAuth2TokenResponse,
  OAuth2ClientRow,
  OAuth2AccessTokenRow,
  OAuth2UserInfo,
} from './model/protocol-model.ts'
export { TokenReadService, tenantOf } from './service/token-read.ts'
export type { TokenDb } from './service/token-read.ts'
export type { TokenConditions, TokenPage, TokenView } from './model/token-model.ts'
export { TOKEN_KEY_ORDER } from './model/token-model.ts'
