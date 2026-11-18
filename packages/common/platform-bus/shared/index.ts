/**
 * 浏览器可安全 import 的那一半：只有 topic 的拼写约定，没有任何 Node 依赖。
 *
 * 业务事件的 topic **必须**从这里拼，不在业务代码里写字面量 ——
 * 拼错一个字母就是一个静默无订阅的 bug：派发返回 0、日志干净、画面不动，
 * 排查时看不出来是谁写错了名字。
 *
 * 也**禁止**写 `export *`：本包入口 `backend/index.ts` 会被 Cordis 当插件加载，
 * 顶层的 `name` / `inject` / `Config` 是插件元数据，被同名导出顶掉会让插件永远 PENDING。
 */
export const BUS_TOPIC_SEPARATOR = "/"

/** 用 `/` 拼接 topic 段，自动丢掉空段（`busTopic("", "iot", "")` → `"iot"`）。 */
export function busTopic(...segments: readonly string[]): string {
  return segments.filter((segment) => segment.length > 0).join(BUS_TOPIC_SEPARATOR)
}

/** 把 topic 拆回段数组，空 topic 得到空数组而不是 `[""]`。 */
export function busTopicSegments(topic: string): string[] {
  return topic.length === 0 ? [] : topic.split(BUS_TOPIC_SEPARATOR)
}

/**
 * 前缀匹配：`busTopicStartsWith("iot/point/a", "iot/point")` → `true`。
 *
 * 按**整段**比较而不是字符串前缀，否则 `iot/po` 会误命中 `iot/point/a`。
 * 这是给「一个插件要订阅一整棵子树」用的，总线本身不做通配符展开。
 */
export function busTopicStartsWith(topic: string, prefix: string): boolean {
  if (prefix.length === 0) return true
  if (topic === prefix) return true
  return topic.startsWith(prefix + BUS_TOPIC_SEPARATOR)
}
