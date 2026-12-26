/**
 * `DictSelect` 的 props：字典类型 + 值类型 + 选择器形态。
 *
 * 与组件同住字典域。ui-kit 的 `form-create` 只保留通用的 `ApiSelectProps`
 * （「一个返回列表的 URL」），不再持有任何 `dictType` 形状的类型。
 */
export interface DictSelectProps {
  /** 字典类型编码。 */
  dictType: string
  /** 字典值类型，决定取哪一档选项。 */
  valueType?: 'str' | 'int' | 'bool'
  /** 选择器形态：下拉框 / 单选框 / 多选框。 */
  selectType?: 'select' | 'radio' | 'checkbox'
  /** form-create 注入的字段上下文，本组件只透传不消费。 */
  formCreateInject?: unknown
}
