# DWG / DXF 可编辑导入

维护说明见 [AGENTS.md](./AGENTS.md)。浏览器入口 `browser.mjs` 使用独立 Worker：DWG 经 LibreDWG WASM 转 ASCII DXF，DXF 经宿主 `dxf-parser` 解析并转换成场景。文件留在浏览器，不上传转换服务。纯同步 DXF API 仍在 `index.mjs`。

```js
import { readCadFile, previewCadFile } from './browser.mjs'
const controller = new AbortController()
const { source, filename, inspection } = await readCadFile(file, controller.signal)
const result = await previewCadFile(source, selectedLayers, controller.signal)
// 用户确认后，宿主以一次撤销事务应用 result.document；source、filename 是归一化 DXF。
// 另行保留原始 File。切页/切身份/选新文件时 controller.abort()。
```

宿主提供 `dxf-parser@1.1.2` 与 `@mlightcad/libredwg-web@0.8.8`，并在 Vite 设置 `worker: { format: 'es' }`、`resolve.dedupe` 与 `optimizeDeps.include` 加入这两个依赖（避免首次导入时开发服务补预打包并刷新页面）。WASM 子路径未由上游 exports 暴露，需把 `resolve.alias['@mlightcad/libredwg-web/wasm']` 指向宿主 `node_modules/@mlightcad/libredwg-web/wasm` 的绝对目录路径。模块内部 `?url` 交给 Vite 生成带 base 的资源路径，禁止运行期依赖 CDN 或写死 `/assets`。实例见宿主 `ui/vite.config.ts`。首屏不加载 WASM；仅选 DWG 时下载约 11 MiB 的解码器，任务结束终止 Worker 释放其内存。Worker 超时 90 秒。

**第三方许可**：`@mlightcad/libredwg-web` 与 LibreDWG 为 GPL-3.0；宿主分发包含该解码器的产物时须遵守其许可并提供对应源码及许可文本，不能把第三方库宣称为 MIT。上游源码与许可：[mlightcad/libredwg-web](https://github.com/mlightcad/libredwg-web)。移除 DWG 能力时可移除该依赖、WASM 别名及 Worker 的 DWG 分支；DXF 几何转换不依赖 LibreDWG。

`inspectDxf` 提供图层名称及顶层实体数量（块内部独有图层数量为 0）、`$INSUNITS` 单位及警告。`importDxf` 按展开后实体的有效图层筛选；块内 0 图层继承 INSERT 图层。返回 `document` 是校验后的 DrawingScene，`sources` 以形状 ID 记录实体 handle、原始对象/坐标、图层、块路径及世界变换矩阵。`transform` 记录画布缩放与 Y 翻转，原单位不转换为物理像素。旧 DWG 转出的 GBK、Big5 等文本按 `$DWGCODEPAGE` 解码，Unicode 转义还原为文字。

支持 LINE、POLYLINE、LWPOLYLINE（bulge）、CIRCLE、ARC、TEXT、MTEXT 和递归 INSERT（平移、旋转、非等比缩放、阵列、块基点）。圆弧按不超过 5.625° 步长转折线，超过 64 点拆分为多个独立可编辑对象；圆和闭合线保持几何闭合但不填充。文本纯文字水平排版，旋转、字体、对齐及富文本样式不还原；线型/线宽不还原，均显示警告。不支持三维 OCS、HATCH、SPLINE、DIMENSION 等实体，不会伪装支持。二进制 DXF 仍需另存 ASCII DXF；不保证所有 DWG 版本、代理对象或损坏文件均能转换。

输入文件上限 10 MiB；解码后 DXF 上限 64 MiB（DWG 解压后可能明显变大）；画布宽高 320–8192，默认 1600×1000；可编辑对象上限 500，超过抛 `objectLimit` 并提示按图层导入，绝不静默截断。块嵌套最多 16 层、阵列最多 10000 项、遍历最多 1000000 实体。空导入、循环引用、非法文件、超限全部抛错，宿主保留已有场景。含数万实体的整图不能一次导入为独立编辑对象，需要选择少量图层或在 CAD 中拆分。

验收（构建机）：

```sh
node --test studio/packages/biz/scada-cad/frontend/graphics/cad-import/*.test.mjs
cd ui
DWG_FIXTURE=/path/to/sample.dwg npm run test:cad:browser
```

实际 DWG 样本由环境变量提供，不将客户原图入库。浏览器证据写入宿主 `ui/artifacts/cad-import/`。
