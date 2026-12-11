/**
 * 分页与主键的公共契约。
 *
 * 声明已下沉到 `@zjarlin/grm-db-core`：那是页面、功能包 SPI 与后端半边共用的唯一一份。
 * 这里只做转发，`@zjarlin/ui-foundation/types` 的既有 import 不用改。
 */
export type { EntityId, EntityInput, PageResult } from '@zjarlin/grm-db-core'

/** 标准分页查询：页码从 1 开始，其余键由各业务列表补充。 */
export interface PageQuery {
  pageNo: number
  pageSize: number
  [key: string]: unknown
}
