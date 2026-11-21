// 遥测数据功能包入口：装这一个依赖，「设备遥测数据」单表查询页与只读详情就完整可用。
//
// 组件路径保持与生成器固化时的身份一致（`IotDeviceData/index`），宿主按菜单 component
// 解析即可（后端该模型的 `menu.enabled` 是 false，菜单目录里没有这个 component，
// 只能按 component 直连），不需要第二份路由表。
//
// 页面没有 `v-meta`：**不要顺手补**。page-catalog 会把 `v-meta` 采进菜单声明，
// 等于凭空多出一条侧栏菜单。本包也因此没有 `pages.config.json`（无锚点、无覆盖字段）。
//
// 独立成包而不是留在 `@zjarlin/iot-device-ui`：它与「产品与设备」零共享代码，
// 只打 `/iot/device-data/{page,get,list-by-condition}` 三个读接口。合在一起会让
// 「只要产品与设备」的宿主被一张遥测查询页拖住，也让「只读遥测」没法单独装。
export const pages = import.meta.glob('./frontend/views/**/*.{vue,tsx}')
