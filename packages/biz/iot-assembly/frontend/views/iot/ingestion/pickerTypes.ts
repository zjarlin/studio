/**
 * 路径选择器的候选项。
 *
 * `path` 是相对样例根的点分路径（如 `records.0.value`），`label` 是给人看的
 * 展示文案；两者不合并，因为写进运行时配置的必须是路径。
 */
export interface PathOption {
  path: string
  label: string
}
