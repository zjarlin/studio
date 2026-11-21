# 功能块图计算功能包（@zjarlin/scada-fbd）

「同一张画布上的计算」：功能块（加减乘除、限幅、比较、与/或/非、条件选择、常量、数据源）的块定义与
求值引擎、运行态投影、以及填写数据连线的浮层。图元负责显示、功能块负责计算，两者共用同一套
Leafer 坐标、选择、拖拽、撤销与图纸保存——所以它不是独立的流程图编辑器，而是画布的一个能力切片。

单独成包的理由是**依赖方向**：求值引擎只有 BaklavaJS 两个包（`@baklavajs/core` 与
`@baklavajs/engine`，都钉 `2.8.1`），没有渲染器、没有 Vue 组件库。编辑器只需要块定义来画方块，
运行态只需要引擎来算数，把引擎塞进编辑器会让每个只开一次编辑页的宿主都背上计算依赖。

## 目录

| 文件 | 职责 |
| --- | --- |
| `frontend/graphics/fbd/plugin.mjs` | `FBD_PLUGIN`：把 13 种功能块转成画布图元（`id: fbd-*`、`category: fbd`、静态 `parts`），只贡献定义，不装 BaklavaJS 渲染器 |
| `frontend/graphics/fbd/engine.mjs` | `createDataflow(scene)`：用 BaklavaJS `DependencyEngine` 求值；宿主传入只读采样快照，引擎本身不访问 HTTP / DOM / 设备 |
| `frontend/graphics/fbd/presentation.mjs` | `dataflowPresentation(scene, result, statusText)`：生成运行态投影，把结果投到显示对象上 |
| `frontend/graphics/fbd/useDataflow.ts` | Vue 组合式封装：图或采样变化时重算，旧异步任务作废，不允许覆盖新结果 |
| `frontend/graphics/fbd/DataConnections.vue` | 「数据连线」浮层：选来源块、目标对象、输入端口，列出现有数据线并可删除 |
| `frontend/graphics/fbd/messages.ts` | 本包中英文词条，只挂在组件内部（`useI18n({ useScope: 'local' })`） |

块的**模型**（端口、静态类型、环检测、`FBD_BLOCKS`、`dataPorts`）不在本包，在
`@scada-kernel/graphics/fbd/model.mjs`：保存校验、JVM 侧 `ScadaDrawingFbd.kt` 与前端必须读同一份定义，
所以模型必须待在零依赖的 kernel 里。

## 依赖

| 依赖 | 形式 | 说明 |
| --- | --- | --- |
| `@zjarlin/scada-kernel` | `peerDependencies` | 功能块模型、端口定义、场景与读数类型 |
| `@zjarlin/canvas-kernel` | `peerDependencies` | 画布插件契约与图元 `parts` 渲染 |
| `@baklavajs/core` `@baklavajs/engine` | `peerDependencies`，`2.8.1` | 只取核心与引擎，不引渲染器；宿主 Vite 需 dedupe 到同一份 |
| `vue` `vue-i18n` | `peerDependencies` | `useDataflow` 与连线浮层 |

方向：**只能依赖 `scada-kernel` 与 `canvas-kernel`**。本包不依赖 `scada-editor`：
编辑器把 `FBD_PLUGIN` 加进插件列表、把 `DataConnections` 挂到工具栏，方向始终是编辑器 → 本包。

## 运行语义（改动前必读）

- 数据连线仍是 `DrawingConnection`，额外标 `kind: 'data'`；未标记的旧线仍是工艺管线。
- 数据源块只认三类真实来源：设备点位 `{deviceId, key, maxAgeMillis}`、租户变量
  `{variableId, maxAgeMillis}`、接口资产 `{api: {code, path?, script?, maxAgeMillis}}`。
  数据源块没有常量输入，写恒值要用常量块。
- 值、质量、采样时间一起往下游传播；坏质量、过期、缺失、动态类型错误与除零**清除下游旧值**，
  不补零、不回退常量。采不到就是 `missing`。
- 设计态保留功能块与紫色虚线，运行态隐藏它们，只把结果投影到显示对象；投影不写回图纸。
- 计算随页面生命周期运行，关闭页面即停；没有 PLC 扫描周期、PID、定时器或反馈回路，
  第一版也**不把计算结果反向写设备**。

## 边界

- 不做画布编辑：放块、拖拽、连工艺管线、撤销都在 `scada-editor`。
- 不做保存校验：图纸结构校验在 kernel 模型 + JVM 侧，本包只求值。
- 不做取数：采样快照由宿主传入，本包不写 URL、不读登录态、不轮询。
- 不引 BaklavaJS 渲染器：节点外观一律由画布图元 `parts` 决定，避免出现第二套节点 UI。

## 验收

```bash
cd /Users/zjarlin/projects/water-treatment
# 引擎用例（本机需已安装 @baklavajs/core，本机未装会报 Cannot find package）
node --test studio/packages/biz/scada-fbd/frontend/graphics/fbd/engine.test.mjs
```

`node --test` 直跑会报 `Cannot find package '@baklavajs/core'`——那是别名未注册，不是用例失败。
走宿主钩子本地可跑：

```bash
cd ui && node scripts/scada/run-tests.mjs ../studio/packages/biz/scada-fbd/frontend/graphics/fbd/engine.test.mjs
```

2026-11-21 本地实测 `# tests 8 / pass 8 / fail 0`。含浏览器与负样本的完整验证在 182 TeamCity 的消费仓库执行：

```bash
cd ui && npm run verify:fbd
```

浏览器脚本用真实 `IndustrialLibrary`、`DrawingCanvas` 与 BaklavaJS，通过 Playwright 真实输入操作，
负样本 `FBD_NEGATIVE=calculation|runtime|quality|render` 必须让对应检查变红；后端由
`ScadaDrawingFbdTest` 验证保存边界。浏览器与生产打包在 182 TeamCity 执行。
