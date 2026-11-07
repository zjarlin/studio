# ui-kit

跨应用复用的基础 UI 与类型工具，**唯一实现**在 `studio/packages/common/ui-kit`：

- `components/UploadFile`（`UploadFile`/`UploadImg`/`UploadImgs` + `useUpload`）
- `components/ImageViewer`（`createImageViewer`）
- `components/Map`（高德选点）
- `components/Drawer`
- `components/NavigationMenu`（菜单树、菜单项与搜索，见[使用说明](src/components/NavigationMenu/README.md)）
- `utils/is`、`utils/propTypes`、`utils/id`、`utils/i18n`（宿主词条优先、内置中文兜底）

引用方式（包内统一走 `@ui-kit/*`）：

```ts
import { UploadImg } from '@ui-kit/components/UploadFile'
import AMap from '@ui-kit/components/Map/index.vue'
import Drawer from '@ui-kit/components/Drawer/index.vue'
```

上传组件不 import 宿主模块：文件接口由宿主在创建应用时注入，未注入时组件会给出明确报错。

```ts
import * as FileApi from '@/api/infra/file'
import { UPLOAD_FILE_API } from '@ui-kit/components/UploadFile/src/useUpload'

app.provide(UPLOAD_FILE_API, FileApi)
```

提示消息直接使用 `element-plus`，按钮文案优先复用宿主安装的 `vue-i18n` 词条、缺失时用组件内置中文文案；
`ImageViewer` 依赖的 `@/utils/is` 已随包下沉，不需要宿主再复制。

导航组件独立消费 props/slots 并发出选择事件，不依赖以上宿主接口、store、路由或国际化实例。
