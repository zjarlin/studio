import { createPluginMarketRegistration } from '@zjarlin/plugin-market'
import { configureHostPermission, checkPermi, checkRole } from './host/permission.ts'
import { createPermissionChecks } from '../shared/index.ts'
import { installPermissionDirectives } from './directives.ts'
import type {} from '@zjarlin/config-center/application'
import type {} from '@zjarlin/system-auth/di'

declare module '@deepseek-ai/cordis' {
  interface Context {
    'host:permission': ReturnType<typeof createPermissionChecks>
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
    inject: ['vue-app', 'host:configuration', 'host:auth'],
    apply(ctx) {
      const { app } = ctx.get('vue-app')!
      const config = ctx.get('host:configuration')!.value
      const auth = ctx.get('host:auth')!.value
      const checks = createPermissionChecks(
        () => auth.getSessionState(),
        () => config.appConfig.dataMode === 'demo'
      )
      ctx.provide('host:permission', checks)
      ctx.effect(() => configureHostPermission(checks))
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
