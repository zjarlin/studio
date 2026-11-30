// 新建流程时的标识派生：名称 → 拼音。
//
// 流程 `code` 会被画面动作 `RUN_FLOW.flowKey` 与流程节点 `SCRIPT.scriptCode` 按值引用，
// 落库后服务端 `validateIdentity()` 拒改（`资产标识与类型不可修改`），所以能给用户改的
// 只有名称。新建时问名称、标识由名称派生；已存在的流程沿用库里的 code。
//
// 上限取后端 `PLAIN_CODE = /^[A-Za-z_][A-Za-z0-9_]{0,79}$/` 的 80 —— 不能沿用物模型的 128，
// 那会让长中文名派生出后端直接判「标识需使用字母、数字和下划线」的值。
import { uniqueIdentifier } from '@zjarlin/ui-foundation/value/identifier'
import { identifierFromName } from '@zjarlin/ui-foundation/value/name-identifier'

/** 流程标识的长度上限（后端 `PLAIN_CODE` 的 80 位）。 */
export const FLOW_CODE_MAX_LENGTH = 80

/**
 * 名称 → 与既有流程不冲突的标识。`温度联锁` → `wenDuLianSuo`，重名依次加 `2`、`3`…
 *
 * 名称里没有可转写的字母数字时返回**空串**：调用方据此报「请填写名称」，
 * 不编 `flow_<timestamp>` 之类回退名（那种标识事后无从猜测，也没法按名称找回来）。
 */
export function flowCodeFromName(name, taken) {
  return uniqueIdentifier(identifierFromName(name, FLOW_CODE_MAX_LENGTH), taken ?? [], FLOW_CODE_MAX_LENGTH)
}
