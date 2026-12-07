/**
 * 「导航栏显示」这一列的纯逻辑：读值与写入补丁。
 *
 * 这一列的**唯一来源**是 `system_menu.visible`（`system_menu.status` 已由迁移
 * `20261124.120000` 删除）。源码 `v-meta` 的 `hidden` 只在建菜单时给一次默认值，
 * 建成之后这条行就是它自己 —— 所以「列表开关」「视图表单」「侧栏过滤」必须是同一个
 * 字段、同一份判据。三处各写一份，就是这个界面曾经「列表能改、表单改不了」的成因。
 *
 * 判据本体只有一份：`@zjarlin/ui-kit` 的 `isMenuVisible`（侧栏 `buildNavigation`
 * 用的就是它）。这里只做转发，不再抄第二张「哪些值算隐藏」的表 —— 两份表迟早会
 * 分叉，而分叉的表现是「开关显示开、侧栏不出现」。
 */

import { isMenuVisible } from '@zjarlin/ui-kit/features/navigation/catalog.mjs'

/**
 * 这一行的「导航栏显示」当前是开还是关。
 *
 * `null`（早期种子没写这一列）与键缺失都按可见处理，与后端 `menuRowValues` 的
 * `?: true` 一致 —— 读接口对 NULL **不返回这个键**（`optionalBool`），所以表单回填
 * 必须走这里，不能直接把响应展开进 `formData`（那会把「没写」渲染成「隐藏」）。
 */
export function menuVisibleOf(row) {
  return isMenuVisible(row)
}

/**
 * 只改显隐的最小写入补丁。
 *
 * 列表开关原先直接手写 `{ id, visible }`，而表单要提交整份可编辑字段。把补丁收在
 * 一处，两边的「改了哪一列」就不会再分叉。编号保持字符串（`BIGINT` 过 `Number` 丢位）。
 *
 * 布尔化也走同一张表：`'false'` / `'0'` / `0` 是「隐藏」，**不能**用 `Boolean()`
 * —— `Boolean('false')` 是 `true`，会把「关」写成「开」。
 */
export function menuVisiblePatch(id, visible) {
  return { id, visible: menuVisibleOf({ visible }) }
}
