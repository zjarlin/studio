# Library

管理 Library、功能目录、模型、查询、DTO、约定文件、常量、字典、函数和 Service 契约，并提供跨资源搜索、上下文定位与生成预览。

本 feature 的路由与操作元数据位于 `catalog.convention.json`。HTTP 操作与传输类型由后端 OpenAPI 生成到 `dist/generated`；`commands.ts` 只保留输入归一化、校验和跨资源请求编排。
