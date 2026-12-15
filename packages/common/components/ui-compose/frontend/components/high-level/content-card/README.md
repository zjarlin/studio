# ContentCard

统一卡片边框、预览区域、正文、操作栏与键盘焦点反馈。仅提供 `preview`、默认、`actions` 插槽，不认识资产类型或数据来源。预览区没有插槽时不占空间；操作栏始终靠下，交互由插槽内的真实按钮承担。

`compact` 把同一组插槽排成紧凑横行，用于编辑器内的资源列表。

布局与皮肤由 UnoCSS 原子类实现（`presetWind3`）。宿主构建必须安装 `unocss` 并启用该预设，否则组件样式会整体丢失；本仓 `ui/vite.config.ts` 已接线。

| prop      | 类型      | 默认  | 说明                               |
| --------- | --------- | ----- | ---------------------------------- |
| `compact` | `boolean` | false | 紧凑横行（编辑器资源列表那种）     |

| 插槽      | 说明                       |
| --------- | -------------------------- |
| `preview` | 预览区；缺失时整块不占空间 |
| `default` | 正文                       |
| `actions` | 底部操作栏                 |

## 形态

![ContentCard](./docs/content-card.png)

截图由 `cd ui && node scripts/component-shots/shoot.mjs ui-content-card` 生成（常规卡片 + 无预览区 + `compact`）。
