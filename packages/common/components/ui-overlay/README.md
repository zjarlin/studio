# ui-overlay

无头基础组件与受控浮层。`Ui*` 组件只声明跨视觉库共享的 props、事件与插槽；`Dialog`、`Drawer`、`Tooltip`、`Backtop` 等兼容入口也委托给当前皮肤。`ContextMenu` 负责视口夹边与命令回传，`XButton` 提供带图标的按钮变体。

```ts
import Dialog from '@zjarlin/ui-overlay/dialog'
import Drawer from '@zjarlin/ui-overlay/drawer'
import { ContextMenu, type ContextMenuItem } from '@zjarlin/ui-overlay/context-menu'
import { XButton } from '@zjarlin/ui-overlay/x-button'
import { UiButton } from '@zjarlin/ui-overlay/ui-button'
import { UiDialog } from '@zjarlin/ui-overlay/ui-dialog'
import { UiDrawer } from '@zjarlin/ui-overlay/ui-drawer'
import { UiTooltip } from '@zjarlin/ui-overlay/ui-tooltip'
import { UiBacktop } from '@zjarlin/ui-overlay/ui-backtop'
import { UiSkinRegistry, UiSkinPlugin, useUiSkin } from '@zjarlin/ui-overlay/ui-skin'
```

每个组件的 props、事件和截图仍在自己的 `frontend/<component>/` 目录。

## 组件库皮肤

`UiButton`、`UiDialog`、`UiDrawer`、`UiTooltip`、`UiBacktop` 等无头组件不直接 import 视觉库，而是从独立适配器包注册的当前皮肤取实现；
皮肤注册表由 `@zjarlin/ui-overlay/ui-skin` 提供，设置中心「组件库风格」从注册表读取已安装适配器（例如 Element Plus 或 Blender），切换后动态生效。

## 组件

- [Backtop](./frontend/backtop/README.md)
- [BrandIcon](./frontend/brand-icon/README.md)
- [ContextMenu](./frontend/context-menu/README.md)
- [Dialog](./frontend/dialog/README.md)
- [Drawer](./frontend/drawer/README.md)
- [Tooltip](./frontend/tooltip/README.md)
- [XButton](./frontend/x-button/README.md)
- [UiButton](./frontend/ui-button/README.md)
- [UiDialog](./frontend/ui-dialog/README.md)
- [UiDrawer](./frontend/ui-drawer/README.md)
- [UiTooltip](./frontend/ui-tooltip/README.md)
- [UiBacktop](./frontend/ui-backtop/README.md)
- [UI 皮肤](./frontend/ui-skin/README.md)

- [`ui-alert`](./frontend/ui-alert/README.md)
- [`ui-autocomplete`](./frontend/ui-autocomplete/README.md)
- [`ui-avatar`](./frontend/ui-avatar/README.md)
- [`ui-breadcrumb`](./frontend/ui-breadcrumb/README.md)
- [`ui-breadcrumb-item`](./frontend/ui-breadcrumb-item/README.md)
- [`ui-button-group`](./frontend/ui-button-group/README.md)
- [`ui-card`](./frontend/ui-card/README.md)
- [`ui-cascader`](./frontend/ui-cascader/README.md)
- [`ui-checkbox`](./frontend/ui-checkbox/README.md)
- [`ui-checkbox-button`](./frontend/ui-checkbox-button/README.md)
- [`ui-checkbox-group`](./frontend/ui-checkbox-group/README.md)
- [`ui-col`](./frontend/ui-col/README.md)
- [`ui-collapse-transition`](./frontend/ui-collapse-transition/README.md)
- [`ui-color-picker`](./frontend/ui-color-picker/README.md)
- [`ui-date-picker`](./frontend/ui-date-picker/README.md)
- [`ui-descriptions`](./frontend/ui-descriptions/README.md)
- [`ui-descriptions-item`](./frontend/ui-descriptions-item/README.md)
- [`ui-divider`](./frontend/ui-divider/README.md)
- [`ui-dropdown`](./frontend/ui-dropdown/README.md)
- [`ui-dropdown-item`](./frontend/ui-dropdown-item/README.md)
- [`ui-dropdown-menu`](./frontend/ui-dropdown-menu/README.md)
- [`ui-empty`](./frontend/ui-empty/README.md)
- [`ui-form`](./frontend/ui-form/README.md)
- [`ui-form-item`](./frontend/ui-form-item/README.md)
- [`ui-icon`](./frontend/ui-icon/README.md)
- [`ui-icon-button`](./frontend/ui-icon-button/README.md)
- [`ui-icon-text-button`](./frontend/ui-icon-text-button/README.md)
- [`ui-image-viewer`](./frontend/ui-image-viewer/README.md)
- [`ui-input`](./frontend/ui-input/README.md)
- [`ui-input-number`](./frontend/ui-input-number/README.md)
- [`ui-menu`](./frontend/ui-menu/README.md)
- [`ui-menu-item`](./frontend/ui-menu-item/README.md)
- [`ui-message`](./frontend/ui-message/README.md)
- [`ui-message-box`](./frontend/ui-message-box/README.md)
- [`ui-notification`](./frontend/ui-notification/README.md)
- [`ui-option`](./frontend/ui-option/README.md)
- [`ui-option-group`](./frontend/ui-option-group/README.md)
- [`ui-pagination`](./frontend/ui-pagination/README.md)
- [`ui-progress`](./frontend/ui-progress/README.md)
- [`ui-radio`](./frontend/ui-radio/README.md)
- [`ui-radio-button`](./frontend/ui-radio-button/README.md)
- [`ui-radio-group`](./frontend/ui-radio-group/README.md)
- [`ui-rate`](./frontend/ui-rate/README.md)
- [`ui-result`](./frontend/ui-result/README.md)
- [`ui-row`](./frontend/ui-row/README.md)
- [`ui-scrollbar`](./frontend/ui-scrollbar/README.md)
- [`ui-select`](./frontend/ui-select/README.md)
- [`ui-select-v2`](./frontend/ui-select-v2/README.md)
- [`ui-skeleton`](./frontend/ui-skeleton/README.md)
- [`ui-skeleton-item`](./frontend/ui-skeleton-item/README.md)
- [`ui-slider`](./frontend/ui-slider/README.md)
- [`ui-splitter`](./frontend/ui-splitter/README.md)
- [`ui-splitter-panel`](./frontend/ui-splitter-panel/README.md)
- [`ui-sub-menu`](./frontend/ui-sub-menu/README.md)
- [`ui-switch`](./frontend/ui-switch/README.md)
- [`ui-tab-pane`](./frontend/ui-tab-pane/README.md)
- [`ui-table`](./frontend/ui-table/README.md)
- [`ui-table-column`](./frontend/ui-table-column/README.md)
- [`ui-tabs`](./frontend/ui-tabs/README.md)
- [`ui-tag`](./frontend/ui-tag/README.md)
- [`ui-text`](./frontend/ui-text/README.md)
- [`ui-time-picker`](./frontend/ui-time-picker/README.md)
- [`ui-time-select`](./frontend/ui-time-select/README.md)
- [`ui-transfer`](./frontend/ui-transfer/README.md)
- [`ui-tree`](./frontend/ui-tree/README.md)
- [`ui-tree-select`](./frontend/ui-tree-select/README.md)
- [`ui-upload`](./frontend/ui-upload/README.md)
- [`ui-popconfirm`](./frontend/ui-popconfirm/README.md)
- [`ui-link`](./frontend/ui-link/README.md)
- [`ui-space`](./frontend/ui-space/README.md)
- [`ui-auto-resizer`](./frontend/ui-auto-resizer/README.md)
- [`ui-collapse`](./frontend/ui-collapse/README.md)
- [`ui-collapse-item`](./frontend/ui-collapse-item/README.md)
- [`ui-image`](./frontend/ui-image/README.md)
- [`ui-popover`](./frontend/ui-popover/README.md)
- [`ui-segmented`](./frontend/ui-segmented/README.md)
- [`ui-step`](./frontend/ui-step/README.md)
- [`ui-steps`](./frontend/ui-steps/README.md)
- [`ui-table-v2`](./frontend/ui-table-v2/README.md)
