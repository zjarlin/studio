// 设备「发布 WoT 模型」对话框的标识派生。
//
// 服务的真源在服务端：`ComponentCatalogService.publishModel()` 只采信库里已存在的键，
// 新模型一律按文档 `title` 派生（中文转拼音 + camelCase）。所以这里的输入框**不能**
// 让用户手打 —— 打出来的值会被服务端整段忽略，用户看到「我填了 meter、库里却是 sanXiangDianBiao」。
// 前端派生一次只为让用户提前看见将要落库的那个标识，规则与服务端同一个函数。
//
// 为什么不复用 iot-assembly 的 `modelKeyOfDocument`：那是业务包内部模块，
// 跨包导入会让组态装配壳依赖 IoT 装配包；派生规则本身住在 `@zjarlin/ui-foundation`。
import { identifierFromName } from '@zjarlin/ui-foundation/value/name-identifier'

/**
 * 模型文档标题 → 模型标识。
 *
 * 文档不是合法 JSON、不是对象、或标题里没有可转写的字母数字时返回空串：
 * 调用方据此报「请填写模型标题」，而不是替用户编一个 `untitled`。
 */
export function modelKeyOfDocument(text) {
  let parsed
  try {
    parsed = JSON.parse(String(text ?? ''))
  } catch {
    return ''
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return ''
  return identifierFromName(parsed.title)
}

/** 文档里的标题（原样返回，未 trim）；不是合法 JSON 时返回空串。 */
export function modelTitleOfDocument(text) {
  try {
    const parsed = JSON.parse(String(text ?? ''))
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return ''
    return typeof parsed.title === 'string' ? parsed.title : ''
  } catch {
    return ''
  }
}
