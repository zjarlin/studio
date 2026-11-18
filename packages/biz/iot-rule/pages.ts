// 规则功能包入口：安装这一个依赖，规则引擎与数据桥接页面即完整可用。
//
// 页面路径保持与后端菜单 component 一致（iot/rule/**），宿主按菜单 component 解析。
export const pages = import.meta.glob('./frontend/views/**/*.{vue,tsx}')
