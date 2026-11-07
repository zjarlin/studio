// 图元元数据表单：编辑对话框只在原对象上改字段，宿主与 composable 共用这一份结构。
export interface SymbolDraftForm {
  id: string
  revision: string
  code: string
  name: string
  category: string
  image: string
}
