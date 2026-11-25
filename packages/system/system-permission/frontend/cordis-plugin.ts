import type { } from '@studio/common/infra/config-center/frontend/application.ts'
import { createPluginMarketRegistration } from '@zjarlin/plugin-market'
import type { } from '@zjarlin/system-auth/di'
import { HOST_PERMISSION, createPermissionChecks, type HostPermissionPort } from '../shared/index.ts'
import { installPermissionDirectives } from './directives.ts'
import { checkPermi, checkRole } from './host/permission.ts'

declare module '@deepseek-ai/cordis' {
    interface Context {
        'host:permission': HostPermissionPort
        hostPermission: HostPermissionPort
    }
}

export default createPluginMarketRegistration({
    id: 'host/global-properties',
    name: '权限运行时',
    description: '为页面模板提供权限与角色判断。',
    category: 'system',
    publisher: '内置平台',
    builtIn: true,
    plugin: {
        name: 'host/global-properties',
        // `di` 是 InversifyBridge 的服务名：`ctx.di` 只能通过 inject 声明后访问。
        inject: ['di', 'vue-app', 'host:configuration', 'host:auth'],
        apply(ctx) {
            const { app } = ctx.get('vue-app')!
            const config = ctx.get('host:configuration')!.value
            const auth = ctx.get('host:auth')!.value
            const checks = createPermissionChecks(
                () => auth.getSessionState(),
                () => config.appConfig.dataMode === 'demo'
            )
            // 历史声明是 `ctx.get('host:permission')` 直接拿到 checks（没有 `.value`）。
            ctx.di.bindInstance(HOST_PERMISSION, checks, { cordisValue: (value) => value })
            installPermissionDirectives(app)
            const globals = app.config.globalProperties
            const previousPermi = globals.$hasPermi
            const previousRole = globals.$hasRole
            globals.$hasPermi = checkPermi
            globals.$hasRole = checkRole
            return () => {
                if (previousPermi === undefined) Reflect.deleteProperty(globals, '$hasPermi')
                else globals.$hasPermi = previousPermi
                if (previousRole === undefined) Reflect.deleteProperty(globals, '$hasRole')
                else globals.$hasRole = previousRole
            }
        }
    }
})
