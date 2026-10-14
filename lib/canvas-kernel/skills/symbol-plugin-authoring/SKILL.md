---
name: symbol-plugin-authoring
description: 为 canvas-kernel 新增或迁移图元插件，包括图形、属性、事件和界面插槽贡献；适用于把现有 Vue/Leafer 组件或行业图库暴露到统一画布，不用于创建第二套应用壳或执行任意脚本。
---

# Symbol Plugin Authoring

先读取 `references/contract.md`。涉及事件时再读取 `references/event-catalog.md`。

## 工作流

1. 找到组件的真实几何、属性和事件来源，保留现有稳定 id 与尺寸，不复制业务运行时。
2. 创建一个导出 `CanvasPlugin` 的 `.mjs` 模块。插件 id 与所有图元 id 在注册表全局唯一。
3. 将可编辑配置声明为 `properties`；`apply` 只能是确定性纯函数，返回节点补丁。
4. 将交互声明为 `events`；`onEvent` 只返回动作数据，不访问 DOM、网络、数据库或全局宿主。
5. 仅在确有面板组件时贡献 `slots`，组件仍由宿主提供依赖与权限上下文。
6. 从模块目录或仓库根运行 `scripts/validate-plugin.mjs`。修完全部中文错误后，再接入宿主注册表。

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
