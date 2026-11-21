declare global {
  type Nullable<T> = T | null
  type Recordable<T = unknown> = Record<string, T>
  type DictDataType = import('../utils/dict').DictDataType

  interface PageParam {
    pageNo: number
    pageSize: number
  }

  /** 通用回调签名：@ui-kit/utils/tree 的谓词与转换函数沿用全局 Fn。 */
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- 与 ui-kit 的 tree 工具签名一致
  interface Fn<T = any> {
    (...arg: T[]): T
  }

  interface Tree {
    id: number | string
    name: string
    label?: string
    parentId?: number | string
    children?: Tree[]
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
    // 写 `@ui-kit/components/Auth` 解析不到文件（TS2307），也就没有命名的 `Auth` 导出。
    Auth: (typeof import('@ui-kit/components/Auth/Auth.vue'))['default']
    ContentWrap: (typeof import('@ui-kit/components/ContentWrap/ContentWrap.vue'))['default']
    Dialog: (typeof import('@ui-kit/components/Dialog/Dialog.vue'))['default']
    DictTag: (typeof import('@ui-kit/components/DictTag/DictTag.vue'))['default']
    Icon: (typeof import('@ui-kit/components/Icon'))['Icon']
    IconSelect: (typeof import('@ui-kit/components/IconSelect/IconSelect.vue'))['default']
    Pagination: (typeof import('@ui-kit/components/Pagination/Pagination.vue'))['default']
    Tooltip: (typeof import('@ui-kit/components/Tooltip/Tooltip.vue'))['default']
  }

  // 编译期把 v-hasPermi / v-hasRole 降级成 v-if 后，模板表达式里用到这两个全局方法。
  export interface ComponentCustomProperties {
    $hasPermi: (values: string[]) => boolean
    $hasRole: (values: string[]) => boolean
  }
}

export {}
