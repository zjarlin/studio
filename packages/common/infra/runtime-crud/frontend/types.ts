/**
 * Avue 的 `Form` 在类型声明里是 `Component`（不是类），`InstanceType` 展不开。
 * 这里只声明本组件真正调用的两个方法：它们由 Avue 的 `initFormMethods` 在
 * `mounted` 时从内部 `el-form` 转发上来。
 */
export interface AvueFormInstance {
  validate(callback?: (valid: boolean, fields: unknown) => void): Promise<boolean>
  clearValidate(): void
}
