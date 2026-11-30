/**
 * 「邮件」功能包的后端半边。
 *
 * ## 为什么这个包只有后端
 *
 * 页面早在 `57b96cda`（2026-11-22）就删了 —— 三张邮件表由
 * `@zjarlin/system-runtime-crud` 按 `runtime_resource` 的元数据统一渲染。但**两条
 * 业务操作**当时跟着页面一起消失了：
 *
 * | 端点 | 现状 |
 * | --- | --- |
 * | `GET /system/mail-template/simple-list` | 由 `system-contract-crud` 的 `EXTRA_ENDPOINTS`（端点存在）+ `SIMPLE_LIST_SEMANTICS`（只回 `status = 1`、`id ASC`）两处一起覆盖（已实现） |
 * | `POST /system/mail-template/send-mail` | 已由本包的 `./operations` 注册（契约键 `MODEL:mailTemplate`） |
 *
 * 第一行那两处**都必须**在：`EXTRA_ENDPOINTS` 只管「这条路径在 JVM 上存不存在」，
 * 通用 `simpleList` 回的是「无条件、无 `ORDER BY`」的 6 行；而 JVM 的
 * `findEnabledTemplates` 是 `page(1, -1, mapOf("status" to 1)).list.reversed()`
 * —— 只回 3 行、`id ASC`。少了 `SIMPLE_LIST_SEMANTICS` 那一处，端点照样 200，
 * 只是多回三行 `status = 0` 的模板（前端下拉框里会出现「关掉的模板」）。
 *
 * 本包补的是第二行。包名沿用删除前的 `@zjarlin/system-mail-ui` 会让「这是页面包」
 * 的误读回来，但换名字的代价是契约测试里每一条 `MODEL:mailTemplate` 路径都要跟着改，
 * 而包名的语义只需要在这一段里说清楚：**它现在只有后端**。
 *
 * ## 不导出 `./controllers`
 *
 * 端点由 `system-contract-crud` 的 `ContractOperationController` 按契约注册，
 * 谁实现由 `./operations` 的注册决定。
 */
export {
  CREATE_TEST_MAIL_LOG_OPERATION,
  MAIL_TEMPLATE_CONTRACT,
} from './operations.ts'
export { createTestMailLog } from './service/mail-send.ts'
export {
  javaDoubleToString,
  javaStringOf,
  javaToString,
  renderMailTemplate,
  replaceAllLiteral,
} from './service/mail-template-render.ts'
export { MailAccountRecord, MailLogRecord, MailTemplateRecord } from './model/mail-model.ts'
export type { MailLogId } from './model/mail-model.ts'
