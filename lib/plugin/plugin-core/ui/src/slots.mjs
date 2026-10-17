// 界面槽位（slots）装配：面板资产按 `slot` 声明贡献，宿主按槽位取用。
//
// 参考「一切皆插件」的宿主契约：壳不硬编码「页签栏右侧有哪些按钮」这类扩展点，
// 而是把槽位名作为契约，插件用 panel 资产声明自己贡献到哪个槽位。
// 内核只做确定性的收集与排序，不认识槽位里放的是什么组件。

import { resolveAssets } from './registry.mjs'

/** 壳内通用槽位名；插件声明 payload.slot 时使用这些字符串。 */
export const SLOT_TAGS_VIEW_TOOLS = 'tags-view.tools'

/** 槽位贡献默认排序值，未声明 order 时排在同一槽位的末尾之前。 */
const DEFAULT_SLOT_ORDER = 100

/**
 * 解析某个槽位的全部贡献，按 order 稳定排序（同序按面板 key 升序）。
 *
 * 返回 `{ pluginId, key, order, component, title, permission, payload }`；
 * `component` 为宿主可解析的组件路径，宿主负责实际渲染，内核不复制实现。
 */
export function slotContributions(slot, entries) {
  const name = String(slot ?? '').trim()
  if (!name) {
    return []
  }
  const source =
    entries ?? resolveAssets('panel').map((entry) => ({ pluginId: entry.pluginId, asset: entry.asset }))
  return source
    .map((entry) => {
      const payload = entry?.asset?.payload ?? {}
      return {
        pluginId: entry?.pluginId ?? '',
        key: entry?.asset?.key ?? '',
        slot: String(payload.slot ?? '').trim(),
        order: Number.isFinite(payload.order) ? payload.order : DEFAULT_SLOT_ORDER,
        component: String(payload.component ?? '').trim(),
        title: String(payload.title ?? '').trim(),
        permission: Array.isArray(payload.permission) ? payload.permission : [],
        payload
      }
    })
    .filter((item) => item.slot === name && item.key && item.component)
    .sort((left, right) => left.order - right.order || left.key.localeCompare(right.key))
}

/** 全部已声明槽位名，供诊断与文档使用。 */
export function declaredSlots(entries) {
  const source =
    entries ?? resolveAssets('panel').map((entry) => ({ pluginId: entry.pluginId, asset: entry.asset }))
  return [
    ...new Set(
      source
        .map((entry) => String(entry?.asset?.payload?.slot ?? '').trim())
        .filter(Boolean)
    )
  ].sort()
}
