import type { ModelDocument } from './types'

/**
 * 物模型里的属性条数。
 *
 * 组件只定义物模型、不携带寄存器模板（`protocol.properties` 恒为空），所以
 * 「这个组件有几个属性」只能从模型文档的 `properties` 段数。文档缺失或格式
 * 不合法时返回 0 —— 页面显示 0 比显示一个不存在的模板条数更接近事实。
 */
export function propertyCountOf(models: readonly ModelDocument[], modelId: string | null | undefined): number {
  if (!modelId) return 0
  const model = models.find((item) => item.id === modelId)
  if (!model) return 0
  try {
    const document: unknown = JSON.parse(model.document)
    if (document === null || typeof document !== 'object' || Array.isArray(document)) return 0
    const properties = (document as { properties?: unknown }).properties
    return properties !== null && typeof properties === 'object' && !Array.isArray(properties)
      ? Object.keys(properties).length
      : 0
  } catch {
    return 0
  }
}
