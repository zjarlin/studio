# 同画布功能块计算

组态图元与功能块共用现有 Leafer 画布、坐标、选择、拖拽、撤销和图纸保存。仅依赖 `@baklavajs/core@2.8.1` 与 `@baklavajs/engine@2.8.1`；不引入 BaklavaJS 渲染器。宿主提供依赖，Vite 将两包 dedupe 到宿主。

## 使用

在图元分类 `FBD` 中添加数据源、数值/布尔常量、加减乘除、限幅、大于、与/或/非、条件选择。常量从对象基本属性配置；数据源沿用现有数据绑定入口：**选中数据源块 → 属性面板「交互」标签 → 「数据绑定」→ 运行态「设备点位 / 租户位号 / 接口资产」**，只有数据源块允许绑定，常量块与普通计算块的输入只能由数据连线提供。工具栏「数据连线」选择来源功能块、目标对象和输入端口，可查看输出、删除连接；面板没有任何功能块时直接提示去 FBD 分类放「数据源」块，连接被拒时在面板内给出原因（具体校验信息仍在画布顶部错误条）。普通「连线」仍代表工艺管道。

### 数据源块只认三类真实来源

| 来源 | 绑定形状 | 取值 |
|---|---|---|
| 设备点位（内置点位数据） | `binding = { deviceId, key, maxAgeMillis }` | 宿主按设备点位采样 |
| 租户变量 | `binding = { variableId, maxAgeMillis }` | 宿主按变量定义求值 |
| 接口资产 | `binding = { api: { code, path?, script?, maxAgeMillis } }` | 宿主按接口预取响应再按路径/脚本取值 |

数据源块**没有常量输入**：要写恒值请用 `数值常量 / 布尔常量` 块，否则「工艺里的转速」会被写成死数。设备点位与接口取值的读数质量（good/bad/stale/missing）原样往下游传播，采不到就输出 `missing`，不补零、不回退常量。租户变量本身也可以是接口来源（`source: "API"`），一条接口数据可被多个功能块共用，改地址只改一处。

图元支持 `data:value`、`data:fillFraction`（0～1）、`data:state`（布尔映射为运行/空闲）与 `data:speed`（转速 r/min，运行态画在图元上方并带额定比例条）；文本形状接受 `data:value` 并展示格式化数值。设备的额定转速是图元属性（`config.speed`），只当比例基准；转速必须由数据源块连入 `data:speed`，采不到时不会拿额定值冒充实时值。每个输入只有一个来源；目标已有数据绑定或为可写输入控件时拒绝连接。第一版不把计算结果反向写设备，也不执行画面事件。

设计态保留功能块和紫色虚线，运行态隐藏它们，仅将结果投影到显示对象。显示投影不写回图纸，恢复设计态保留原图。计算随页面生命周期运行，关闭页面后不执行；没有 PLC 扫描周期、PID、定时器或反馈回路。

## 模型与边界

- 功能块仍是 `DrawingNode`，图元编码为 `fbd-*`，常量值存 `config.value`。
- 数据连线仍是 `DrawingConnection`，额外标记 `kind: 'data'`；未标记的旧线仍是工艺管线。
- `model.mjs` 定义端口和校验。允许未接完的草稿，拒绝错误方向、静态类型冲突、重复输入和循环。
- `engine.mjs` 用 BaklavaJS `DependencyEngine` 执行，宿主传入只读采样快照，不访问 HTTP、DOM 或设备；引擎按需加载。
- 值、质量、采样时间一起传播，时间取参与输入最早值；坏质量、过期、缺失、动态类型错误和除零清除下游旧值，不补零。
- `useDataflow.ts` 在图或采样改变时计算，旧异步任务不允许覆盖新结果。当前按整图重算，尚未实现节点级增量求值。
- `presentation.mjs` 生成运行投影。FBD 的界面和计算定义共享，但每个画面实例独立。
- JVM 保存入口 `validateDrawingReferences` 调用 `ScadaDrawingFbd.kt` 做同等结构校验；原数据源租户与权限检查继续生效。

## 验证

在消费仓库 `ui/`、182 TeamCity 执行：

```sh
bun run verify:fbd
```

浏览器脚本使用真实 `IndustrialLibrary`、`DrawingCanvas` 和 BaklavaJS，控件通过 Playwright 真实输入操作。`CHROMIUM_PATH` 指向系统 Chrome，在 Linux 上使用 `xvfb-run -a`。产物在 `ui/artifacts/fbd/`；`FBD_NEGATIVE=calculation|runtime|quality|render` 分别破坏计算、运行隐藏、质量传播与实际绘制，必须使对应检查失败。

后端用 `ScadaDrawingFbdTest` 验证保存边界。独立编译这两个文件和真实 `PlatformExceptions.kt` 可验证校验器，但不能替代全后端构建或真实数据库/API 联调。

2026-11-13：182 TeamCity 独立快照验证 #8927 通过。包含 30 条既有画布/绑定回归、6 条真实 BaklavaJS 计算与模型测试、4 条 JVM 校验器测试、定向 vue-tsc、8 项浏览器/打包检查，以及 4 组具名失败的负样本。浏览器截图、结果与构建日志保存在消费仓库 `ui/artifacts/fbd/`。打包范围是使用真实画布组件的验证入口，不代表全站构建或线上部署；保存刷新验证使用浏览器持久化，尚未完成真实后端 API/数据库联调。
