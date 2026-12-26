// SQL 工作台页面包入口：`frontend/views/**` 下每个 `.vue` 是一个页面，
// 路径按文件位置推导（`views/infra/sql-workbench/index.vue` → `/infra/sql-workbench`）。
export const pages = import.meta.glob('./frontend/views/**/*.{vue,tsx}')
