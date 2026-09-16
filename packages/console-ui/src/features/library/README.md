# Library

管理 Library、功能目录、模型、查询、DTO、约定文件、常量、字典、函数和 Service 契约，并提供跨资源搜索、上下文定位与生成预览。

本 feature 的路由与操作元数据位于 `catalog.convention.json`。HTTP 操作与传输类型由后端 OpenAPI 生成到 `dist/generated`；`commands.ts` 只保留输入归一化、校验和跨资源请求编排。

模型的 Controller 路由提供“显示名称”，保存到 `routeConfig.displayName`。前端生成器用它生成菜单、列表、分类树和编辑标题；空配置使用模型名称。类名、模型编码和路径独立维护，不能由显示名称重命名。

`workspace-layout-editor.tsx` 配置聚合工作台首图字段、图片位置和摘要列数，保留原摘要与子页签；保存后重新生成应用页面生效。
