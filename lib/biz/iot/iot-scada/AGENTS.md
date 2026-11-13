# iot-scada 使用指南

## 职责和入口

本模块只负责 scada，实现位于 `src/main/kotlin/site/addzero/biz/iot/scada`。包内 README 与 Controller/Service 是真实 API 入口。宿主在 module.yaml 声明 `//studio/lib/biz/iot/iot-scada` 即可消费；沿用宿主的 Koin 和 Controller 注册机制，不另建 JVM 入口。

## 依赖与配置

实体、DTO、Service 接口来自 `../iot-contracts`（手写源码）；功能依赖见本模块 module.yaml。协议能力复用相邻 device-runtime、protocol-reader，禁止反向依赖父聚合模块。契约源码为手写 Kotlin（`../iot-contracts` 的 `src/main/kotlin`），Studio 代码生成器已移除，不再有 `codeStudioSync` 或脚手架登记。

数据库、租户上下文和调度生命周期由宿主提供，默认配置仍在 backend 的 YAML。异常沿用领域和传输层处理；UNKNOWN 设备执行结果不得自动重试。数据库测试只能使用隔离测试库。

## 验证

在 iot-platform 根目录执行 `./studio/kotlin test -m iot-scada`；独立 Studio 仓库使用 `./kotlin test -m iot-scada`。跨域集成验证另执行 `./studio/kotlin test -m iot-tests`。测试辅助库 iot-test-support 只作 test-dependency。

图元 HTML、SVG、模板、Vue 原始源码、路径及取值脚本不设字符或行数上限，保存仍受单条资产 4 MiB 总字节边界约束。完整内联 `<script>` 可存储，仅由前端隔离 iframe 执行；外链脚本、事件属性与嵌套执行容器仍拒绝。`html.vueSource` 保留 Vue SFC 原文，`html.source` 为宿主编译产物。`html.script` 是独立的取值脚本字段，不等于源码内联 JavaScript。

## 图元多文件源码包

`content.html.sourcePackage` 可选；出现时必须为 `{version:1, entry, dependencies, files:[{path,content}]}`，包与文件拒绝未知键和无效类型。入口必须指向包内 `.vue` 文件；依赖仅允许不重复的 `vue`、`echarts`，且必须包含 `vue`。路径最多 240 个 ASCII 字符，由非空的字母/数字/下划线/点/短横线段组成，禁止绝对路径、`.`/`..`、反斜杠、重复路径，扩展名仅 `vue/ts/js/mjs/css`。

源码包最多 32 文件，每文件 UTF-8 不超过 128 KiB，总源码不超过 512 KiB；这是源码包专用边界，既有 `html.source`、`html.vueSource` 的规则不变，整条资产仍受 4 MiB 总边界保护。`html.source` 仍必须提供编译 HTML，源码包与编译产物同时落库，原文不得丢弃或改写。服务端不执行或编译源码；运行时继续由前端既有 sandbox 渲染编译产物，不能因声明依赖放宽外链脚本校验。

校验入口为 `ScadaSymbolSourcePackage.kt`，与 `packages/common/canvas-kernel/src/template/source-package.mjs` 契约保持一致；真实持久化测试在 `ScadaAssetStoreTest.kt`，覆盖连接重开、租户隔离、乐观锁、非法保存回滚与 UTF-8 字节边界。
