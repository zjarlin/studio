/**
 * 宿主权限端口模块。
 *
 * 页面包不得 import 应用壳的 `@/utils/permission` 或 `vue-router` 的权限守卫；
 * 宿主把 `checkPermi` / `checkRole` 绑定到 `HOST_PERMISSION`。
 *
 * 判定函数本身是同步的：它在渲染 / 计算属性里被调用时会读到宿主会话的响应式状态
 * （会话是 `shallowRef`），所以权限刷新后模板会重新求值。
 *
 * ## 为什么端口模块在 `ui-kit` 而不是 `system-permission`
 *
 * 最低使用方是本包：`@ui-kit/components/high-level/auth` 与 `@ui-kit/host` 的 60+ 处导入都在
 * 这里取判定。契约在 `../../shared/permission.ts`，端口模块必须与它同包，否则
 * `common/ui-kit → system/system-permission` 就是上行边（违反「common 不得反向依赖
 * system」`studio/packages/README.md`），并与另外几条上行边一起构成多包环。
 *
 * 那条环已经把「字典」那一支拆出去了（`shared/dict.ts` 与 `frontend/utils/dict.ts`
 * 现归 `@zjarlin/system-dict-ui`），剩下的权限这一支仍停在这里 —— 因为
 * `@ui-kit/components/high-level/auth` 就在本包，端口必须与最低使用方同侧。
 *
 * 绑定实现仍在 `@zjarlin/system-permission` 的 `cordis-plugin`（它向下 import 本模块，
 * 方向正确）；`@zjarlin/system-permission/gates` 按原路径 re-export，既存导入不用改。
 */
import { computed, shallowRef, type ComputedRef } from 'vue'
import { onResolverChange, resolveService } from '@zjarlin/cordis-ext/resolver'
import { HOST_PERMISSION, type HostPermissionPort } from '../../shared/permission.ts'

export type { HostPermissionPort } from '../../shared/permission.ts'

const denied: HostPermissionPort = { checkPermi: () => false, checkRole: () => false }
const port = shallowRef<HostPermissionPort>(resolveService(HOST_PERMISSION) ?? denied)

/** 权限实现更换后重新指向新对象（`HOST_PERMISSION` 绑定由 system-permission 插件完成）。 */
onResolverChange(() => {
  port.value = resolveService(HOST_PERMISSION) ?? denied
})

export const checkPermi = (values: string[]): boolean => port.value.checkPermi(values)

export const checkRole = (values: string[]): boolean => port.value.checkRole(values)

/** 单个值或数组都接受；模板里 `permi="a"` 与 `:permi="['a','b']"` 等价。 */
export type PermissionValues = string | string[]

export interface PermissionGate {
  /** 需要的权限，任一命中即可。 */
  permi?: PermissionValues
  /** 需要的角色，任一命中即可（超管始终放行）。 */
  role?: PermissionValues
}

const toList = (value: PermissionValues | undefined): string[] =>
  value === undefined ? [] : Array.isArray(value) ? value : [value]

/** 与 `<Auth>` 组件同一套判定规则：`permi` / `role` 都写时两者都要满足。 */
export const allows = (gate: PermissionGate): boolean => {
  const permi = toList(gate.permi)
  const role = toList(gate.role)
  if (permi.length === 0 && role.length === 0) {
    return true
  }
  return (permi.length === 0 || checkPermi(permi)) && (role.length === 0 || checkRole(role))
}

/**
 * 响应式权限判定（`useRole()` 这一类 hook 的统一入口）。
 *
 * ```ts
 * const { hasPermi, hasRole } = usePermission()
 * const canEdit = hasPermi('system:user:update') // ComputedRef<boolean>
 * ```
 * 模板里直接 `v-if="canEdit"`（ref 自动解包），脚本里用 `canEdit.value`。
 */
export interface PermissionHooks {
  hasPermi: (values: PermissionValues) => ComputedRef<boolean>
  hasRole: (values: PermissionValues) => ComputedRef<boolean>
  can: (gate: PermissionGate) => ComputedRef<boolean>
}

export function usePermission(): PermissionHooks {
  return {
    hasPermi: (values) => computed(() => checkPermi(toList(values))),
    hasRole: (values) => computed(() => checkRole(toList(values))),
    can: (gate) => computed(() => allows(gate))
  }
}

/**
 * `useRole()` 是 `usePermission()` 的别名，只为沿用它处模板的写法：
 * 两者返回同一组判定，`hasRole` 只是更贴合「按角色放行」的读法。
 */
export const useRole = usePermission
