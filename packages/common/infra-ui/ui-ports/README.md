# ui-ports

通用 UI 控件共同使用的宿主端口。这里放端口契约、读取门面和编译期绑定插件，不产出组件像素，也不聚拢业务服务。

## 边界

- `shared/` 放 `HOST_MESSAGE`、`HOST_PERMISSION`、`HOST_STORAGE`、`HOST_VIEWPORT`、`HOST_ICON_RENDERER` 的契约。
- `frontend/host/` 放消费侧门面，例如 `useMessage()`、`useCache()`、`checkPermi()`、`mobile`。
  顶栏图标贡献点 `HeaderContribution` 也在 `frontend/host/header.ts`，让壳与可装卸功能包都只向下依赖 ui-ports，不必互相 import。
- `frontend/di.ts` 与根 `di.ts` 注册存储、视口与图标渲染插件。
- 领域服务 token 继续放在各自功能包的 `shared/`，这里不提供通用 `core`，也不转存账号、导航或系统服务。
- `UploadFileApi` 是上传控件的最小契约，放在 `shared/upload.ts`；实现由文件功能包绑定。

## 入口

```ts
import { checkPermi, HeaderContribution, useMessage } from '@zjarlin/ui-ports/host'
import { createViewportMobile, HOST_VIEWPORT } from '@zjarlin/ui-ports/host/viewport'
import { HOST_STORAGE } from '@zjarlin/ui-ports/shared/storage'
import { HostViewportCompiletimePlugin } from '@zjarlin/ui-ports/di'
```
