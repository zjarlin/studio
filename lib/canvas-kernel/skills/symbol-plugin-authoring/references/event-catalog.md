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

动作类型为 `WRITE_DEVICE`、`SET_VARIABLE`、`RUN_FLOW`、`SHOW_MESSAGE`、`HTTP_REQUEST`、`DELAY`。插件事件由 `events.onEvent` 声明默认动作；项目图纸也可在节点 `eventBindings` 保存用户动作，两者在运行态合并。iot-platform 图纸宿主目前实现 `SHOW_MESSAGE`、`DELAY`、`RUN_FLOW`；设备写入、变量写入、HTTP 请求待经授权的宿主处理器。内核只传递事件，不执行动作。
