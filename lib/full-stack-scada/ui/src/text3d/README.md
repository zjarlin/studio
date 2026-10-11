# 文字生成三维场景

页面由现有 Vue 宿主注册为 `scada/text-to-3d/index`，没有独立服务、登录或应用壳。
浏览器与 Electron 共用 `Text3dWorkbench.vue`、协议校验和 Three.js 几何构建。

## 使用

在“文字生成 3D”输入自然语言，使用既有系统智能体供应商生成完整场景；菜单分组由宿主配置。
页面通过 `/agent/models` 读取供应商模型目录，支持搜索选择或手动输入模型 ID，保存在后端 `scadaText3d` 智能体定义中。
“供应商设置”通过既有 `/agent/settings` 配置 Base URL 与 API Key。这是系统智能体共用配置，修改会影响其他智能体；页面明确提示此范围。
API Key 由后端加密保存，页面只读取掩码；留空保留已有密钥，保存成功清空输入，不写入场景或浏览器本地存储。保存后读取最新模型目录，失败显示真实错误。
调用已有 `/agent/structured-output`，输入为 `{agentCode: 'scadaText3d', input: {request, currentScene}}`。
没有新增模型代理或凭据存储。供应商或模型未配置时显示真实错误，仍可使用示例、手写指令和本地文件。

支持基础几何、储罐、泵和折线管道。`protocol.mjs` 给出完整 JSON Schema 与生成提示词；
`validateScene` 同时校验唯一 ID、有限尺寸、路径和容量。输出为可编辑几何，不是扩散模型生成的任意网格。
位号只作为 GLB extras 元数据保留，本功能不伪造设备实时值。

位置单位米，Y 向上，旋转单位度。所有对象提供 `id/label/kind/position/rotation/size/color/points/tag`。
非管道的 `points` 为空；管道直径取 `size[0]`，路径点相对 `position`。
`buildScene(THREE, document)` 显式接收宿主 Three，引擎创建的几何通过 `disposeScene` 释放。
导出 GLB 使用 Three 官方 GLTFExporter，不包含辅助网格、灯光或选中高亮。

生成结果整体验证成功后提交，失败/取消/过期回复保留当前场景。20 步撤销；
草稿按租户和用户保存在浏览器本地。JSON 可跨端打开，GLB 可被标准 3D 软件或模型库导入。
本地草稿不构成跨用户共享链接；刷新恢复同一浏览器草稿。

## CLI 与验证

在宿主仓库根目录执行（安装宿主 UI 依赖后）：

```sh
node apps/iot-platform/ui/scripts/scada3d.mjs schema
node apps/iot-platform/ui/scripts/scada3d.mjs prompt '两个储罐，一台泵，管道相连'
node apps/iot-platform/ui/scripts/scada3d.mjs example > /tmp/scene.json
node apps/iot-platform/ui/scripts/scada3d.mjs validate /tmp/scene.json
node apps/iot-platform/ui/scripts/scada3d.mjs export /tmp/scene.json /tmp/scene.glb
node apps/iot-platform/ui/scripts/scada3d.mjs generate '蓝色储罐' /tmp/generated.json
node --test apps/iot-platform/ui/scripts/text3d.test.mjs
node apps/iot-platform/ui/scripts/text3d-migration.mjs --check
```

`generate` 使用环境变量 `SCADA_API_URL`（含管理 API 前缀）、`SCADA_ACCESS_TOKEN`，
可选 `SCADA_TENANT_ID`。CLI 输出文件默认拒绝覆盖。模型生成与原文件均经过同一协议校验。
`export` 无需模型服务、GPU 或浏览器。宿主负责提供 `three` 与类型声明，当前锁定版本见宿主锁文件。

首版 PostgreSQL/SQLite 菜单与 Agent 定义由宿主 `text3d-migration.mjs` 物化。
未来协议演进必须添加新迁移，不能重写已上线版本。

