# 过程仪表插件

`PROCESS_INSTRUMENTS_PLUGIN` 是统一画布的生产插件样板，提供数值显示器图元，并同时演示：

- Vue 运行态组件；
- Leafer `render` 扩展与资源清理；
- 属性与双击事件贡献；
- `leftPanel`、`toolbar`、`inspector`、`rightPanel` 四类界面贡献。

应用壳只在 `src/features/scada/symbol-plugins.ts` 装配插件，不复制图元或组件实现。新增行业插件继续放在本目录同级，并遵循 `canvas-kernel/skills/symbol-plugin-authoring/SKILL.md`。
