/**
 * 视图表单的「上级视图 + 路由地址」纯逻辑：回填归一、提交归一与路径校验。
 *
 * 为什么需要这一层：种子与恢复库里根节点的 parent_id 是 `NULL`，而表单用 0 表示「主类目」。
 * 后端读接口把 0 归一成 `parentId: null`，目录同步也按 `menu.parent?.id ?: 0L` 处理，
 * 所以 0 与 `NULL` 是同一套根标记。表单如果原样回填 `null`，路径校验就会把根节点当子节点，
 * 根视图（path 以 `/` 开头）永远报「路径不能以 / 开头」而存不下来。
 *
 * 纯函数（不 import Vue / Element Plus），浏览器与 `node --test` 共用同一份实现。
 */

/** 表单里「主类目」的 parentId。 */
export const ROOT_PARENT_ID = 0

/** 只有目录（1）与页面（2）参与路径校验；按钮（3）不需要 path。 */
const PATH_CHECKED_TYPES = new Set([1, 2])

/** 外部链接不做「是否以 / 开头」的判断。 */
const EXTERNAL_PATH = /^(https?:|mailto:|tel:)/

/** 根节点统一成 0：`null` / `undefined` 都按「主类目」处理，其余原样返回。 */
export function resolveParentId(parentId) {
  return parentId ?? ROOT_PARENT_ID
}

/** path 是不是外部链接（http/https/mailto/tel）。 */
export function isExternalPath(path) {
  return EXTERNAL_PATH.test(path ?? '')
}

/**
 * 校验「上级视图 + 路由地址」的组合，返回错误文案；通过时返回 `null`。
 *
 * - 根节点（0 / null / undefined）要求 path 以 `/` 开头；
 * - 子视图不允许以 `/` 开头；
 * - 外部链接与按钮不参与校验。
 */
export function menuPathError({ type, path, parentId }) {
  if (!PATH_CHECKED_TYPES.has(type)) return null
  const value = path ?? ''
  if (isExternalPath(value)) return null
  if (resolveParentId(parentId) === ROOT_PARENT_ID) {
    return value.charAt(0) === '/' ? null : '路径必须以 / 开头'
  }
  return value.charAt(0) === '/' ? '路径不能以 / 开头' : null
}
