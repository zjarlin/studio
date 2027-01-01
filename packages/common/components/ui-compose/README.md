# ui-compose

通用组件的组合层。这里只决定子树是否创建、内容外壳结构、卡片矩阵布局、详情面板按注册表解析，以及把基础控件安装成模板全局组件。

```ts
import Auth from '@zjarlin/ui-compose/auth'
import ContentWrap from '@zjarlin/ui-compose/content-wrap'
import { installPageComponents } from '@zjarlin/ui-compose/page-components'
```

`Auth` 的权限判定来自 `@zjarlin/ui-ports/host`；详情面板通过 `@zjarlin/cordis-ext` 的贡献点解析。各组件的 props、截图和使用示例在 `frontend/components/high-level/<component>/`。

## 组件

- [Auth](./frontend/components/high-level/auth/README.md)
- [CardMatrix](./frontend/components/high-level/card-matrix/README.md)
- [ContentCard](./frontend/components/high-level/content-card/README.md)
- [ContentWrap](./frontend/components/high-level/content-wrap/README.md)
- [DetailWorkspacePanel](./frontend/components/high-level/detail-workspace-panel/README.md)
- [MatrixPage](./frontend/components/high-level/matrix-page/README.md)
- [SectionList](./frontend/components/high-level/section-list/README.md)
- [SplitPane](./frontend/components/high-level/split-pane/README.md)
