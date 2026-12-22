/** 低代码页面动作的作用域：工具栏动作不绑定行，行动作必须拿到当前记录。 */
export type LowCodeActionScope = 'toolbar' | 'row'

/** 动作处理器只暴露契约标识，脚本代码本身不进入页面元数据。 */
export type LowCodeActionBinding = {
  kind: 'online-code' | 'host-action'
  target: string
}

export type LowCodeActionDefinition = {
  id: string
  name: string
  permission: string
  scope: LowCodeActionScope
  binding: LowCodeActionBinding
  icon?: string
  order?: number
  hidden?: boolean
  confirm?: string
}

export type LowCodeActionExecution = {
  ok?: boolean
  message?: string
  refresh?: boolean
  data?: unknown
}

const actionIdPattern = /^[a-z][a-z0-9_-]{0,63}$/
const permissionPattern = /^[A-Za-z0-9*_.:/-]+$/
const bindingTargetPattern = /^[A-Za-z][A-Za-z0-9_.:/-]{0,127}$/
const reservedActionIds = new Set(['create', 'update', 'delete'])

/** 动作标识是角色授权和运行期调用的对齐键，改展示名称时不能跟着变。 */
export function actionDefinitionErrors(input: unknown): string[] {
  if (!Array.isArray(input)) return ['actions 必须是数组']
  if (input.length > 50) return ['页面动作不能超过 50 个']
  const errors: string[] = []
  const ids = new Set<string>()
  for (const [index, raw] of input.entries()) {
    const item = raw && typeof raw === 'object' ? raw as Record<string, unknown> : {}
    const label = `第 ${index + 1} 个动作`
    if (typeof item.id !== 'string' || !actionIdPattern.test(item.id)) {
      errors.push(`${label}的 id 不合法`)
    } else if (reservedActionIds.has(item.id)) {
      errors.push(`${label}使用了内置动作标识 ${item.id}`)
    } else if (ids.has(item.id)) {
      errors.push(`动作 id ${item.id} 重复`)
    } else {
      ids.add(item.id)
    }
    if (typeof item.name !== 'string' || !item.name.trim() || item.name.length > 64) {
      errors.push(`${label}的 name 必填且不超过 64 字`)
    }
    if (typeof item.permission !== 'string' || !permissionPattern.test(item.permission.trim())) {
      errors.push(`${label}必须声明权限码，按钮不能绕过授权`)
    }
    if (item.scope !== undefined && item.scope !== 'toolbar' && item.scope !== 'row') {
      errors.push(`${label}的 scope 只支持 toolbar 或 row`)
    }
    if (item.hidden !== undefined && typeof item.hidden !== 'boolean') {
      errors.push(`${label}的 hidden 必须是布尔值`)
    }
    if (item.icon !== undefined && typeof item.icon !== 'string') {
      errors.push(`${label}的 icon 必须是字符串`)
    }
    if (item.order !== undefined && (typeof item.order !== 'number' || !Number.isFinite(item.order))) {
      errors.push(`${label}的 order 必须是有限数字`)
    }
    if (item.confirm !== undefined && (typeof item.confirm !== 'string' || item.confirm.length > 200)) {
      errors.push(`${label}的 confirm 不能超过 200 字`)
    }
    const binding = item.binding && typeof item.binding === 'object' ? item.binding as Record<string, unknown> : null
    if (!binding) {
      errors.push(`${label}必须绑定处理器`)
      continue
    }
    if (binding.kind !== 'online-code' && binding.kind !== 'host-action') {
      errors.push(`${label}的 binding.kind 只支持 online-code 或 host-action`)
    }
    if (typeof binding.target !== 'string' || !bindingTargetPattern.test(binding.target)) {
      errors.push(`${label}的 binding.target 不合法`)
    }
    if ('code' in item || 'source' in item) {
      errors.push(`${label}不能内嵌代码，请绑定 online-code 或 host-action`)
    }
  }
  return errors
}

/** 把通过校验的动作收窄为运行期结构，默认按行执行并保留稳定标识。 */
export function normalizeActions(input: unknown): LowCodeActionDefinition[] {
  if (!Array.isArray(input) || actionDefinitionErrors(input).length) return []
  return input.map((raw): LowCodeActionDefinition => {
    const item = raw as Record<string, unknown>
    const binding = item.binding as Record<string, unknown>
    const scope: LowCodeActionScope = item.scope === 'toolbar' ? 'toolbar' : 'row'
    return {
      id: item.id as string,
      name: (item.name as string).trim(),
      permission: (item.permission as string).trim(),
      scope,
      binding: {
        kind: binding.kind as LowCodeActionBinding['kind'],
        target: binding.target as string,
      },
      ...(typeof item.icon === 'string' && item.icon ? { icon: item.icon } : {}),
      ...(typeof item.order === 'number' ? { order: item.order } : {}),
      ...(typeof item.hidden === 'boolean' ? { hidden: item.hidden } : {}),
      ...(typeof item.confirm === 'string' && item.confirm.trim() ? { confirm: item.confirm.trim() } : {}),
    }
  }).sort((left, right) => (left.order ?? 0) - (right.order ?? 0))
}
