# ui-kit

跨应用复用的基础 UI 与类型工具，**唯一实现**在 `studio/packages/common/ui-kit`：

- `components/UploadFile`（`UploadFile`/`UploadImg`/`UploadImgs` + `useUpload`）
- `components/ImageViewer`（`createImageViewer`）
- `components/Map`（高德选点）
- `components/Drawer`
- `components/NavigationMenu`（菜单树、菜单项与搜索，见[使用说明](src/components/NavigationMenu/README.md)）
- `utils/is`、`utils/propTypes`、`utils/id`

引用方式（包内统一走 `@ui-kit/*`）：

```ts
import { UploadImg } from '@ui-kit/components/UploadFile'
import AMap from '@ui-kit/components/Map/index.vue'
import Drawer from '@ui-kit/components/Drawer/index.vue'
```

上传等既有组件需要宿主提供 `@/api/infra/file`、`@/config/axios`、`@/hooks/web/useMessage`、
`@/config`（`appConfig.apiBase`）与 `vue-types` 依赖；`CreateImageViewer` 依赖
`@/utils/is` 已随包下沉，不需要宿主再复制。

导航组件独立消费 props/slots 并发出选择事件，不依赖以上宿主接口、store、路由或国际化实例。
