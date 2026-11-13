# 画布页面 Agent

`CanvasAgentTools.vue` 挂在 `IndustrialLibrary` 的编辑态。页面底部聊天复用 [`common/page-agent`](../../../../../common/page-agent/README.md)，没有独立文生 3D 聊天窗口。未提供 PageAgent 的宿主仍可使用 CAD 导入与直接转换。

- DWG / DXF → 浏览器 Worker 解码 → 按图层预览 → 应用到现有可编辑图元。应用作为一次撤销记录，随后使用宿主原有保存按钮保存 2D。
- 画布 → `drawingToIndustrial` → 已有工业 DSL 校验器 → 已有 `IndustrialViewport` / Three.js 编译器。
- 自然语言 → 同一 PageAgent 的 `preview_industrial_scene` 工具 → 同一 DSL/预览器。可继续对话修改，并导出场景 JSON 或 GLB。
- AI 2D 命令先验证/预览，人工应用；页面变化、运行态切换、请求取消后不执行迟到工具。画布版本改变后预览不得覆盖新编辑。
- 归一化 DXF、图层/handle/矩阵、归一化变换与 3D 结果暂存当前编辑器，通过「下载来源归档」保存为 JSON。现有服务端 2D 校验会剥离额外字段，因此这里不假称已经持久化来源或 3D。归档不是普通 `.scada` 文件。「下载原始 CAD」单独保留所选文件的原始字节；DWG 归档中的 source 是转换后的 DXF，文件名使用 .dxf。

示例：导入 DXF 后对页面助手说「读取当前画布；这些矩形是水池，按图元 ID 映射成 basin，池深 3 米。先询问比例，再生成 3D」。CAD 几何不自动等同设备：必须由用户或 AI 明确指定 shape ID 的 `equipmentOverrides.type`。未给尺寸时使用示意尺寸并显示警告，不承诺由单张二维图恢复工程精确三维。

依赖由宿主提供：Vue、vue-i18n、Three.js、dxf-parser 1.1.2、Deep Chat 2.5.1；Vite dedupe 与宿主版本一致。DWG 额外依赖 @mlightcad/libredwg-web 0.8.8（GPL-3.0）及其 WASM，浏览器自动转换；二进制 DXF 仍需另存 ASCII DXF；字体、标注样式、线型不保证还原。详见 [CAD 导入](../cad-import/README.md) 与 [转换桥](../three-bridge/README.md)。

验收由宿主 `ui/scripts/verify-web.mjs` 驱动真实 Vue/Deep Chat/画布交互；模型网络边界用确定性 SSE fixture，不消耗真实密钥。安装、单测、类型检查、构建及浏览器验证仅在 182 TeamCity 执行。
