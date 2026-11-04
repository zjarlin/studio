# 元数据页面组件

Vue 3、Element Plus 与 form-create 的纯渲染组件；不导入宿主请求、权限、字典或业务 API。
通过 `src/index.ts` 消费源码，宿主负责取得页面契约并解析字典选项。
查询区把字段描述映射为 form-create rule，接收受控值并发出 search/reset 意图；
表格接收列和数据。字段槽沿用 form-create 的 `field-<name>`，单元格与操作列允许通过插槽扩展。

宿主须先按现有 `ui/src/plugins/formCreate` 安装 form-create 与 Element Plus 组件。

维护与验证入口见 [AGENTS.md](AGENTS.md)。

`useMetadataPage({ metadata, page, options })` 由宿主注入请求与字典解析。
首次加载与查询、重置时重新取得契约，丢弃已删除的查询参数，并隔离过期请求。
后端契约版本为 1，接口为对应实体路径的 `GET /metadata`，沿用该资源的 REST 权限；
不会调用 Studio 编辑接口。修改元数据后需按既有流程发布运行时契约并重启后端，
无需重新生成业务 Vue 页面。详情、权限按钮和树选择由业务页组合。

验证：在消费宿主 UI 目录运行 `node --test ../../../studio/packages/common/metadata-ui/test/page.test.cjs`。
类型检查：同一目录运行 `pnpm run typecheck:metadata-ui`。
