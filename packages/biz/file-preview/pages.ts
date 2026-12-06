// 万能预览页面包入口：装这一个依赖，「文件预览」工作台即完整可用。
//
// 页面 URL 由文件位置承担：`frontend/views/file-preview/index.vue` → `/file-preview`，
// 目录「基础设施」由 `v-meta.parentName` 声明。改中文名不改 URL。
export const pages = import.meta.glob('./frontend/views/**/*.{vue,tsx}')
