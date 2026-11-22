// form-create 自定义字段的注册参数（宿主安装字段时传入）。
export interface ApiSelectProps {
  name: string // 组件名称
  labelField?: string // 选项标签
  valueField?: string // 选项的值
  url?: string // url 接口
  isDict?: boolean // 是否字典选择器
}

/** `DictSelect` 的 props：字典类型 + 值类型 + 选择器形态。 */
export interface DictSelectProps {
  /** 字典类型编码。 */
  dictType: string
  /** 字典值类型，决定用哪个宿主端口取选项。 */
  valueType?: 'str' | 'int' | 'bool'
  /** 选择器形态：下拉框 / 单选框 / 多选框。 */
  selectType?: 'select' | 'radio' | 'checkbox'
  /** form-create 注入的字段上下文，本组件只透传不消费。 */
  formCreateInject?: unknown
}
