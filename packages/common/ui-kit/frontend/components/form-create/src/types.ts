// form-create 自定义字段的注册参数（宿主安装字段时传入）。
export interface ApiSelectProps {
  name: string // 组件名称
  labelField?: string // 选项标签
  valueField?: string // 选项的值
  url?: string // url 接口
  isDict?: boolean // 是否字典选择器
}

// `DictSelectProps` 跟着 `DictSelect` 搬到 `@zjarlin/system-dict-ui`：
// 「dictType → 选项」是字典领域知识，通用层不再持有这种形状的类型。
