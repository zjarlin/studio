// IoT 页面包入口：产品与设备、插件、装配、接入与首页（`src/views/iot/`），
// 外加工单类的维修 / 保养 / 巡检 / 抄表页面（`src/views/{Repair,Maintenance,Inspection,MeterReading}/`）。
// 告警与规则已拆成独立包（`iot-alert` / `iot-rule`），不在这里。
// 工单页面的后端模块（`studio/lib/biz/iot-workorder`）已于 2026-11-13 退役，线上接口 404；
// 页面文件与 v-meta 保留，属于历史资产，详见 README「页面」一节。
// 其中维修 / 保养 / 巡检 三组共 12 个页面入口也已于 2026-11-13 在菜单层退役
// （v-meta 追加 hidden / disabled / button: false，配套 migration V20261113_180000
// 把目录、页面与 50 条按钮权限置为 status=0 / visible=false）；
// 这些表改走只读 Avue 资源：基础设施 → 数据管理（`/infra/data`）。
// 组件路径保持与后端菜单 component 一致（`iot/...` 与 `Repair/...`），
// 因此应用壳按菜单 component 解析即可，不需要第二份路由表。
export const pages = import.meta.glob('./src/views/**/*.{vue,tsx}')
