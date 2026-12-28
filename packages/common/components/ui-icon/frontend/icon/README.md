# Icon

统一的图标渲染点，支持三种来源：

- `plus` / `arrow-down` / `office-building` —— 无头图标短名（不依赖任何视觉库前缀）；
- `ep:plus` / `radix-icons:enter-full-screen` —— iconify 集合名（兼容入口，原样交给宿主渲染端口）；
- `svg-icon:xxx` —— 本地 SVG 雪碧图里的 `#icon-xxx`。

```vue
<Icon icon="search" :size="18" />
<Icon icon="ep:search" :size="18" />
```

包内**不**直接 `import '@purge-icons/generated'`：那是某个宿主的构建产物，没装
`vite-plugin-purge-icons` 的宿主连类型都解析不到（本仓库某次构建的 TS2307
就是这么来的）。真正的 SVG 由宿主把实现绑到容器键 `HOST_ICON_RENDERER`（
`root.di.bindInstance(HOST_ICON_RENDERER, { renderSVG })`）；未绑定时保留
`span.iconify[data-icon]`，交给宿主的 SVG 管线兜底。

| prop       | 类型     | 默认   | 说明                     |
| ---------- | -------- | ------ | ------------------------ |
| `icon`     | `string` | `''`   | 图标名                   |
| `color`    | `string` | —      | 前景色                   |
| `size`     | `number` | `16`   | 字号（px），图标为 `1em` |
| `svgClass` | `string` | `''`   | 追加到容器上的类名       |

`iconOptions` / `resolveIcon` / `toIconKey` 从 `./icons` 导出：`iconOptions` 是无头短名清单（供
`IconSelect` 用），`toIconKey` 把 `ep:xxx` 规整成短名（`svg-icon:*` 与未知集合原样保留），
`resolveIcon` 解析成本地图标组件，找不到返回 `undefined`（不再静默回落到 `Document`）。

## 形态

![Icon](./docs/icon.png)

截图由 `cd ui && node scripts/component-shots/shoot.mjs ui-icon` 生成。图标集是离线快照
（`ui/scripts/component-shots/fixtures/iconify.json`），不联网。
