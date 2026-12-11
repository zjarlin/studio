# ui-uploader

通用上传与裁剪。上传控件通过 `@zjarlin/ui-ports/shared/upload` 的 `UploadFileApi` 取预签名地址，传输实现由功能包绑定；图片预览复用 `@zjarlin/ui-data-view/image-viewer`。

```ts
import { UploadImg, useUpload } from '@zjarlin/ui-uploader'
import { useUpload as useUploadDirect } from '@zjarlin/ui-uploader/useUpload'
import { CropperAvatar } from '@zjarlin/ui-uploader/cropper'
```

不再支持 `upload-file/src/useUpload` 这类深层源码路径。详细说明与截图在各组件目录下。

## 组件

- [Cropper](./frontend/cropper/README.md)
- [UploadFile](./frontend/upload-file/README.md)
