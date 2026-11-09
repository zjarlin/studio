/** 实例键的自动生成规则：组件键由服务端派生，前端只按同一组件键取最小空闲序号。 */

/** 同一组件键下最小的空闲实例键，例如 meter.instance1 / meter.instance2。 */
export function nextInstanceKey(componentKey: string, existingKeys?: string[]): string
