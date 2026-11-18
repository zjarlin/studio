// 产品与设备功能包入口：装这一个依赖，「物联网 → 产品与设备」（左产品树 / 右设备列表、
// 分类维护、产品与设备详情工作台）就完整可用。
//
// 组件路径保持与后端菜单 component 一致（`iot/assets/index`），所以宿主按菜单
// component 解析即可，不需要第二份路由表，也不需要引用包内任何深层文件。
//
// 本包**只有这一个功能**。以下能力各自是独立功能包，装不装是明确的决定：
//   * 设备遥测数据     → `@zjarlin/iot-data-ui`（`IotDeviceData/index`，无菜单锚点，
//                        只打 `/iot/device-data` 三个读接口）
//   * 物联网概览       → `@zjarlin/iot-overview-ui`（`iot/home/index`，带 echarts）
//   * 装配工作台/接入  → `@zjarlin/iot-assembly-ui`（无菜单页面，只有详情页签 SPI）
//   * 驱动插件/连接    → `@zjarlin/iot-driver-ui`（`iot/plugin/index`、`iot/plugin/detail/index`）
//   * 告警配置/记录/接收人 → `@zjarlin/iot-alert-ui`
//   * 规则引擎/数据桥接     → `@zjarlin/iot-rule-ui`
//   * 维修/保养/巡检/抄表   → `@zjarlin/iot-workorder-ui`（历史资产，菜单已停用）
//
// 唯一的跨包引用是 `views/iot/assets/AssetsWorkspace.vue`，它从
// `@iot-assembly/views/iot/assembly/public` 取组件库抽屉 —— 走的是对方切片公开入口，
// 门禁第 5 条允许的唯一形态。
//
// 页面的功能字段（`path` 等）不在 `.vue` 里写：`v-meta` 只有 `parentName` + `name`，
// 覆盖项写在本包根 `pages.config.json`（`iot/assets/index` → `/iot/device`）。
export const pages = import.meta.glob('./frontend/views/**/*.{vue,tsx}')
