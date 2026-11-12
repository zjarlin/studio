# CAD 导入模块维护

本目录只负责 `ASCII DXF → DrawingScene + 来源 sidecar`，入口为 `index.mjs` 与 `index.d.mts`。必须复用宿主 `dxf-parser` 解析协议、`../scene.mjs` 校验场景，不自行实现 DXF 解码器。几何变换在 `geometry.mjs`。示例/API/运行依赖见 README。

宿主负责文件解码、原文件保留、用户选择图层、警告展示、持久化、撤销事务与 UI。函数没有生命周期资源，不修改输入或现有场景。错误向调用者传播；不能截断对象上限后假装成功。来源记录不可混进渲染器参数。

新增实体必须增加真实 DXF 测试；测试命令在仓库根执行 `node --test studio/packages/biz/scada-ui/src/graphics/cad-import/*.test.mjs`。本机只能 `node --check`，实际测试在构建机执行。不要宣称未验证的 DWG、三维或字体还原能力。
