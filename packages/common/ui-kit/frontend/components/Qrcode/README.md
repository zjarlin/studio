# Qrcode

二维码渲染，支持 `canvas` 与 `img` 两种载体、中心 logo，以及「过期」遮罩。

```vue
<Qrcode :text="shareUrl" :width="200" />
<Qrcode tag="img" :text="shareUrl" :logo="{ src: logoUrl, logoSize: 40 }" />
<Qrcode :text="shareUrl" disabled disabled-text="二维码已过期" />
```

`tag="img"` 不支持内嵌 logo（`qrcode` 库的限制）；需要 logo 时用 `canvas`。
`disabled` 时保留二维码本体并压一层遮罩，点遮罩发 `disabled-click`，由宿主决定是刷新
还是提示。

| prop           | 类型                        | 默认     | 说明                       |
| -------------- | --------------------------- | -------- | -------------------------- |
| `text`         | `string \| object[]`        | `null`   | 二维码内容                 |
| `tag`          | `'canvas' \| 'img'`         | `canvas` | 渲染载体                   |
| `width`        | `number`                    | `200`    | 宽度（px）                 |
| `options`      | `QRCodeRenderersOptions`    | `{}`     | 透传给 `qrcode` 的配置     |
| `logo`         | `string \| QrcodeLogo`      | `''`     | 中心 logo                  |
| `disabled`     | `boolean`                   | false    | 是否显示过期遮罩           |
| `disabledText` | `string`                    | `''`     | 遮罩文案                   |

| 事件            | 说明           |
| --------------- | -------------- |
| `done`          | 渲染完成       |
| `click`         | 点击二维码     |
| `disabled-click`| 点击过期遮罩   |

## 形态

![Qrcode](./docs/qrcode.png)

截图由 `cd ui && node scripts/component-shots/shoot.mjs ui-qrcode` 生成。
