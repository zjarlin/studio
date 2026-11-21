# CAD 导入功能包（@zjarlin/scada-cad）

「把一张 CAD 图变成可编辑画面」：DXF 解析、DWG 解码（LibreDWG WASM）、几何转换（块展开、阵列、
圆弧折线、Y 翻转）、图层筛选与超限保护。输出是校验过的 `DrawingScene`，外加每个形状的来源记录
（handle、原对象、图层、块路径、世界变换矩阵），宿主确认后**一次撤销事务**落进现有画布。

单独成包的原因是**它带 11 MiB WebAssembly 与 GPL 许可**：只选 DWG 时才下载解码器，不选就一分不付。
把它挂在编辑器里，所有宿主都会在依赖树上多背一份 GPL-3.0 的 WASM；独立成包后，移除 DWG 能力
只需去掉这个依赖与 Worker 的 DWG 分支，DXF 链路完全不受影响。

## 目录

| 文件 | 职责 |
| --- | --- |
| `frontend/graphics/cad-import/index.mjs` | 同步 DXF API：`validateCadFile`、`inspectDxf`（图层与顶层实体数、`$INSUNITS`、警告）、`importDxf`（按有效图层筛选后转场景） |
| `frontend/graphics/cad-import/browser.mjs` | 浏览器入口：`readCadFile`（选文件→归一化 DXF）与 `previewCadFile`（按图层出预览结果），均接受 `AbortSignal` |
| `frontend/graphics/cad-import/cad.worker.mjs` | 独立 Worker：DWG 用 LibreDWG WASM 转 ASCII DXF，再交给 DXF 解析；任务结束终止 Worker 释放 WASM 内存 |
| `frontend/graphics/cad-import/decode.mjs` | 字节解码：`$DWGCODEPAGE` 下的 GBK/Big5 等文本、Unicode 转义还原 |
| `frontend/graphics/cad-import/geometry.mjs` | 纯几何：仿射矩阵、块基点、阵列、包围盒、圆弧折线采样 |
| `frontend/graphics/cad-import/example.dxf` | 回归夹具 DXF，供 `decode.test.mjs` / `import.test.mjs` 使用 |

## 依赖

| 依赖 | 形式 | 说明 |
| --- | --- | --- |
| `@zjarlin/scada-kernel` | `peerDependencies` | `DrawingScene` 类型与场景校验 |
| `dxf-parser` | `peerDependencies`，`1.1.2` | ASCII DXF 解析；宿主 Vite 需 `resolve.dedupe` 与 `optimizeDeps.include` |
| `@mlightcad/libredwg-web` | `peerDependencies`，`0.8.8` | DWG 解码（GPL-3.0 + WASM）；`resolve.alias['@mlightcad/libredwg-web/wasm']` 指向宿主 `node_modules` 下的绝对目录 |

宿主还需 `worker: { format: 'es' }`；模块内部 `?url` 交给 Vite 生成带 base 的资源路径，
**禁止**运行期依赖 CDN 或写死 `/assets`。实例见宿主 `ui/vite.config.ts`。

方向：**只能依赖 `scada-kernel` 与这两个第三方解析库**。本包不依赖 `scada-editor`、不认识撤销栈、
不保存文件：它只产出 `document` 与 `sources`，应用与保存由编辑器/`scada-host` 完成。

## 支持范围与硬限制

| 项 | 边界 |
| --- | --- |
| 实体 | LINE、POLYLINE、LWPOLYLINE（含 bulge）、CIRCLE、ARC、TEXT、MTEXT、递归 INSERT（平移/旋转/非等比缩放/阵列/块基点） |
| 不支持 | 三维 OCS、HATCH、SPLINE、DIMENSION 等；不伪装支持，遇到给警告 |
| 不还原 | 线型、线宽、文本旋转/字体/对齐、富文本样式 |
| 文件 | 原始文件 ≤ 10 MiB；解码后 DXF ≤ 64 MiB（DWG 解压后可能明显变大） |
| 画布 | 宽高 320–8192，默认 1600×1000；单位原样保留，不换算物理像素 |
| 对象 | 一次最多 500 个可编辑对象，超限抛 `objectLimit` 并提示按图层导入，**绝不静默截断** |
| 块 | 嵌套 ≤ 16 层、阵列 ≤ 10000 项、遍历 ≤ 1000000 实体 |
| 失败 | 空导入、循环引用、非法文件、超限全抛错，宿主保留已有场景 |
| Worker | 超时 90 秒；切页 / 切身份 / 选新文件时调用方 `controller.abort()` |

## 边界

- 不做 CAD 编辑器：不提供拾取、标注、块编辑；导入完就是普通画布图元。
- 不上传服务器：文件留在浏览器，不经过转换服务。
- 不写数据库：原始字节不入库；仅为用户提供「下载来源归档 / 下载原始 CAD」。
- 不把几何自动等同设备：DXF 里的矩形不会自动变成「水池」，设备族映射必须由用户或 AI 显式指定。

## 验收

```bash
cd /Users/zjarlin/projects/water-treatment
node --test studio/packages/biz/scada-cad/frontend/graphics/cad-import/decode.test.mjs \
           studio/packages/biz/scada-cad/frontend/graphics/cad-import/import.test.mjs
```

`node --test` 直跑会报 `Cannot find package 'dxf-parser'`——那是依赖解析未经过宿主别名钩子，不是用例失败。
用宿主的钩子入口即可在本地跑：

```bash
cd ui && node scripts/scada/run-tests.mjs '../studio/packages/biz/scada-cad/frontend/graphics/cad-import/*.test.mjs'
```

2026-11-21 本地实测 `# tests 13 / pass 13 / fail 0`。真实 DWG 的浏览器用例需要样本文件与 Playwright，在 182 TeamCity 执行：

```bash
cd ui && DWG_FIXTURE=/path/to/sample.dwg npm run test:cad:browser
```

真实 DWG 样本由环境变量提供，客户原图不入库；浏览器证据写入宿主 `ui/artifacts/cad-import/`。
**第三方许可**：`@mlightcad/libredwg-web` 与 LibreDWG 为 GPL-3.0，分发含该解码器的产物须遵守其许可
并提供对应源码与许可文本，不能把第三方库宣称为 MIT。生产打包在 182 TeamCity 执行。
