# Studio UI Build

构建 `apps/console` 下的 React Studio。页面由 `packages/console-ui` 提供，构建器扫描宿主壳与页面包中的 `catalog.convention.json`，通过共用契约合并、校验和排序后，打包为 `META-INF/code-studio/catalog.json`。该资源是后端目录、数据库覆盖和权限过滤的唯一结构来源。
