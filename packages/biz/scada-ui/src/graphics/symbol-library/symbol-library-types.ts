// 图元元数据表单：编辑器与 composable 共用这一份结构，只有标识、名称、分类三项可改。
export interface SymbolDraftForm {
  id: string
  revision: string
  code: string
  name: string
  category: string
}
