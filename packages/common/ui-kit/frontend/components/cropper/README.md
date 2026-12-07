# Cropper

头像裁剪。两个导出：

- `CropperImage` —— 裁剪器本体，`cropperjs` 的 Vue 封装；
- `CropperAvatar` —— 「头像 + 选择图片按钮」，点开弹窗裁剪并上传，是页面真正用的那个。

```vue
<script setup lang="ts">
import { CropperAvatar } from '@ui-kit/components/cropper'
</script>

<template>
  <CropperAvatar v-model:value="avatar" @change="({ source }) => save(source)" />
</template>
```

| prop（CropperImage） | 类型             | 默认    | 说明                                             |
| -------------------- | ---------------- | ------- | ------------------------------------------------ |
| `src`                | `string`         | `''`    | 图片地址                                         |
| `height`             | `string`         | `360px` | 裁剪区高度                                       |
| `circled`            | `boolean`        | false   | 圆形裁剪（头像）                                 |
| `realTimePreview`    | `boolean`        | true    | 拖动时实时产出裁剪结果                           |
| `options`            | `CropperOptions` | `{}`    | 覆盖初始化选项（见下），只暴露 2.x 有对应点的子集 |

| 事件            | 参数                                       |
| --------------- | ------------------------------------------ |
| `cropend`       | `{ imgBase64, imgInfo }`                   |
| `ready`         | `Cropper` 实例                             |
| `cropendError`  | —                                          |

`CropperAvatar` 接 `value` / `showBtn` / `btnText`，抛 `update:value` 与 `change({ source, data, filename })`，
并暴露 `open()` / `close()`。上传复用 `UploadFile` 的宿主端口，目录与命名规则不在这里重写。

裁剪结果以 `base64` 产出而不是 `Blob`：调用方通常直接塞进 `v-model` 回显，`base64` 不需要
额外 object URL 生命周期管理。`realTimePreview` 默认开，拖动时按 80ms 节流产出，避免每帧都
`toBlob`。

圆形模式给 `<cropper-selection>` 设 `border-radius="50%"`：这个属性参与 `$toCanvas()` 的像素
合成（圆角外的像素不输出），而不只是宿主 CSS —— 只写 CSS 的话界面是圆的、导出的图仍是方的。

### cropperjs 2.x 的接线（与本仓封装的对应关系）

`cropperjs@2` 是一次重写：配置从 Options 对象变成 Web Components 的属性，`crop` 事件变成
`<cropper-selection>` 的 `change`，导出从同步的 `getCroppedCanvas()` 变成异步 `$toCanvas()`。
封装只在这一层做适配，对外仍是 1.x 的名字：

- `<cropper-canvas>` 必须和入口 `<img>` **同父**（上游用 `container.insertBefore(fragment, element.nextSibling)`，
  跨父节点会抛 `NotFoundError`），所以舞台 `div` 包住 `<img>`，不是兄弟节点；
- 布尔属性「存在即真」：`rotatable="false"` 仍是开，关掉的项用 `removeAttribute`；
- 对外方法名（`reset` / `rotate` / `scaleX` / `scaleY` / `zoom` / `getData` / `getCroppedCanvas`）
  全部由组件内部收敛到 `<cropper-image>` / `<cropper-selection>` 的元素 API。

## 形态

![CropperAvatar](./docs/cropper-avatar.png)
![裁剪弹窗](./docs/cropper-modal.png)

截图由 `cd ui && node scripts/component-shots/shoot.mjs ui-cropper ui-cropper-modal` 生成
（头像态 / 真点开弹窗的圆形裁剪态：裁剪框、8 个工具栏按钮、四个尺寸档的实时预览）。

`cropperjs` 由本包的 `node_modules` 解析：hoisted 布局下它在**仓库根** `node_modules`（见 `studio/scripts/lib/packages.mjs`），不经过宿主 `ui/`。
截图时发现工具栏整排渲染成蓝方块 —— 图标名用了 `ant-design:*` 与 `vaadin:*`，而截图夹具只带了
`ep` / `radix-icons`。现在夹具补齐这两个集合，且 runner 会在渲染后校验「请求了但画不出的图标」，
缺集合直接判失败，不会再交出一张看不出图标的图。
