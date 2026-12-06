// 随心记页面包入口：安装这一个依赖，「随心记」工作台即完整可用。
//
// 页面 URL 由文件位置承担：`frontend/views/memory/index.vue` → `/memory`，
// 目录「知识工具」由 `v-meta.parentName` 声明。改中文名不改 URL。
export const pages = import.meta.glob('./frontend/views/**/*.{vue,tsx}')
