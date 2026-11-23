/**
 * 侧栏「分组」的纯逻辑：把一段人写的地址收敛成可用的根路径，以及把运行期资源
 * 的上级改成某个目录名。
 *
 * 为什么单独一个 `.mjs`：这两条规则都要在浏览器和 `node --test` 里跑。
 * 图形层（对话框、右键弹层）不该被拖进测试，而「一段地址算不算合法」「改完的
 * definition 长什么样」恰恰是最容易写错、又最容易用断言钉住的部分。
 */

/** 对话框里「不分组 / 主类目」这一项的 id；与菜单主键（数字）不可能撞。 */
export const ROOT_GROUP_ID = 'root'

/** 运行期资源缺省挂靠的目录名：`appendRuntimeResourceMenus` 找不到同名目录时会自建它。 */
export const DEFAULT_RESOURCE_PARENT = '基础设施'

/**
 * 一段分组地址是否可用；可用返回 `null`，否则返回错误文案。
 *
 * 只允许「字母开头的字母/数字/-/_」，与后端对资源菜单 `path` 的判据
 * （`/^[A-Za-z][A-Za-z0-9_-]*$/`）保持一致：分组最终会成为一个根目录，
 * 它的 path 会拼在子页面的 URL 前面，放开特殊字符只会造出一批打不开的地址。
 */
export function groupPathError(segment) {
  const value = String(segment ?? '').trim()
  if (value === '') return '请填写路由地址'
  if (value.includes('/')) return '路由地址只能是一段，不要带 /'
  if (/[?#\\\s]/.test(value)) return '路由地址不能包含空格、? # \\'
  if (!/^[A-Za-z][A-Za-z0-9_-]*$/.test(value)) return '路由地址只能以字母开头，且只含字母、数字、- 和 _'
  return null
}

/** 一段分组地址 → 根目录 path（后端要求根节点 path 以 `/` 开头）。 */
export function toRootPath(segment) {
  return `/${String(segment ?? '').trim().replace(/^\/+/, '')}`
}

/**
 * 把运行期资源的 `definition` 文本改成挂在 `parentName` 目录下。
 *
 * 运行期资源的上级**不是** `system_menu.parent_id`：导航装配时按
 * `definition.menu.parent` 的**名字**去找同名目录（找不到就自建「基础设施」）。
 * 所以「移入分组」对它只有这一条路 —— 传空名等于摘掉 `parent`，回到缺省目录。
 *
 * 只改 `menu.parent`，其余字段（列、权限、排序、图标）原样保留：
 * 这里不是元数据编辑器，没有理由替管理员重排任何东西。
 */
export function applyGroupToDefinition(definitionText, parentName) {
  const text = String(definitionText ?? '').trim()
  if (text === '') throw new Error('资源定义为空')
  let document
  try {
    document = JSON.parse(text)
  } catch {
    throw new Error('资源定义不是合法 JSON')
  }
  if (!document || typeof document !== 'object' || Array.isArray(document)) {
    throw new Error('资源定义不是对象')
  }
  const menu = document.menu && typeof document.menu === 'object' && !Array.isArray(document.menu)
    ? { ...document.menu }
    : {}
  const name = String(parentName ?? '').trim()
  if (name === '') delete menu.parent
  else menu.parent = name
  return JSON.stringify({ ...document, menu }, null, 0)
}
