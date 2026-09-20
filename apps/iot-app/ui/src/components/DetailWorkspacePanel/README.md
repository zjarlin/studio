# 详情面板注册

生成器的 `CUSTOM_PANEL` 页签通过 `componentKey` 查找宿主注册组件。应用启动前调用 `registerWorkspacePanel(key, loader)`；组件接收 `owner: {modelCode,id}`、`record`，发出 `refresh` 时重新加载根对象。ID 保留字符串精度。未注册组件显示明确错误，元数据不能指定任意源码路径。

注册表可接收第三个参数作为固定组件 props。面板可暴露 `beforeLeave(): Promise<boolean>`，生成工作台在切页或关闭前调用；返回 false 保留当前内容。注册键仍只能来自本地受控注册表。
