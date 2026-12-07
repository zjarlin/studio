// 驱动功能包入口：驱动连接配置页，装一个依赖就齐了。
//
// 旧「驱动插件 / 插件详情」页已随 JVM 运行时退役删除；驱动目录与 `/iot/driver`
// 端点仍在本包，TS 驱动由 `plc.register()` 注册。
// `iot-driver-binding/index.vue` 是不带 `v-meta` 的页面（菜单目录里没有这个 component，
// 只能按 component 直连），不要顺手给它补 `v-meta`。
export const pages = import.meta.glob('./frontend/views/**/*.{vue,tsx}')
