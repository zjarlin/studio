# ui-overlay-adapter-blender

Blender/BUI 皮肤包：在包内提供 BUI 视觉控件、消息服务和图标，把它们适配到
`@zjarlin/ui-overlay` 的无头组件契约。宿主只写 `Ui*` 组件，由皮肤注册表决定当前视觉实现。

```ts
import { UiSkinRegistry } from '@zjarlin/ui-overlay/ui-skin'
import { registerBlenderSkin } from '@zjarlin/ui-overlay-adapter-blender'

const skins = new UiSkinRegistry()
registerBlenderSkin(skins)
skins.activate('blender')
```

适配器默认把 `frontend/styles.css` 作为原始样式文本交给皮肤注册表，只在该皮肤激活时挂载，
切回其他皮肤时卸载。宿主已经静态引入同一份样式时，可以调用 `registerBlenderSkin(skins, '')`
关闭注册表侧挂载。`createBlenderSkin()` 与 `registerBlenderSkin()` 都接受自定义 CSS 文本。

BUI 组件仅作为本适配器的视觉实现，不应在业务模板中直接使用；业务与宿主统一从
`@zjarlin/ui-overlay` 引入 `Ui*`。Element Plus 与 Blender 是互斥策略，同一时刻只激活一套皮肤。
