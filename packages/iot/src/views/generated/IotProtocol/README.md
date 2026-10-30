# 接入协议

已固化为源码：由 Studio 生成后转为人工维护，生成器默认不再覆盖。模型：`iotProtocol`。

列表使用 Studio `packages/metadata-ui` 的纯渲染组件与注入请求的 composable。
`/iot/protocol/metadata` 提供查询和列描述，现有 API 提供数据；字典和详情由宿主装配。
发布最新运行时契约后，刷新或重新查询即可采用新查询区，无需生成 Vue 源码。
