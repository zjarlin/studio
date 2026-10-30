// IoT 页面包入口：产品与设备、告警、规则、插件、装配、工单、接入与首页。
// 组件路径保持与后端菜单 component 一致（iot/... 与 generated/Iot...），
// 因此应用壳按菜单 component 解析即可，不需要第二份路由表。
export const pages = import.meta.glob('./src/views/**/*.{vue,tsx}')
