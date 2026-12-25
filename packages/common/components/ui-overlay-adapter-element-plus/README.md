# ui-overlay-adapter-element-plus

把 Element Plus 的控件和消息服务适配到 `@zjarlin/ui-overlay` 的无头组件契约，并统一接收组件或 `ep:*` 字符串图标。

```ts
import { skins } from './ui-skins'
import { registerElementPlusSkin } from '@zjarlin/ui-overlay-adapter-element-plus'

registerElementPlusSkin(skins)
```

适配器包单独依赖 Element Plus；`@zjarlin/ui-overlay` 不反向依赖这个包。Element Plus 的基础 CSS 与深浅色变量由宿主静态引入。
