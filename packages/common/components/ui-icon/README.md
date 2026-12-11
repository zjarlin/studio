# ui-icon

通用图标能力。`Icon` 通过 `@zjarlin/ui-ports` 的 `HOST_ICON_RENDERER` 绘制 iconify 图标，并保留 `svg-icon:` 雪碧图约定；`IconSelect` 是带预览的图标选择器。

```ts
import { Icon, resolveIcon } from '@zjarlin/ui-icon/icon'
import IconSelect from '@zjarlin/ui-icon/icon-select'
```

组件自己的 props、事件与截图分别在 `frontend/icon/README.md` 与 `frontend/icon-select/README.md`。

## 组件

- [Icon](./frontend/icon/README.md)
- [IconSelect](./frontend/icon-select/README.md)
