// 遥测数据功能包入口：装这一个依赖，「设备遥测数据」单表查询页与只读详情就完整可用。
//
// 组件路径保持与生成器固化时的身份一致（`iot-device-data/index`），宿主按菜单 component
// 解析即可（后端该模型的 `menu.enabled` 是 false，菜单目录里没有这个 component，
// 只能按 component 直连），不需要第二份路由表。
//
// 页面没有 `v-meta`：**不要顺手补**。page-catalog 会把 `v-meta` 采进菜单声明，
// 等于凭空多出一条侧栏菜单。本包的页面组件由调用方按 component 直连，不进菜单目录。
//
// 独立成包而不是留在 `@zjarlin/iot-device-ui`：它与「产品与设备」零共享代码，
// 只依赖 `/iot/device-data/{page,get,list-by-condition}` 三个读接口。
//
// 同一个包的 `./standalone` 是独立 npm 形态：一行 render + 一行注册路由，
// 数据来自调用方实现的 `DeviceCollectionSpi`（见 README）。
export const pages = import.meta.glob('./frontend/views/**/*.{vue,tsx}')
