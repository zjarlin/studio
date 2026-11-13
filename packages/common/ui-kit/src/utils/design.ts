// 设计系统命名空间：组件模板里拼的类名前缀（`v-qrcode`、`v-layout-content-scrollbar`）。
// 与 SFC `<style scoped>` 里的硬编码前缀属于同一份约定，主题拆层后也没有 SCSS 变量了
// （`$namespace` / `$elNamespace` 从未在本仓存在过），改前缀就改这一处；
// 其他应用若改命名空间，用 `configureDesignVariables()` 传入或覆盖即可（当前所有应用都用 `v`）。
export interface DesignVariables {
  namespace: string
  elNamespace: string
}

/** 运行时生效的命名空间；宿主可在启动时用 `configureDesignVariables()` 覆盖。 */
export const designVariables: DesignVariables = {
  namespace: 'v',
  elNamespace: 'el'
}

/**
 * 由宿主注入自己的设计令牌（例如从 SCSS 变量读出来的 namespace），
 * 让包内组件与宿主样式继续共用同一套前缀，而不是各写死一份。
 */
export const configureDesignVariables = (next: Partial<DesignVariables>): void => {
  Object.assign(designVariables, next)
}

const variables = designVariables

export const getPrefixCls = (scope: string): string => `${variables.namespace}-${scope}`

export const useDesign = () => ({ variables, getPrefixCls })
