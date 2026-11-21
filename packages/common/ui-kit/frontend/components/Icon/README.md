# Icon

统一的图标渲染点，支持两种来源：

- `ep:plus` / `radix-icons:enter-full-screen` —— 任意 iconify 集合名；
- `svg-icon:xxx` —— 本地 SVG 雪碧图里的 `#icon-xxx`。

```vue
<Icon icon="ep:search" :size="18" />
<Icon icon="ep:warning" color="var(--el-color-warning)" />
```

包内**不**直接 `import '@purge-icons/generated'`：那是某个宿主的构建产物，没装
`vite-plugin-purge-icons` 的宿主连类型都解析不到（water-treatment 构建 #57 的 TS2307
就是这么来的）。真正的 SVG 由宿主把实现绑到容器键 `HOST_ICON_RENDERER`（
`root.di.bindInstance(HOST_ICON_RENDERER, { renderSVG })`）；未绑定时保留
`span.iconify[data-icon]`，交给宿主的 SVG 管线兜底。

| prop       | 类型     | 默认   | 说明                     |
| ---------- | -------- | ------ | ------------------------ |
| `icon`     | `string` | `''`   | 图标名                   |
| `color`    | `string` | —      | 前景色                   |
| `size`     | `number` | `16`   | 字号（px），图标为 `1em` |
| `svgClass` | `string` | `''`   | 追加到容器上的类名       |

`iconOptions` / `resolveIcon` 从 `./icons` 导出：前者是 Element Plus 图标名清单（供
`IconSelect` 用），后者把 `ep:xxx` 解析成本地组件，解析不到时回落到 `Document` 图标。

## 形态

![Icon](./docs/icon.png)

截图由 `cd ui && node scripts/component-shots/shoot.mjs ui-icon` 生成。图标集是离线快照
（`ui/scripts/component-shots/fixtures/iconify.json`），不联网。
