// 工单页面包（历史资产）：维修 / 保养 / 巡检 / 抄表四组页面与它们的接口。
//
// 这些页面的后端模块（`studio/lib/biz/iot-workorder`）已于 2026-11-13 整体退役，
// 线上接口 404；页面文件与 `v-meta` 保留，供「工单能力将来重建」与现有菜单行接管，
// 但菜单入口已在菜单层全部停用（详见 README「页面」一节）。
//
// 之所以独立成包而不是留在 `@zjarlin/iot-device-ui`：这四组页面与「产品与设备 / 遥测数据」
// 没有任何共享代码，混在一个包里会让「只要产品与设备」的宿主被历史资产拖住——
// 它们各自的接口前缀、依赖与验收方式都不同。独立成包后「装不装工单」是一个明确的决定。
//
// 组件路径保持与后端菜单 component 一致（`Repair/...`、`Maintenance/...`、
// `Inspection/...`、`MeterReading/...`），所以宿主按菜单 component 解析即可。
export const pages = import.meta.glob('./frontend/views/**/*.{vue,tsx}')
