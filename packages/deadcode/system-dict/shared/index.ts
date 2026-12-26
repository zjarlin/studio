// 端口契约住在基础设施包 `@zjarlin/ui-ports/shared/dict`：`runtime-crud` 等
// 基础设施包要读字典标签，不能反向依赖本功能包。这里保留同名出口。
export {
  HOST_DICT,
  type DictDataType,
  type HostDictPort,
  type HostDictStoreLike,
  type NumberDictDataType,
  type StringDictDataType
} from '@zjarlin/ui-ports/shared/dict'
