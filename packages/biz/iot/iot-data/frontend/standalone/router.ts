import type { Component } from 'vue'

/**
 * 一条可直接交给 `vue-router` 的 `addRoute()` 的记录。
 *
 * 这里不 import `vue-router` 的类型：`vue-router` 是可选 peer，只用 `render()` 的消费方
 * 不该因为类型声明被迫安装它。真实 `Router` 的结构与下面的 {@link IotDataRouter} 兼容。
 */
export interface IotDataRouteRecord {
  path: string
  name: string
  component: Component
  meta?: Record<string, unknown>
}

/** 注册路由只需要这三个方法；`vue-router` 的 `Router` 天然满足。 */
export interface IotDataRouter {
  addRoute(route: IotDataRouteRecord): () => void
  hasRoute(name: string): boolean
  removeRoute(name: string): void
}

export interface IotDataRouteOptions {
  /** 路由地址；缺省 `/iot/device-data`。 */
  readonly path?: string
  /** 路由名；缺省 `IotDeviceData`。重复注册时先摘掉旧记录。 */
  readonly name?: string
  /** 页面标题；同时写进 `meta.title`。 */
  readonly title?: string
  readonly meta?: Record<string, unknown>
  readonly component: Component
}

/**
 * 生成一条可直接 `router.addRoute()` 的记录。
 *
 * 路由记录**不带**菜单语义：它不写 `hidden` / `permission`，也不假设消费方用哪套
 * 侧栏。要不要显示在菜单里由消费方的导航层决定；本库只保证 URL 能打开页面。
 */
export function createIotDataRoute(options: IotDataRouteOptions): IotDataRouteRecord {
  return {
    path: options.path ?? '/iot/device-data',
    name: options.name ?? 'IotDeviceData',
    component: options.component,
    meta: {
      title: options.title ?? '设备遥测数据',
      ...options.meta
    }
  }
}

/** 幂等注册：同名路由已存在时先移除，避免热更新/重复调用叠出两条。 */
export function registerIotDataRoute(router: IotDataRouter, options: IotDataRouteOptions): () => void {
  const name = options.name ?? 'IotDeviceData'
  if (router.hasRoute(name)) router.removeRoute(name)
  return router.addRoute(createIotDataRoute(options))
}
