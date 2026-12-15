# 画布页面 Agent

`CanvasAgentTools.vue` 挂在 `IndustrialLibrary` 的编辑态。页面底部聊天复用 [`system-agent` 的页面助手](../../../../../../system/system-agent/frontend/components/page-agent/README.md)，没有独立文生 3D 聊天窗口。CAD 导入是独立的 4 步表单（`CadImportWizard.vue`），未提供 PageAgent 的宿主也能完成导入与直接转换；只有「AI 复核」需要宿主提供 `recognize`。

- 「导入 CAD」打开 4 步表单，不再把整张图一次性铺到面板：
  1. **选择文件**：`.dwg` / `.dxf` 拖入或选择；DWG 在本机浏览器里转 DXF，原始字节不上传后端。
  2. **图幅与图层**：多图幅图纸默认选内容最多的一张，图层可全选/清空/多选；只转换勾选范围。
  3. **识别与预览**：一次产出「图元 + 连线」统计、可编辑/底图模式、位号→设备族表格与实时预览；
     「请 AI 复核」调用宿主的 `cadRecognition`（模型固定 `free`），只回填有把握的映射，几何仍由本地规则生成。
  4. **确认导入**：显示图幅、模式与对象数；勾选「保存新图元到全局图库」后先写 `custom_*` 定义再应用，
     整个应用仍是一次撤销记录，随后使用宿主原有保存按钮保存 2D。
- 超过 500 个对象时改用「作为底图」：默认选中自动识别出的内容最多的图幅，`renderCadSvg` 输出 SVG data URL
  写进 `scadaDrawing.backgroundImage`，不参与选择/对象计数；图幅可在第 2 步换另一张，识别不到标准图框时按整图处理。
  底图不计入 500 个可编辑对象，但画面资产仍有 4 MiB 硬限，应用前按 3.6 MiB 预检。
- 画布 → `drawingToIndustrial` → 已有工业 DSL 校验器 → 已有 `IndustrialViewport` / Three.js 编译器。
- 自然语言 → 同一 PageAgent 的 `preview_industrial_scene` 工具 → 同一 DSL/预览器。可继续对话修改，并导出场景 JSON 或 GLB。
- AI 2D 命令先验证/预览，人工应用；页面变化、运行态切换、请求取消后不执行迟到工具。画布版本改变后预览不得覆盖新编辑。
- **3D 场景随画面一起保存**：画面资产内容里 `industrialScene` 与 `scadaDrawing` 平级（各自独立校核，互不改写）。
  `CanvasAgentTools` 产生新场景时 `emit('scene')` → `IndustrialLibrary` 转成 `industrial-scene` →
  `ProjectDrawing` 持有并在保存画布时作为 `industrialScene` 提交；重新打开画面时从 `read-drawing` 回填。
  保存语义是三态的：**不传 = 保留服务端已有场景**、传对象 = 覆盖、传 `null` = 清空；
  因此没打开过 3D 预览的宿主不会把别人存好的场景抹掉。保存前 `measureContent()` 先按 4 MiB 硬限拦截。
- 归一化 DXF、图层/handle/矩阵与归一化变换仍只暂存当前编辑器，通过「下载来源归档」保存为 JSON；
  CAD 原始字节不入库。「下载原始 CAD」单独保留所选文件的原始字节；DWG 归档中的 source 是转换后的 DXF，文件名使用 .dxf。

示例：导入 DXF 后对页面助手说「读取当前画布；这些矩形是水池，按图元 ID 映射成 basin，池深 3 米。先询问比例，再生成 3D」。CAD 几何不自动等同设备：必须由用户或 AI 明确指定 shape ID 的 `equipmentOverrides.type`。未给尺寸时使用示意尺寸并显示警告，不承诺由单张二维图恢复工程精确三维。

依赖由宿主提供：Vue、vue-i18n、Three.js、dxf-parser 1.1.2、Deep Chat 2.5.1；Vite dedupe 与宿主版本一致。DWG 额外依赖 @mlightcad/libredwg-web 0.9.10（GPL-3.0）及其 WASM，浏览器自动转换；二进制 DXF 仍需另存 ASCII DXF；字体、标注样式、线型不保证还原。详见 [CAD 导入](../../../../scada-cad/frontend/graphics/cad-import/README.md) 与 [转换桥](../../../../scada-3d/frontend/graphics/three-bridge/README.md)。

分步表单的证据见 `docs/01-cad-wizard-scope.png`（图幅与图层）与 `docs/02-cad-wizard-recognition.png`（AI 复核后）。
2026-12-13 本地用真实 Chrome + 真实 DWG 走完 4 步：`（胺化反应工段）1002` 得到 80 图元 / 144 连线，
保存后重新打开画面为可编辑图元（无 `backgroundImage`），运行态 0 pageerror / console.error；
AI 复核 `free` 约 93s 返回 12 条建议，页面无报错。

### 转为 3D

![DXF 转换后的工艺场景与导出栏](docs/03-cad-preview.png)

「图元 → 设备族映射」和「转换说明与警告」可以展开检查，底部保留保存状态、可编辑 JSON 及 GLB 导出。
示例来自合成 DXF；[工作台、手机截图和浏览器验收记录](../../../../scada-3d/frontend/views/scada/text-to-3d/industrial/README.md#可视化验收)与场景编译器同包。
2026-12-14 在 `ui` 下通过 Playwright CDP 连接 182 TeamCity 代理主机的独立 Chromium 151，运行 `scripts/verify-web.mjs`，16 项通过（退出 0），包括真实下载并校验 GLB 容器。模型接口使用 SSE 测试数据，未触发生产部署。

验收由宿主 `ui/scripts/verify-web.mjs` 驱动真实 Vue/Deep Chat/画布交互；模型网络边界用确定性 SSE fixture，不消耗真实密钥。安装、单测、类型检查、构建及浏览器验证仅在 182 TeamCity 执行。
