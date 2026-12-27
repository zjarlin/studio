// 宿主认证端口的读取接缝已移到基础设施包：布局、菜单、DevTools 与插件市场
// 都从 `@zjarlin/ui-ports/host/auth` 读取，不需要把本功能包变成编译期依赖。
// 这里保留 `system-auth/port` 出口，兼容已有业务包的 import。
export * from '@zjarlin/ui-ports/host/auth'
