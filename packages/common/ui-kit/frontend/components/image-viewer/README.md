# ImageViewer

全屏图片预览。组件形态是受控的，也可以走命令式的 `createImageViewer()` 直接挂到 `body`：

```vue
<script setup lang="ts">
import { ImageViewer, createImageViewer } from '@ui-kit/components/image-viewer'

// 命令式：列表页点缩略图，不需要在模板里维护 visible
const preview = (urls: string[], index = 0) =>
  createImageViewer({ urlList: urls, initialIndex: index, show: true })
</script>

<template>
  <!-- 受控：自己管 visible -->
  <ImageViewer v-model:show="visible" :url-list="urls" :initial-index="2" />
</template>
```

| prop               | 类型       | 默认  | 说明                     |
| ------------------ | ---------- | ----- | ------------------------ |
| `urlList`          | `string[]` | `[]`  | 图片地址                 |
| `show`             | `boolean`  | false | 是否显示（受控）         |
| `initialIndex`     | `number`   | 0     | 初始显示第几张           |
| `infinite`         | `boolean`  | true  | 首尾循环                 |
| `hideOnClickModal` | `boolean`  | false | 点图片本身是否关闭       |
| `teleported`       | `boolean`  | false | 是否 Teleport 到 body    |
| `zIndex`           | `number`   | 200   | 层级                     |

`createImageViewer()` 会新建容器、`render()` 一个 vnode，并忽略重复调用之外的生命周期；
关闭由内层 `ElImageViewer` 的 `close` 事件驱动。SSR 下直接返回，不碰 `document`。

> **为什么要显式 `import { ElImageViewer }`**：`app.use(ElementPlus)` 只注册常规组件，
> `ElImageViewer` 不在那份清单里。靠全局名会渲染成一个未解析的 `<elimageviewer>` 空标签 ——
> 不报错、不警告，只是始终不出图，排查成本极高。

## 形态

![ImageViewer](./docs/image-viewer.png)

截图由 `cd ui && node scripts/component-shots/shoot.mjs ui-image-viewer` 生成（命令式打开，三张图可前后翻页；遮罩下的上一页只是占位，不是组件的一部分）。
