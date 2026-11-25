// 页面包入口：{vue,tsx} 由 import.meta.glob 静态收集，
// 菜单 component 由文件位置推导（v-meta 只写 parentName + name）。
export const pages = import.meta.glob('./frontend/views/**/*.{vue,tsx}')
