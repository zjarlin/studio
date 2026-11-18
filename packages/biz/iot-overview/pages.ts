// 概览功能包入口：装这一个依赖，「物联网 → 概览」就完整可用（页面 + 统计接口 + 图表）。
//
// 页面组件路径保持与后端菜单 component 一致（`iot/home/index`），所以宿主按菜单
// component 解析即可，不需要第二份路由表，也不需要引用包内任何深层文件。
//
// 概览是独立包而不是 `iot` 的一个切片：它只依赖 `@ui-kit` 与 `echarts`，与
// 「产品与设备 / 遥测数据」零代码耦合。合在一起会让「只想用产品与设备」的宿主
// 白白背上 echarts 的体积。
export const pages = import.meta.glob('./frontend/views/**/*.{vue,tsx}')
