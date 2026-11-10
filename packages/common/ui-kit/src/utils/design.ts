// 设计系统命名空间：与宿主 `ui/src/styles/variables.scss` 的 `$namespace` / `$elNamespace` 对齐。
// 组件类名沿用同一套前缀，搬进 ui-kit 后宿主样式不需要改；其他应用若改命名空间，
// 在这一处传入或覆盖即可（当前所有应用都用 `v`）。
export interface DesignVariables {
  namespace: string
  elNamespace: string
}

const variables: DesignVariables = {
  namespace: 'v',
  elNamespace: 'el'
}

export const getPrefixCls = (scope: string): string => `${variables.namespace}-${scope}`

export const useDesign = () => ({ variables, getPrefixCls })
