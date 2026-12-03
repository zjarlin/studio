// 只认切片入口 `**/index.vue`：同目录的 `DocBlocks.vue` / `DocInline.vue` 是渲染件，
// 不是菜单页（它们没有 `v-meta`，收进来只会让页面目录多两条无名记录）。
export const pages = import.meta.glob('./frontend/views/**/index.vue')
