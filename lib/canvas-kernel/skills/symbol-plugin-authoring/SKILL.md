---
name: symbol-plugin-authoring
description: 为 canvas-kernel 新增或迁移图元插件，包括图形、属性、事件和界面插槽贡献；适用于把现有 Vue/Leafer 组件或行业图库暴露到统一画布，不用于创建第二套应用壳或执行任意脚本。
---

# Symbol Plugin Authoring

先读取 `references/contract.md`。涉及事件时再读取 `references/event-catalog.md`。

## 工作流

1. 找到组件的真实几何、属性和事件来源，保留现有稳定 id 与尺寸，不复制业务运行时。
2. 创建导出 `CanvasPlugin` 的模块：纯几何用 `.mjs`，引入 Vue 组件或第三方包时用 `.ts`，插件 id 与所有图元 id 在注册表全局唯一。
3. 将可编辑配置声明为 `properties`；`apply` 只能是确定性纯函数，返回节点补丁。
4. 将交互声明为 `events`；`onEvent` 只返回动作数据，不访问 DOM、网络、数据库或全局宿主。
5. 仅在确有面板组件时贡献 `slots`，组件仍由宿主提供依赖与权限上下文。
6. 纯 `.mjs` 插件用 `scripts/validate-plugin.mjs` 校验；包含 Vue/TS 导入的插件通过宿主构建加载后调用 `validateCanvasPlugin`，不要直接交给 Node 导入 `.vue`。
7. 项目工作台插件：将插件加入 `apps/iot-platform/ui/src/features/scada/symbol-plugins.ts` 的 `SCADA_SYMBOL_PLUGINS`，沿 `ProjectWorkspace → ProjectDrawing → IndustrialLibrary` 到真实图库、属性面板和画布；独立宿主可直接使用 `<IndustrialLibrary :plugins="[plugin]" />`，或调用 `acquirePlugins` 并释放租约。
8. 修改后运行宿主前端编译；测试按当前用户约定安排，不能把编译当成运行态验收。

## 最小插件

```js
export const EXAMPLE_PLUGIN = {
  id: 'example-symbols',
  symbols: [{
    id: 'example-pump',
    name: '示例泵',
    category: 'machines',
    width: 128,
    height: 128,
    parts: [{ id: 'body', d: 'M 16 16 H 112 V 112 H 16 Z', fill: 'body' }],
    ports: [{ id: 'in', x: 0, y: 64 }, { id: 'out', x: 128, y: 64 }],
    properties: [{ key: 'speed', label: '转速', kind: 'number', default: 1450 }],
    events: [{
      id: 'show-status',
      kind: 'CLICK',
      label: '显示状态',
      onEvent(_payload, node) {
        return [{ type: 'SHOW_MESSAGE', message: `${node.id}：${node.state ?? 'idle'}` }]
      }
    }]
  }]
}
```

不要把组件实例、Pinia store、HTTP client、项目身份或数据库对象放进插件声明。宿主通过事件动作和 slots 注入这些能力。

## 接入已有组件

读取 `references/component-adapters.md`，把组件公开 props 映射到图元 `config`，把 emits 映射到 `EventPayload`。注册的是可复用组件类型；每个节点由 Vue 创建独立实例。

属性值存于图纸节点 `config`。默认值和属性类型在保存、导入及命令执行时校验；`apply` 返回 `{ config: { ...node.config, key: value } }`，不可返回组件实例或可执行代码。

`events.onEvent` 返回动作由宿主处理。项目图纸还可在节点 `eventBindings` 中配置用户事件，两者在运行态合并后由宿主执行；iot-platform 的 `WRITE_DEVICE`、`SET_VARIABLE`、`RUN_FLOW` 与 `HTTP_REQUEST` 经项目级 JVM 动作端点校验工程权限，设备还需验证项目归属。HTTP 默认拒绝，只有应用宿主显式配置精确 origin 白名单后可执行。`OPEN_SCREEN`、`SHOW_MESSAGE`、`DELAY` 留在运行态 UI 宿主。内核不会执行动作。
