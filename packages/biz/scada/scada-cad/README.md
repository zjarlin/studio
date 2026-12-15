# CAD 导入功能包（@zjarlin/scada-cad）

「把一张 CAD 图变成组态画面」：DXF 解析、DWG 解码（LibreDWG WASM）、几何转换（块展开、阵列、
圆弧折线、Y 翻转）、图层筛选与超限保护。它有三种输出：**可编辑对象**（校验过的 `DrawingScene`，
外加每个形状的 handle / 原对象 / 图层 / 块路径 / 世界变换矩阵，宿主确认后一次撤销事务落进画布）、
**底图 SVG**（整套图纸或单张图幅，不生成对象、不参与选择与命中测试）和 **P&ID 图元组态**
（把块/设备/管道识别成图元与连线，见下文）。

单独成包的原因是**它带 11 MiB WebAssembly 与 GPL 许可**：只选 DWG 时才下载解码器，不选就一分不付。
把它挂在编辑器里，所有宿主都会在依赖树上多背一份 GPL-3.0 的 WASM；独立成包后，移除 DWG 能力
只需去掉这个依赖与 Worker 的 DWG 分支，DXF 链路完全不受影响。

## 目录

| 文件 | 职责 |
| --- | --- |
| `frontend/graphics/cad-import/index.mjs` | 同步 DXF API：`validateCadFile`、`inspectDxf`（图层、`$INSUNITS`、警告、`sheets` 图幅识别）、`collectDxfItems`（两路共用的块展开/视口裁剪）、`importDxf`（按有效图层筛选后转可编辑场景） |
| `frontend/graphics/cad-import/svg.mjs` | 底图渲染：`renderCadSvg` 复用 `collectDxfItems`，做分位视口、RDP 抽稀与整型坐标，输出可直接入库的紧凑 SVG |
| `frontend/graphics/cad-import/blocks.mjs` | P&ID 图元组态：`CAD_BLOCK_SYMBOLS`（CAD 块→图元定义）、`cadDefinitionFromBlock`、`equipmentCodeFor`、`buildCadGraphics`（块/设备/管线→`DrawingScene`）与 `recognitionCandidatesOf` |
| `frontend/graphics/cad-import/equipment-codes.mjs` | 位号前缀 / 中文设备名 → 设备族 code 表；`reactor`、`pump`、`vertical-tank` 等只引用图元库已有 code |
| `frontend/graphics/cad-import/browser.mjs` | 浏览器入口：`readCadFile`（选文件→归一化 DXF）、`previewCadFile`（按图层/图幅出几何预览）与 `cadGraphicsOf`（图元组态转换），均接受 `AbortSignal` |
| `frontend/graphics/cad-import/cad.worker.mjs` | 独立 Worker：DWG 用 LibreDWG WASM 转 ASCII DXF，再交给 DXF 解析；`kind` 区分 `preview` / `graphics`；任务结束终止 Worker 释放 WASM 内存 |
| `frontend/graphics/cad-import/decode.mjs` | 字节解码：`$DWGCODEPAGE` 下的 GBK/Big5 等文本、Unicode 转义还原 |
| `frontend/graphics/cad-import/geometry.mjs` | 纯几何：仿射矩阵、块基点、阵列、包围盒、圆弧折线采样 |
| `frontend/graphics/cad-import/example.dxf` | 回归夹具 DXF（`tests/` 里的 `decode.test.mjs` / `import.test.mjs` 按相对路径读取它） |
| `tests/import.test.mjs` `tests/svg.test.mjs` `tests/blocks.test.mjs` | 图层/块/图幅识别、底图视口、飞点、RDP 与 XML 转义、块定义与图元组态转换；测试统一从宿主别名钩子入口跑 |

## 依赖

| 依赖 | 形式 | 说明 |
| --- | --- | --- |
| `@zjarlin/scada-kernel` | `peerDependencies` | `DrawingScene` 类型与场景校验 |
| `dxf-parser` | `peerDependencies`，`1.1.2` | ASCII DXF 解析；宿主 Vite 需 `resolve.dedupe` 与 `optimizeDeps.include` |
| `@mlightcad/libredwg-web` | `peerDependencies`，`0.9.10` | DWG 解码（GPL-3.0 + WASM）；`resolve.alias['@mlightcad/libredwg-web/wasm']` 指向宿主 `node_modules` 下的绝对目录 |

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

## P&ID → 图元组态（分步表单的后端）

「导入 CAD」默认不再把每条线原样搬上画布，而是把 P&ID 语义翻译成**图元 + 连线**：

- 顶层 `INSERT` 块按 `CAD_BLOCK_SYMBOLS` 映射成阀门、仪表、泵、反应釜、储罐等图元定义；
  几何由 `cadDefinitionFromBlock` 归一化到 96px 基准，同一块只生成一份定义。
- 模型空间里画出的设备按「位号 + 中文名称」识别成设备族：`R0101A` + `胺化反应釜` → `reactor`，
  `V0103A` + `氯化苄高位槽` → `vertical-tank`；位号前缀不认识时回退为 `vertical-tank`。
- 管道保留为连线：端口按图元定义的 `ports` 取最近点；管道经过图元中心 14px 内、或端点落在 30px 内才吸附；
  避开设备本体的短线段、图框和文字不会变成连线。
- 一次只转换**一张图幅**（`sheetIds`），图层 `layers` 可多选；未选图幅时按整图处理。
  输出上限与逐条导入一致：500 个可编辑对象，超限要求改选图幅或「作为底图」。

入口是浏览器 Worker 的 `cadGraphicsOf(source, options, signal)`，返回：

```ts
{
  symbols: SymbolDefinition[]   // 目录里缺的图元定义；内置 code 不写库，自定义 code 以 custom_ 开头
  sheets: [{ sheet, scene: DrawingScene, candidates }]
  warnings: string[]
}
```

`symbols` 只含宿主目录里没有的 code；分步表单在应用前把这些 `custom_*` 定义写进全局图库，
再调用 `applyDocument`。因此新图元与画面内容在同一轮里可用，不需要用户手工先建图元。
`candidates` 是「位号 → 设备族」的可编辑映射，UI 可逐行修正后重新调用 `buildCadGraphics`。

AI 复核是**可选**步骤：宿主把 `candidates` 与 `allowedCodes` 发给 `cadRecognition` 结构化输出，
模型只返回有把握的 `{ tag, code }`，几何仍由本模块确定性生成。模型固定为 sub2api 的 `free`，
提示词与 Schema 在 `platform_agent_definition`（PG `V20261213_120000` / SQLite `V20270157_100000`），
本包不读取网络、不保存密钥；未配置智能体时向导显示真实错误但导入不中断。

2026-12-13 真实 DWG 实测（`BDMA、三元酸工艺流程图.dwg`，18 张图幅）：
`（胺化反应工段）1002` 输出 80 个图元 / 144 条连线、34 个新图元定义，转换约 1.8s；
18 张图幅的图元/连线数与旧逐条转换脚本逐张一致。AI 复核 `free` 实测约 93s 返回 12 条建议。
浏览器端到端由 `scada-agent` 的 4 步向导驱动，证据见
[分步表单](../scada-agent/frontend/graphics/agent/README.md) 与运行截图
[`docs/01-pid-graphics-runtime.png`](docs/01-pid-graphics-runtime.png)。

## 底图导入（整套图纸 / 单张图幅）

真实工艺图的模型空间常把十几张 A1 图框并排摆在一起。整套铺进一个 16:9 画布会缩成一条细线，
用户看到的就是「导入成功但画布上什么都没有」。所以 `inspectDxf().sheets` 会按**几何**识别图幅，
不依赖图层名：

- 从 LINE / LWPOLYLINE / POLYLINE 收集水平/垂直边，并沿 INSERT 展开块里的图框；
- 取 `宽 400–3000 / 高 300–2000 / 宽高比 0.9–2.5` 的矩形，剔除被更大图框包含的标题栏/会签栏；
- 标题取框内 `（……）` 文本，图号取离标题最近的 4 位数字；`entityCount` 供 UI 默认选中内容最多的一幅。

底图流程是 `renderCadSvg(text, { layers, width, height, viewport, stroke, textFill })`：

1. 复用 `collectDxfItems` 的块展开、阵列、矩阵与圆弧采样，保证底图与可编辑导入的几何同源；
2. 未传 `viewport` 时按所有点的 0.1%/99.9% 分位裁包围盒（全量跨度明显更大时才裁），
   避免远处飞点把主体缩成几像素；
3. 视口外的图元丢弃，折线按 0.35px RDP 抽稀、坐标取整，文字保留为 `<text>`；
4. 返回 `svg`；调用方转成 `data:image/svg+xml;base64,…` 写进 `DrawingScene.backgroundImage`。

底图不生成 `DrawingShape`，**不占 500 个可编辑对象上限**，不可选中、不可拖拽、不计入对象数；
需要绑定设备/点位的设备仍由用户在图元库里另行摆放，再按普通图元配置绑定。画面资产仍有 4 MiB
硬限，Agent 在应用前按 3.6 MiB 预检；超限时要求改选单张图幅或减少图层。

## 边界

- 不做 CAD 编辑器：不提供拾取、标注、块编辑；导入完就是普通画布图元。
- 不上传服务器：文件留在浏览器，不经过转换服务。
- 不写数据库：原始字节不入库；仅为用户提供「下载来源归档 / 下载原始 CAD」。
- 不把几何自动等同设备：DXF 里的矩形不会自动变成「水池」，设备族映射必须由用户或 AI 显式指定。

## 验收

```bash
cd /path/to/<repo>
node --test studio/packages/biz/scada-cad/tests/decode.test.mjs \
           studio/packages/biz/scada-cad/tests/import.test.mjs \
           studio/packages/biz/scada-cad/tests/svg.test.mjs \
           studio/packages/biz/scada-cad/tests/blocks.test.mjs
```

`node --test` 直跑会报 `Cannot find package 'dxf-parser'`——那是依赖解析未经过宿主别名钩子，不是用例失败。
用宿主的钩子入口即可在本地跑：

```bash
cd ui && node scripts/scada/run-tests.mjs '../studio/packages/biz/scada-cad/tests/*.test.mjs'
```

2026-12-13 本地实测（宿主别名钩子）：`decode 2 + import 14 + svg 6 + blocks 4 = 26` 条，`# pass 26 / fail 0`。
`blocks.test.mjs` 覆盖块定义归一化、设备族识别、图幅过滤与 `custom_` 前缀；真实 DWG 的 18 张图幅一致性
用一次性脚本对比旧转换结果（80/144 等），不写入仓库。
真实 DWG 的浏览器用例需要样本文件与 Playwright，在 182 TeamCity 执行：

```bash
cd ui && DWG_FIXTURE=/path/to/sample.dwg bun run test:cad:browser
```

真实 DWG 样本由环境变量提供，客户原图不入库；浏览器证据写入宿主 `ui/artifacts/cad-import/`。
**第三方许可**：`@mlightcad/libredwg-web` 与 LibreDWG 为 GPL-3.0，分发含该解码器的产物须遵守其许可
并提供对应源码与许可文本，不能把第三方库宣称为 MIT。生产打包在 182 TeamCity 执行。
