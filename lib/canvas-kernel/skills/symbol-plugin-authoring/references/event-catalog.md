# 事件与动作目录

## ScadaEventType

- `LOAD`：宿主完成节点加载后主动派发。
- `CLICK`：Leafer `tap`。
- `DOUBLE_CLICK`：Leafer `double_tap`。
- `POINTER_DOWN` / `POINTER_UP`：Leafer 指针按下/抬起。
- `CHANGE`：宿主数据变化后主动派发。
- `ENTER` / `LEAVE`：Leafer 指针进入/离开。
- `TIMER`：宿主定时器主动派发。

设计态 `editing=true` 不派发；运行态由 `ScadaCanvas` emit `event`。`LOAD`、`CHANGE`、`TIMER` 使用暴露的 `dispatch(type, nodeId, value)` 主动派发。

## ScadaAction

宿主现有动作类型为 `WRITE_DEVICE`、`SET_VARIABLE`、`RUN_FLOW`、`OPEN_SCREEN`、`SHOW_MESSAGE`、`HTTP_REQUEST`、`DELAY`。插件只声明动作数据，宿主负责鉴权、校验、执行、失败处理和审计。
