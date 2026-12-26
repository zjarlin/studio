# UI 皮肤（策略注册表）

无头组件只写结构与交互；视觉实现由独立适配器包提供：

- `@zjarlin/ui-overlay-adapter-element-plus`：Element Plus
- `@zjarlin/ui-overlay-adapter-blender`：Blender/BUI（控件与样式内聚在适配包中）

适配器实现统一的 `UiSkin`，包含稳定的 `name`、设置页展示的 `label`、排序值 `order` 和组件映射。
样式挂载函数 `installStyles` 只在皮肤激活期间调用，切走时立即卸载。

```ts
import { UiSkinPlugin, UiSkinRegistry } from '@zjarlin/ui-overlay/ui-skin'
import { registerElementPlusSkin } from '@zjarlin/ui-overlay-adapter-element-plus'
import { registerBlenderSkin } from '@zjarlin/ui-overlay-adapter-blender'

const skins = new UiSkinRegistry()
registerElementPlusSkin(skins)
registerBlenderSkin(skins)
app.use(UiSkinPlugin, { registry: skins })
```

设置层通过 `skins.descriptors()` 读取当前已装配的选项，不再维护 `element-plus | blender`
固定枚举。插件可以动态注册和注销自己的适配器，选项列表响应式增减；当前选择只决定激活哪一项，
不会因为安装适配器而自动切换。

没有截图：这是纯 TypeScript 注册表与组合式入口，不产出界面像素。
