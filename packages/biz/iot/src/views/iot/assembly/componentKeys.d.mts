/** 组件键与实例键的自动生成规则：模型键决定组件键，组件键决定实例序号。 */

/** 把模型键清洗成合法组件键；模型未选或清洗后为空时用 fallback。 */
export function componentKeyFromModel(modelKey: string | undefined, fallback?: string): string

/** 同一组件键下最小的空闲实例键，例如 meter.instance1 / meter.instance2。 */
export function nextInstanceKey(componentKey: string, existingKeys?: string[]): string
