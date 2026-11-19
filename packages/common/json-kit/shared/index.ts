/**
 * JSON 文本与 JSON 形状的最小语义集合：解析、判形、剥离前端注入的指令键。
 *
 * 这里**只放与业务无关的 JSON 能力**，不放「对象必填校验」「布尔默认值」这类
 * 资源定义校验（那属于调用方的领域规则），也不放与 HTTP 错误映射相关的语义
 * （`platformError` 归 `@zjarlin/platform-http`，由调用方决定把解析失败报成哪种错误）。
 *
 * 本包零运行时依赖：Node、Bun、浏览器三边都能直接 import，不需要 Cordis 服务装配套路。
 * 也**禁止**写 `export *`：后续若引入 Cordis 插件入口，其顶层 `name` / `inject` 会被同名导出顶掉。
 */

/**
 * 判断值是否为「JSON 对象」——即普通键值对象，排除 `null`、数组与原始值。
 *
 * 与 `@zjarlin/ui-kit` 的 `isObject`（`Object.prototype.toString` 版）不同：
 * 这里按 `typeof` 判据，只回答「能不能安全地按对象读键」，不做 `[object Object]` 标签匹配，
 * 因此 `Object.create(null)` 这类无原型对象同样为真。前端表单场景不要用本函数替代 `ui-kit`。
 */
export function isJsonObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value)
}

/**
 * 严格解析 JSON 文本，格式非法时抛错。
 *
 * 失败时抛 `Error` 并保留 `cause`（原始 `SyntaxError`），调用方据此决定错误语义：
 * 资源登记损坏可以跳过整条记录，客户端传参非法则映射成参数错误。
 * 本函数**不**返回「解析失败就给回原串」——那种宽松语义在 `@zjarlin/ui-kit` 的 `jsonParse`。
 */
export function parseJsonText(text: string): unknown {
  try {
    return JSON.parse(text)
  } catch (error) {
    throw new Error("JSON 数据格式非法", { cause: error })
  }
}

/**
 * 递归剥离以 `$` 开头的键，返回新值，不修改入参。
 *
 * 这些键由前端表格组件注入（`$index`、`$cellEdit`、`$id` 等），属于渲染态而不是业务字段，
 * 落到存储层会污染数据。数组逐项递归，对象逐值递归，其余原始值原样返回。
 */
export function stripJsonDirectives(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map(stripJsonDirectives)
  }
  if (!isJsonObject(value)) {
    return value
  }
  return Object.fromEntries(Object.entries(value)
    .filter(([key]) => !key.startsWith("$"))
    .map(([key, item]) => [key, stripJsonDirectives(item)]))
}
