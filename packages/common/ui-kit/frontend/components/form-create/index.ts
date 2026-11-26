export { useApiSelect } from './src/useApiSelect'
export type { ApiSelectProps } from './src/types'

// `DictSelect` 不在本包：它读字典 store，属字典领域，入口是
// `@zjarlin/system-dict-ui/DictSelect.vue`。这里只留通用的「URL → 选项」字段。
