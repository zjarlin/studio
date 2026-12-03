declare global {
  type Nullable<T> = T | null
  type Recordable<T = unknown> = Record<string, T>

  interface PageParam {
    pageNo: number
    pageSize: number
  }

  interface Window {
    /**
     * 高德 JSAPI 2.0 的安全密钥。
     *
     * SDK 在 `AMapLoader.load()` 之前从这个全局读它，不是我们自己的可配项；
     * 写在组件里会让每个引用 `Map.vue` 的 `.vue` 都被迫带一条全局类型声明。
     */
    _AMapSecurityConfig: {
      securityJsCode: string
    }
  }
}

declare module 'vue' {
  export interface GlobalComponents {
    // 模板全局组件的唯一实现在 studio/packages/common/ui-kit（compat 只做注册）。
    // 类型一律 `typeof import(<真实 .vue>)['default']`：这些目录没有 barrel，
    // 写 `@ui-kit/components/high-level/auth` 解析不到文件（TS2307），也就没有命名的 `Auth` 导出。
    Auth: (typeof import('@ui-kit/components/high-level/auth/Auth.vue'))['default']
    ContentWrap: (typeof import('@ui-kit/components/high-level/content-wrap/ContentWrap.vue'))['default']
    Dialog: (typeof import('@ui-kit/components/dialog/Dialog.vue'))['default']
    Icon: (typeof import('@ui-kit/components/icon'))['Icon']
    IconSelect: (typeof import('@ui-kit/components/icon-select/IconSelect.vue'))['default']
    Pagination: (typeof import('@ui-kit/components/pagination/Pagination.vue'))['default']
    Tooltip: (typeof import('@ui-kit/components/tooltip/Tooltip.vue'))['default']
  }

}

// `ComponentCustomProperties` 必须增强 **`@vue/runtime-core`**，不能增强 `'vue'`。
//
// 原因不是风格：`ComponentPublicInstance` 本身就是 `@vue/runtime-core` 里的接口，
// 它按**同模块**的 `ComponentCustomProperties` 解析。写进 `'vue'` 的块里时，TS 会在
// `'vue'` 模块作用域里新建一个同名接口 —— 只要整个 program 里没人从 `'vue'` 再导出
// `@vue/runtime-core` 的 `ComponentCustomProperties`，这两者就是两个符号，增强静默失效。
// 它的失效还依赖「program 里恰好有谁」：宿主固定 include 的 `global.d.ts` 单独成 program
// 时是好的，一旦 program 里出现 `vue-i18n`（它自带 `declare module 'vue'` 与
// `declare module '@vue/runtime-core'` 两个块），解析就落到 `'vue'` 那一支，
// 症状是模板里的 `$hasPermi` 全部报 TS2339（实测 `iot-alert` 一个包 8 条）。
// 增强 runtime-core 时两种 program 都稳定 —— 与 vue-i18n 自己的做法一致。
declare module '@vue/runtime-core' {
  // 编译期把 v-hasPermi / v-hasRole 降级成 v-if 后，模板表达式里用到这两个全局方法。
  export interface ComponentCustomProperties {
    $hasPermi: (values: string[]) => boolean
    $hasRole: (values: string[]) => boolean
  }
}

export {}
