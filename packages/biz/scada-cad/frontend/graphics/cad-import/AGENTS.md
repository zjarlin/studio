# CAD 导入模块维护

本目录负责 `DWG / ASCII DXF → DrawingScene + 来源 sidecar`。纯 DXF 入口为 `index.mjs` 与 `index.d.mts`；浏览器文件入口为 `browser.mjs`，在可取消的 Worker 中使用宿主 `@mlightcad/libredwg-web@0.8.8` 转换 DWG，使用 `dxf-parser` 解析 DXF，再由 `../scene.mjs` 校验场景，不自行实现 CAD 解码器。几何变换在 `geometry.mjs`。WASM 资源别名、许可与示例见 README。

宿主负责原文件保留、用户选择图层、警告展示、持久化、撤销事务与 UI。纯函数没有生命周期资源；浏览器入口每个任务创建 Worker，成功、失败、超时与 AbortSignal 取消时必须 terminate。切页、身份切换和新文件必须取消旧任务，迟到的失败也不能弹回旧预览。错误向调用者传播；不能截断对象上限后假装成功。来源记录不可混进渲染器参数。

新增实体必须增加真实 DXF 测试；测试命令在仓库根执行 `node --test studio/packages/biz/scada-cad/frontend/graphics/cad-import/*.test.mjs`。浏览器用宿主 `cd ui && DWG_FIXTURE=/path/to/sample.dwg npm run test:cad:browser`，通过生产构建及子路径部署验证 WASM、真实文件输入、图层筛选、应用/撤销、原文件下载和取消。模型用例本地可跑：`cd ui && node scripts/scada/run-tests.mjs '../studio/packages/biz/scada-cad/frontend/graphics/cad-import/*.test.mjs'`（2026-11-21 实测 13 条全绿）；浏览器用例在构建机执行。客户图纸不得作为公开测试 fixture 入库；不要把一个 DWG 样本通过说成所有版本或字体均可还原。
