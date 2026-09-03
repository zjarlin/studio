export const BASE_MODEL_OPTIONS = [
  ['BASE_ENTITY', '基础实体'],
  ['SNOWFLAKE_ID', '雪花主键'],
  ['CREATE_TIME', '创建时间'],
  ['UPDATE_TIME', '更新时间'],
  ['AUDIT', '审计字段'],
  ['TENANT', '租户字段'],
  ['NAMESPACE', '命名空间'],
  ['NODE', '树节点'],
  ['NAMED', '名称字段'],
  ['DESCRIPTION', '描述字段'],
  ['REMARK', '备注字段'],
  ['SORT', '排序字段'],
  ['STATUS', '状态字段'],
  ['DELETED', '逻辑删除'],
  ['DELETED_TIME', '删除时间'],
  ['TREE_LEVEL', '树层级'],
  ['VERSION', '乐观锁'],
] as const

const BASE_ENTITY_COMPONENTS = new Set(['SNOWFLAKE_ID', 'CREATE_TIME', 'UPDATE_TIME', 'AUDIT'])
const NODE_COMPONENTS = new Set(['BASE_ENTITY', 'SNOWFLAKE_ID', 'NAMESPACE', 'NAMED'])

export function toggleBaseModelSelection(values: string[], model: string, selected: boolean): string[] {
  const mutuallyExclusive = model === 'DELETED'
    ? 'DELETED_TIME'
    : model === 'DELETED_TIME' ? 'DELETED' : undefined
  let next = values.filter((candidate) => candidate !== model && candidate !== mutuallyExclusive)
  if (!selected) return next
  if (model === 'BASE_ENTITY') next = next.filter((candidate) => !BASE_ENTITY_COMPONENTS.has(candidate))
  else if (BASE_ENTITY_COMPONENTS.has(model)) next = next.filter((candidate) => candidate !== 'BASE_ENTITY')
  if (model === 'NODE') next = next.filter((candidate) => !NODE_COMPONENTS.has(candidate))
  else if (NODE_COMPONENTS.has(model)) next = next.filter((candidate) => candidate !== 'NODE')
  return [...next, model]
}
