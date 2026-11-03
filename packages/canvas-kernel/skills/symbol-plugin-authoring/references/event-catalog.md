# 事件与动作目录

## CanvasEventType

- `LOAD`：宿主完成节点加载后主动派发。
- `CLICK`：Leafer `tap`。
- `DOUBLE_CLICK`：Leafer `double_tap`。
- `POINTER_DOWN` / `POINTER_UP`：Leafer 指针按下/抬起。
- `POINTER_HOLD`：宿主在指针或等价键持续按下达到反应时间后派发一次。
- `CHANGE`：宿主数据变化后主动派发。
- `ENTER` / `LEAVE`：Leafer 指针进入/离开。
- `TIMER`：宿主定时器主动派发。

设计态 `editing=true` 不派发；运行态由 `CanvasSurface` emit `event`。`LOAD`、`CHANGE`、`TIMER` 使用暴露的 `dispatch(type, nodeId, value)` 主动派发。

事件贡献可返回自定义数据，具体含义由插件宿主解释。内核只派发事件，不定义或执行动作。
