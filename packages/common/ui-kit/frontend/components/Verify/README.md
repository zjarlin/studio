# Verify

滑块 / 点选验证码。`captchaType` 决定用哪种：

```vue
<Verify ref="verifyRef" captchaType="blockPuzzle" mode="pop" />
<Verify captchaType="clickWord" mode="fixed" />
```

- `blockPuzzle` —— 拖动滑块把缺口拼上（内部用 `VerifySlide`）；
- `clickWord` —— 按顺序点击图中的字（内部用 `VerifyPoints`）。

| prop          | 类型                          | 默认                              | 说明                             |
| ------------- | ----------------------------- | --------------------------------- | -------------------------------- |
| `captchaType` | `'blockPuzzle' \| 'clickWord'` | —                                 | 类型（必填）                     |
| `mode`        | `'pop' \| 'fixed'`            | `pop`                             | 整屏遮罩 / 行内                  |
| `imgSize`     | `{ width, height }`           | `{width:'310px',height:'155px'}`  | 底图尺寸                         |
| `vSpace`      | `number`                      | —                                 | 底图与滑块条的间距               |
| `explain`     | `string`                      | —                                 | 额外说明                         |
| `barSize` / `blockSize` / `figure` / `arith` | —            | —                                 | 透传给内层布局                   |

暴露 `refresh()` / `show()`：前者重新取一次题，后者在 `mode='pop'` 下打开遮罩。

底图与校验走宿主端口：`configureHostCaptcha({ code, check })`。组件不认识任何后端路径，
响应字段（`originalImageBase64` / `jigsawImageBase64` / `token` / `secretKey`）就是端口契约。

> 单独的 `VerifySlide.vue` **不带样式**：`verify-stage.scss` 由本文件引入。要嵌入验证码就挂
> `Verify`，直接挂 `VerifySlide.vue` 会得到一堆无样式的裸 `div`。

## 形态

![Verify](./docs/verify.png)

截图由 `cd ui && node scripts/component-shots/shoot.mjs ui-verify` 生成（未拖动 / 已拖动，滑块位置由真实鼠标事件产生，底图由画布现画，不依赖后端）。
