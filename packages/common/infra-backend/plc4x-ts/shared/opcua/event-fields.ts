/**
 * 把事件选择字段拆成 OPC UA 浏览路径。
 *
 * `ConditionId` 是 node-opcua 的条件实例特殊选择，不按浏览路径解析；其余字段
 * 用 `/` 分段。空字段或任意空段都会让服务端返回 `BadBrowseNameInvalid`，因此
 * 在保存期与建订前都要用这同一份判据拒绝。
 */
export function opcUaEventBrowsePath(field: string): readonly string[] | null {
  if (field === 'ConditionId') return null
  const segments = field.split('/')
  if (segments.some((segment) => segment === '')) {
    throw new Error(`OPC UA 事件字段不能包含空浏览路径段：${field}`)
  }
  return segments
}
