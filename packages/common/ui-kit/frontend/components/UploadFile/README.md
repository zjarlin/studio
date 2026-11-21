# UploadFile

`UploadFile` / `UploadImg` / `UploadImgs` 三个上传控件，以及它们共用的 `useUpload`。

```vue
<script setup lang="ts">
import { UploadImg, UploadImgs, UploadFile } from '@ui-kit/components/UploadFile'
</script>

<template>
  <UploadImg v-model="form.avatar" :width="120" :height="120" />
  <UploadImgs v-model="form.photos" :limit="4" />
  <UploadFile v-model="form.attachment" />
</template>
```

上传有两种模式，由宿主的 `VITE_UPLOAD_TYPE` 决定：

- `server` —— 走 `el-upload` 的 action，地址是 `getUploadUrl()`（`apiBase` 下的 `/infra/file/upload`）；
- `client` —— 前端直传：先 `getFilePresignedUrl()` 拿预签名地址，`PUT` 到对象存储，再
  `updateFile()` 回写记录。Minio 不吃 `FormData`，所以这里不能复用 `ajaxUpload`。

服务从 DI 取：`inject(UPLOAD_FILE_API)` 优先，否则 `requireService(UploadFileApi)`。**都取不到时
会直接抛「未装配服务：UploadFileApi」** —— 独立预览或其它 Vue 宿主可以显式
`app.provide(UPLOAD_FILE_API, impl)` 覆盖。

| prop            | 类型                     | 默认                          | 说明                     |
| --------------- | ------------------------ | ----------------------------- | ------------------------ |
| `modelValue`    | `string`                 | `''`                          | 图片地址                 |
| `drag`          | `boolean`                | true                          | 支持拖拽上传             |
| `disabled`      | `boolean`                | false                         | 只读                     |
| `fileSize`      | `number`                 | 5                             | 大小上限（MB）           |
| `fileType`      | `string[]`               | jpeg/png/gif                  | 允许的 MIME              |
| `width` / `height` | `string`              | `150px`                       | 预览尺寸                 |
| `showDelete`    | `boolean`                | true                          | 是否显示删除             |
| `showBtnText`   | `boolean`                | true                          | 悬停按钮是否带文字       |
| `directory`     | `string`                 | `undefined`                   | 上传目录                 |

`useUpload(directory?, keepOriginalName?)` 返回 `{ uploadUrl, httpRequest }`，可直接给
`el-upload` 用；文件名的生成与保留规则也收在这里，不在各页面重复实现。

## 形态

![UploadFile](./docs/upload-img.png)

截图由 `cd ui && node scripts/component-shots/shoot.mjs ui-upload-img` 生成（空态 / 已上传 / 多图 + 张数上限）。
