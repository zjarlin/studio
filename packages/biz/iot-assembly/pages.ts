// 装配功能包入口：装这一个依赖，装配工作台（物模型 / 组件 / 连接 / 接入映射 / 动作 /
// 事件 / 实时数据 / 采集历史）与「协议接入」面板就同时到位。
//
// 包里有两个功能切片，对外各自只暴露 `public.ts`：
//   * `views/iot/assembly/public.ts`：详情页签注册（`installAssemblyPanels`）、
//     组件库抽屉、文案包；
//   * `views/iot/ingestion/public.ts`：协议接入面板（装配页的「接入」页签消费它）。
//
// 组件路径保持与后端菜单 component 一致（`iot/assembly/**`、`iot/device` 详情页签），
// 宿主按菜单 component 解析即可。
export const pages = import.meta.glob('./frontend/views/**/*.{vue,tsx}')
