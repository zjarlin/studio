// 接口资产标识的派生：新建时按名称，导入时按源文档。
//
// 两条路径**不能合并**，理由不是「顺手」而是语义不同：
//   * 新建：接口 `code` 会被动作 `HTTP_REQUEST.apiKey` 与变量配置按值引用，落库后服务端
//     `validateIdentity()` 拒改。所以由名称派生（中文转拼音），人要改标识就改名称。
//   * OpenAPI / curl 导入：`operationId` 是**源文档**的标识，重导入要对得上同一批资产，
//     改几个字不该换一套 code。所以导入仍用文档里的 operationId / method+path。
//
// 上限取后端 `PLAIN_CODE = /^[A-Za-z_][A-Za-z0-9_]{0,79}$/` 的 80 —— 不能用物模型的 128。
import { uniqueIdentifier } from '@zjarlin/ui-foundation/value/identifier'
import { identifierFromName } from '@zjarlin/ui-foundation/value/name-identifier'

/** 接口标识的长度上限（后端 `PLAIN_CODE` 的 80 位）。 */
export const API_CODE_MAX_LENGTH = 80

/**
 * 名称 → 接口标识。`告警回调` → `gaoJingHuiDiao`，重名依次加 `2`、`3`…
 *
 * 名称里没有可转写的字母数字时返回**空串**：调用方报「请填写名称」，
 * 不编 `api_<序号>` 当标识（那种标识看不出对应哪个接口）。
 * 导入路径的兜底序号仍在 `nextIndexedCode()`，那是另一件事：批量导入总得给每个操作一个 code。
 */
export function apiCodeFromName(name, taken) {
  return uniqueIdentifier(identifierFromName(name, API_CODE_MAX_LENGTH), taken ?? [], API_CODE_MAX_LENGTH)
}
