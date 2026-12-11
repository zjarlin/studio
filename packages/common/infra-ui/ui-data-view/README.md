# ui-data-view

数据展示与控制控件。每项能力只依赖通用 UI 端口、图标和基础浮层，不读取业务服务。

```ts
import Pagination from '@zjarlin/ui-data-view/pagination'
import { Table, TableSelectForm } from '@zjarlin/ui-data-view/table'
import { createImageViewer } from '@zjarlin/ui-data-view/image-viewer'
```

错误页自带 403/404/500 资源；描述列表读取 `HOST_VIEWPORT` 决定移动端排版。各组件的详细说明与截图在 `frontend/<component>/README.md` 和同目录 `docs/` 下。

## 组件

- [Descriptions](./frontend/descriptions/README.md)
- [Error](./frontend/error/README.md)
- [ImageViewer](./frontend/image-viewer/README.md)
- [Pagination](./frontend/pagination/README.md)
- [Qrcode](./frontend/qrcode/README.md)
- [Table](./frontend/table/README.md)
