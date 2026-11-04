# 使用与维护

- 入口：`src/index.ts`；契约：`src/types.ts`。
- 仅依赖宿主提供的 Vue 3、Element Plus、form-create，不启动应用，不请求接口。
- `MetadataQueryBar` 使用 `v-model` 接收字段值；传入 `fields`、`searchLabel`、`resetLabel`，监听 `search` 与 `reset`。字段控件由 `metadata-query.ts` 映射成 form-create rule，宿主必须已安装 form-create。
- 字段插槽使用 form-create 的 `field-<字段名>` 约定；不要再为单个控件类型手写 Element Plus 分支。
- `MetadataTable` 接收 `columns` 和 `rows`，通过 `cell-字段名` 插槽定制显示，默认插槽追加操作列。
- 标签与按钮文案由宿主提供；字典选项使用实际值类型，不强制转换成整数。
- 生命周期、分页、权限、错误与取消请求由宿主编排，组件不持有数据缓存。
- 当前为仓库源码包，未发布 Maven 制品。集成验证在消费宿主 UI 目录执行 `pnpm typecheck` 与 `pnpm build`。
- `useMetadataPage` 接收 `metadata()`、`page(params)` 与可选的 `options(property)`；首次 `load()` 由宿主生命周期调用。`search()` 和 `reset()` 会刷新契约。错误保存到 `error` 并继续向调用方抛出，不静默吞错。
- 状态回归验证：消费宿主 UI 目录运行 `node --test ../../../studio/packages/common/metadata-ui/test/page.test.cjs`；宿主须已安装 Vue、TypeScript。
