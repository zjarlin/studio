export interface LoginCardCredentials {
    user: string
    /** 使用默认租户时为 `default`；勾选多租户登录后为输入框内容。 */
    tenant: string
    password: string
}

export interface LoginCardLabels {
    user: string
    userPlaceholder: string
    userRequired: string
    password: string
    passwordPlaceholder: string
    adminPasswordPlaceholder: string
    passwordRequired: string
    tenant: string
    tenantPlaceholder: string
    tenantRequired: string
    submit: string
    multiTenant: string
    defaultTenant: string
}
