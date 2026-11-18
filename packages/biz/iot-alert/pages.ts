// 告警功能包入口：安装这一个依赖，告警的配置/记录/推送人页面与实时通道就齐了。
//
// 页面路径保持与后端菜单 component 一致（iot/alert/**），所以宿主按菜单 component
// 解析即可；应用壳不需要第二份路由表，也不需要再引用包内任何深层文件。
export const pages = import.meta.glob('./frontend/views/**/*.{vue,tsx}')
