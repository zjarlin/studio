import { normalizeDecoration } from './decoration.mjs'
import { DECORATION_DEFAULTS } from './selection-edit.mjs'

// 功能装饰器只拥有自己的配置；组合时不改图元定义，也不复制一份能力开关到文档。
// 配置存在即表示能力已添加。撤销、复制、保存继续走既有绘图命令。
const decorationCapability = (id, tab, fallback) => ({
  id,
  tab,
  active: (object) => object.decoration?.[id] !== undefined,
  patch(object, enabled) {
    const decoration = { ...object.decoration }
    if (enabled) {
      decoration[id] ??= fallback
    } else delete decoration[id]
    return { decoration: normalizeDecoration(decoration) }
  }
})

export const DRAWING_CAPABILITIES = [
  decorationCapability('color', 'color', '#38bdf8'),
  {
    id: 'motion',
    tab: 'motion',
    active: (object) => Boolean(object.animations && Object.keys(object.animations).length),
    patch(object, enabled) {
      if (!enabled) return { animations: undefined, animationOrigin: undefined }
      if (!object.binding) throw new Error('动画需要先绑定数据')
      return {
        animations: Object.keys(object.animations ?? {}).length
          ? object.animations
          : {
              rotation: { inputMin: 0, inputMax: 100, outputMin: 0, outputMax: 90 }
            }
      }
    }
  },
  ...['background', 'border', 'shadow'].map((id) =>
    decorationCapability(id, 'decoration', DECORATION_DEFAULTS[id])
  ),
  decorationCapability('opacity', 'decoration', 0.8)
]

export function capabilityPatch(object, id, enabled) {
  const capability = DRAWING_CAPABILITIES.find((item) => item.id === id)
  if (!capability) throw new Error('不支持的图元能力：' + id)
  return capability.patch(object, enabled)
}
