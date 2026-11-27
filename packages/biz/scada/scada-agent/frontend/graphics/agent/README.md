# 画布页面 Agent

`CanvasAgentTools.vue` 挂在 `IndustrialLibrary` 的编辑态。页面底部聊天复用 [`system-agent` 的页面助手](../../../../../../system/system-agent/frontend/components/page-agent/README.md)，没有独立文生 3D 聊天窗口。未提供 PageAgent 的宿主仍可使用 CAD 导入与直接转换。

- DWG / DXF → 浏览器 Worker 解码 → 按图层预览 → 应用到现有可编辑图元。应用作为一次撤销记录，随后使用宿主原有保存按钮保存 2D。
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

依赖由宿主提供：Vue、vue-i18n、Three.js、dxf-parser 1.1.2、Deep Chat 2.5.1；Vite dedupe 与宿主版本一致。DWG 额外依赖 @mlightcad/libredwg-web 0.8.8（GPL-3.0）及其 WASM，浏览器自动转换；二进制 DXF 仍需另存 ASCII DXF；字体、标注样式、线型不保证还原。详见 [CAD 导入](../cad-import/README.md) 与 [转换桥](../three-bridge/README.md)。

验收由宿主 `ui/scripts/verify-web.mjs` 驱动真实 Vue/Deep Chat/画布交互；模型网络边界用确定性 SSE fixture，不消耗真实密钥。安装、单测、类型检查、构建及浏览器验证仅在 182 TeamCity 执行。
