// 隧道门户页面包入口：装这一个依赖，「基础设施 → 隧道门户」即完整可用。
//
// 页面 URL 由文件位置承担：`frontend/views/tunnel/index.vue` → `/tunnel`，
// 目录「基础设施」由 `v-meta.parentName` 声明。
export const pages = import.meta.glob('./frontend/views/**/*.{vue,tsx}')
