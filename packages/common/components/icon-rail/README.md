# IconRail

> 依赖入口与维护约束见 [AGENTS.md](./AGENTS.md)；本文件只讲使用。

竖向图标栏：一列等宽按钮，只有一个处于选中态；文字整体逆时针旋转 90°、图标位于文字下方并按条目轮换色相。
用于「根级切换」——分栏浏览的第一栏、设置面板的一级分区。

组件不读图标库、不认业务字段：图标走 `#icon` 插槽，`data` 原样带回，选中态由宿主给 `activeId`。

```vue
<script setup lang="ts">
import { ref } from 'vue'
import { IconRail, type IconRailEntry } from '@zjarlin/icon-rail'

const roots: IconRailEntry[] = [
  { id: 'canvas', label: '画面' },
  { id: 'symbols', label: '图元工坊' },
  { id: 'api', label: '接口' }
]
const active = ref('symbols')
</script>

<template>
  <IconRail :items="roots" :active-id="active" label="工作台" @select="active = $event.id">
    <template #icon="{ item, active }">
      <component :is="icons[item.id]" :class="{ 'is-active': active }" />
    </template>
  </IconRail>
</template>
```

| prop        | 类型              | 默认    | 说明                                           |
| ----------- | ----------------- | ------- | ---------------------------------------------- |
| `items`     | `IconRailEntry[]` | `[]`    | 条目（`id` / `label` / `disabled?` / `data?`） |
| `activeId`  | `string`          | `''`    | 当前选中 id                                    |
| `label`     | `string`          | `''`    | 整栏可访问名称                                 |
| `showLabel` | `boolean`         | `true`  | 是否显示旋转文字；关掉只剩图标 + `title`       |
| `disabled`  | `boolean`         | `false` | 整栏只读                                       |

| 事件     | 参数            |
| -------- | --------------- |
| `select` | `(item, index)` |

| 插槽   | 作用域                               |
| ------ | ------------------------------------ |
| `icon` | `{ item, active }`，缺省显示名称首字 |

`↑ ↓ / Home / End` 在条目间移动焦点（跳过禁用项），窄宽度用 `--icon-rail-width` 覆盖（带文字默认 20px，仅图标默认 34px）；
标签整体逆时针旋转 90°，图标紧贴文字下方且宽度与文字行高一致，按 5 个语义色相轮换。

## 形态

默认形态与两个变体，各自钉住一种状态，不是同一张图改宽度：

![默认形态](./docs/default.png)
![仅图标](./docs/icons-only.png)
![整栏禁用](./docs/disabled.png)

截图由 `cd ui && node scripts/component-shots/shoot.mjs icon-rail-default icon-rail-icons-only icon-rail-disabled` 生成（默认选中态 / `showLabel=false` 只剩图标 / 整栏 `disabled`）。
