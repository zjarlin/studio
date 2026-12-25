import type { Recordable } from '@zjarlin/ui-foundation/types/schema'
import type { TableInstance } from '@zjarlin/ui-overlay'
import Table from './src/Table.vue'
import type { TableSetPropsType } from '@zjarlin/ui-foundation/types/schema'
import TableSelectForm from './src/TableSelectForm.vue'

export interface TableExpose {
  setProps: (props: Recordable) => void
  setColumn: (columnProps: TableSetPropsType[]) => void
  selections: Recordable[]
// `ComponentRef` 不是全局类型；`TableInstance` 是 element-plus 导出的表格实例。
  elTableRef: TableInstance
}

export { Table, TableSelectForm }
