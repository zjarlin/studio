# DXF 可编辑导入

维护说明见 [AGENTS.md](./AGENTS.md)。入口 `index.mjs`，使用宿主依赖 `dxf-parser`，不含 DOM、网络、上传或场景修改副作用。

```js
validateCadFile(file)
const text = await file.text()
const inspection = inspectDxf(text)
const result = importDxf(text, { layers: inspection.layers.map(layer => layer.name) })
// 宿主在用户确认后作为一个撤销事务替换场景，并独立保存来源信息与原文件。
```

`inspectDxf` 提供图层名称及顶层实体数量（块内部独有图层数量为 0）、`$INSUNITS` 单位及警告。`importDxf` 按展开后实体的有效图层筛选；块内 0 图层继承 INSERT 图层。返回 `document` 是校验后的 DrawingScene，`sources` 以形状 ID 记录实体 handle、原始对象/坐标、图层、块路径及世界变换矩阵。`transform` 记录画布缩放与 Y 翻转，原单位不转换为物理像素。

支持 LINE、POLYLINE、LWPOLYLINE（bulge）、CIRCLE、ARC、TEXT、MTEXT 和递归 INSERT（平移、旋转、非等比缩放、阵列、块基点）。圆弧按不超过 5.625° 步长转折线，超过 64 点拆分为多个独立可编辑对象；圆和闭合线保持几何闭合但不填充。文本纯文字水平排版，旋转、字体、对齐及富文本样式不还原；线型/线宽不还原，均显示警告。不支持三维 OCS、HATCH、SPLINE、DIMENSION 等实体，不会伪装支持。DWG/二进制 DXF 必须先转 ASCII DXF。

文件上限 10 MiB；画布宽高 320–8192，默认 1600×1000；对象上限 500，超过抛 `objectLimit` 并提示按图层导入，绝不静默截断。块嵌套最多 16 层、阵列最多 10000 项、遍历最多 100000 实体。空导入、循环引用、非法文件、超限全部抛错，宿主保留已有场景。

验收（仓库根目录，构建机）：

```sh
node --test studio/packages/biz/scada-ui/src/graphics/cad-import/*.test.mjs
```
