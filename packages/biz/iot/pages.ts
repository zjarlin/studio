// IoT 页面包入口：产品与设备、告警、规则、插件、装配、接入与首页。
// 保养/维修/巡检/故障上报的 studio 工单壳已退役；巡检管理使用宿主 ui/src/views/Inspection 的既有页面，
// 本包不再包含工单页面。
// 组件路径保持与后端菜单 component 一致（iot/... 与 IotXxx/index），
// 因此应用壳按菜单 component 解析即可，不需要第二份路由表。
export const pages = import.meta.glob('./src/views/**/*.{vue,tsx}')
