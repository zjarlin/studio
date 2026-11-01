// 工单页面包入口：保养、维修、巡检、故障上报。
// studio 把运维工单从 IoT 主体包拆到独立包，水处理这类不需要保养/维修/巡检的应用不依赖本包，
// 页面不进路由与菜单；iot-platform 继续依赖，实现仍是同一份。
export const pages = import.meta.glob('./src/views/**/*.{vue,tsx}')
