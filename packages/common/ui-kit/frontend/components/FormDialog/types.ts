/** 弹窗表单的两种模式：新增与修改。 */
export type FormDialogMode = 'create' | 'update'

/** `FormDialog` 对外暴露的形状；页面用它给 `ref` 标注类型。 */
export interface FormDialogExpose {
  /** 打开弹窗：`open('create')` 新增，`open('update', id)` 修改并从 `load` 回填。 */
  open: (mode: FormDialogMode, id?: number) => Promise<void>
  /** 弹窗是否可见。 */
  visible: boolean
}
