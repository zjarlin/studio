/**
 * 运行期资源元数据里的**写路径**解析（`option.writePath`）。
 *
 * ## 为什么读走登记、写走业务端点
 *
 * `runtime-crud` 能直接写的只有「裸表」。系统管理那几张表的写侧带着不变量：
 * 用户要算密码摘要、部门要维护 `leaf_flag`、租户一次 update 连带六张表 ——
 * 让通用引擎直接写会绕过这些不变量。所以登记里允许声明
 * `option.writePath = { create, update, remove }`，把写动作指到**已存在的**
 * 业务端点；读仍然走登记（`/runtime-crud/<code>/page`）。
 *
 * 这段逻辑与 `scada-runtime/shared/page-source.mjs` 的 `normalizeWritePath()` /
 * `pageSourceWritePath()` 同义。那边属于组态业务包，`runtime-crud` 是通用基础设施，
 * 不能反向依赖；两边各自留一份纯函数并用测试钉住行为（同一份 JSON 在两处都要能解析）。
 *
 * ## 只认三种动作
 *
 * `create` → POST、`update` → PUT、`remove` → DELETE。路径必须是站内绝对路径
 * （以 `/` 开头、不含协议与反斜杠），`{id}` 是唯一占位符。声明了 `{id}` 却拿不到
 * 主键时**当场报错**：拼出 `?id=` 让后端回「主键为空」会把「漏选了一行」伪装成
 * 服务端故障。
 */

/** 动作 → 默认 HTTP 方法。 */
const ACTION_METHODS = Object.freeze({ create: 'POST', update: 'PUT', remove: 'DELETE' })

/** 合法动作集合。 */
export const WRITE_ACTIONS = Object.freeze(Object.keys(ACTION_METHODS))

/**
 * 一条写路径声明 → `{ path, method }`；非法条目返回 `undefined`（不猜）。
 *
 * 支持两种写法：
 * - 字符串：`"/system/post/create"`（登记里的常见形状）；
 * - 对象：`{ path: "/system/post/update", method: "PUT" }`（显式动词）。
 */
function targetOf(raw, action) {
  const fallbackMethod = ACTION_METHODS[action]
  let path
  let method = fallbackMethod
  if (typeof raw === 'string') {
    path = raw.trim()
  } else if (raw !== null && typeof raw === 'object' && !Array.isArray(raw)) {
    const value = raw.path
    if (typeof value !== 'string') return undefined
    path = value.trim()
    if (raw.method !== undefined) {
      if (typeof raw.method !== 'string') return undefined
      method = raw.method.trim().toUpperCase()
    }
  } else {
    return undefined
  }
  if (path === '' || !path.startsWith('/') || path.includes('://') || path.includes('\\')) return undefined
  return { path, method }
}

/**
 * 把一份 `option.writePath` 归一成动作表。
 *
 * 任何一项写错都只丢那一项 —— 其它动作仍按默认端点走，不会因为一个笔误
 * 把整页写能力一起关掉。
 */
export function normalizeWritePath(raw) {
  if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) return undefined
  const result = {}
  for (const action of WRITE_ACTIONS) {
    const target = targetOf(raw[action], action)
    if (target !== undefined) result[action] = target
  }
  return Object.keys(result).length === 0 ? undefined : result
}

/**
 * 某个动作这一次该打的路径；`undefined` 表示没有声明，调用方走默认服务方法。
 *
 * `id` 只在路径里真的带 `{id}` 时才需要：声明了却没给主键时抛错，
 * 不让请求发出去变成一条「后端说主键为空」的模糊 400。
 */
export function writePathOf(metadata, action, id) {
  const target = normalizeWritePath(metadata?.option?.writePath)?.[action]
  if (target === undefined) return undefined
  if (!target.path.includes('{id}')) return target
  if (id === undefined || id === null || id === '') {
    throw new Error('写路径需要主键，但这次请求没有带上它')
  }
  return { ...target, path: target.path.replaceAll('{id}', encodeURIComponent(String(id))) }
}
