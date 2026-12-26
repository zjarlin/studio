/**
 * 视图表单的「上级视图 + 路由地址」纯逻辑：回填归一、提交归一与路径校验。
 *
 * 为什么需要这一层：种子与恢复库里根节点的 parent_id 是 `NULL`，而表单用 0 表示「主类目」。
 * 后端读接口把 0 归一成 `parentId: null`，目录同步也按 `menu.parent?.id ?: 0L` 处理，
 * 所以 0 与 `NULL` 是同一套根标记。表单如果原样回填 `null`，树选择器会显示空白，
 * 提交时也无法把子视图移回「主类目」；旧版路径校验还会把根节点当子节点，
 * 根视图（path 以 `/` 开头）永远报「路径不能以 / 开头」而存不下来。
 *
 * ## 为什么键一律是**字符串**
 *
 * `system_menu.id` 是 `bigint`，19 位编号超过 `Number.MAX_SAFE_INTEGER`。读接口（`list` /
 * `simple-list` / `get`）全部按**字符串**下发，`el-tree-select` 的 `node-key` 也按字符串
 * 比对，于是选中回调交回的是字符串。
 *
 * 表单原先只认 `number`（`typeof value === 'number'`），点一个目录时值被静默丢弃，
 * 选择器退回原值 —— 表现就是「上级视图点了没反应，还是主类目」。这不是 Element Plus 的
 * 行为，是这一层的类型断裂；所以归一化只做一件事：**把三种来源（树节点、详情的 parentId、
 * 手填的 0）统一成字符串**，绝不 `Number()`（一过 `Number` 就丢精度，丢精度就是点错节点）。
 *
 * 纯函数（不 import Vue / Element Plus），浏览器与 `node --test` 共用同一份实现。
 */

/** 表单里「主类目」的 parentId。字符串形态，与树节点 / 读接口一致。 */
export const ROOT_PARENT_ID = '0'

/** 只有目录（1）与页面（2）参与路径校验；按钮（3）不需要 path。 */
const PATH_CHECKED_TYPES = new Set([1, 2])

/** 外部链接不做「是否以 / 开头」的判断。 */
const EXTERNAL_PATH = /^(https?:|mailto:|tel:)/

/**
 * 任意来源的上级编号 → 表单键（字符串）。
 *
 * `null` / `undefined` / 空串都按「主类目」（`'0'`）处理；其余原样转字符串，
 * 不做数值转换（19 位编号过 `Number` 会丢精度）。
 */
export function resolveParentId(parentId) {
  if (parentId === null || parentId === undefined || parentId === '') {
    return ROOT_PARENT_ID
  }
  return String(parentId)
}

/** 这个上级是不是「主类目」。 */
export function isRootParentId(parentId) {
  return resolveParentId(parentId) === ROOT_PARENT_ID
}

/** path 是不是外部链接（http/https/mailto/tel）。 */
export function isExternalPath(path) {
  return EXTERNAL_PATH.test(path ?? '')
}

/**
 * 校验「上级视图 + 路由地址」的组合，返回错误文案；通过时返回 `null`。
 *
 * - 根节点（0 / null / undefined / '0'）要求 path 以 `/` 开头；
 * - 子视图的 path **允许**以 `/` 开头：路由与侧栏都按「以 / 开头就是绝对地址」
 *   解析（`menu-routes.mjs` / `catalog.mjs`），所以「挂在某个目录下、地址仍在
 *   站点根」是合法形态。旧规则把子视图的 `/` 一律判错，于是同步按声明把页面
 *   挂到目录、同时用覆盖保留旧地址时（2026-12-08「我的」：parent=移动端、
 *   path=/m/me），这一行在表单里连改名都保存不了；
 * - 外部链接与按钮不参与校验。
 */
export function menuPathError({ type, path, parentId }) {
  if (!PATH_CHECKED_TYPES.has(type)) return null
  const value = path ?? ''
  if (isExternalPath(value)) return null
  if (!isRootParentId(parentId)) return null
  return value.charAt(0) === '/' ? null : '路径必须以 / 开头'
}

/**
 * 「上级视图」候选树：在候选节点前补一个「主类目」根。
 *
 * 根节点的键必须与 `parentValue` / `node-key` **同形**（字符串 `'0'`）。
 * 这一条和 setter 的字符串归一是一对：`el-tree-select` 按 `node-key` 严格比较，
 * 只改一半仍然点不动 ——
 *
 * - 根键写成数字 `0` 时：选「主类目」匹配不上，回填显示空白；
 * - 根键写成 `'0'` 但 setter 只收 `number` 时：点任意真实节点，值被静默丢弃，
 *   选择器退回原值 —— 用户看到的就是「点了没反应，还是主类目」。
 *
 * 两条都要有回归测试守着（`tests/menu-parent.test.mjs`）。
 *
 * `candidates` 由调用方算好（编辑时要先摘掉自己与子树），本函数只负责补根。
 */
export function parentTreeOf(candidates) {
  return [{ id: ROOT_PARENT_ID, name: '主类目', children: candidates }]
}
