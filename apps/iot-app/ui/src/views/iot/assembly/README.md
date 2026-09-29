# 产品与设备工作台

通过 `register.ts` 注册 `iot.assembly`，由元数据生成详情页加载。`useAssembly.ts` 管理共享草稿和修订；模型、连接、行为、运行、模拟分别由独立面板维护。所有根对象 ID 用字符串传输。

菜单实际入口为 `generated/IotDevice` 和 `generated/IotProduct`；不可手改生成页。新面板复用 `/iot/{device|product}/assembly` 聚合接口，协议与驱动来自 `/capabilities`，不使用协议数据库字典。

模拟会话使用 `/simulation`，真实控制使用 `/write`、`/invoke`。网络错误后保留操作请求标识，禁止自动重发为新请求。模型按 WoT TM 导入、发布新版本和导出。

产品/设备的子页结构由低代码元数据生成，分别注册 `iot.assembly.models`、`connections`、`behaviors`、`observations`、`simulation`。`AssemblyWorkspace` 按注册时传入的 section 展示对应面板；离开未保存配置时提示。设备采集历史使用生成的 REST_PAGE 表格及 `/history-page` 服务端分页，默认最近 24 小时。
