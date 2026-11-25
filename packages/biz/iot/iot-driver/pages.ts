// 驱动功能包入口：驱动插件列表 / 插件详情 / 驱动连接配置，装一个依赖就齐了。
//
// 页面组件路径保持与后端菜单 component 一致（`iot/plugin/index`、`iot/plugin/detail/index`），
// 宿主按菜单 component 解析即可，不需要第二份路由表。
// `iot-driver-binding/index.vue` 是不带 `v-meta` 的页面（菜单目录里没有这个 component，
// 只能按 component 直连），不要顺手给它补 `v-meta`。
export const pages = import.meta.glob('./frontend/views/**/*.{vue,tsx}')
