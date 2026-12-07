# 交付检查

> 从 `studio/AGENTS.md` 迁出（判据与措辞沿用原文件；相对链接已按新位置改写，个别过期数字已按 2026-12-05 的仓库现状核实更新）。studio 是独立 git 子仓，它的 `AGENTS.md`
> 与包级 `AGENTS.md` 共用同一份 32768 字节项目指令预算，超出的尾部会被静默丢弃；
> 本文件不计入预算，按需打开。

## 交付检查

- 新增能力前按「模块归属」判断它属 `biz`、`system` 还是 `common`，以及属通用库、宿主适配层还是业务应用；禁止把业务实现下沉到 `system`/`common`。
- 修改公共契约时检查兼容性、可配置性、错误语义和跨宿主复用能力，并提供相应测试。
- 新增常规业务代码时，先判断能否用运行时元数据（`runtime_resource` + Avue option）覆盖；不能覆盖的交互才写手写页面与手写 Controller，并把手写部分限制在明确的领域逻辑或适配边界内。
- 检查所有 `call.respond*` 都是独立响应语句，且没有内联请求解析、Service 调用、响应构造或转换逻辑。
- 完成修改后扫描源码、配置、文档和有效路径，确认没有品牌前缀或业务环境硬编码残留。

## 测试文件位置（完整条款）

## 测试文件位置

- 单元测试一律放在所属包 / 工具自己的 `tests/`（历史存量也接受 `test/`）目录，**不准与源码同目录**。`studio/packages/<bucket>/<pkg>/tests/*.test.mjs`、`studio/scripts/<tool>/tests/*.test.mjs`、`ui/test/*.test.mjs` 是标准形态。
- 原因是三条真实代价：测试会跟着 `frontend/` 每次搬文件改 import 路径；`tsconfig` / 打包器的 `packages/**/*` 通配会把测试捞进 program 与产物候选；测试 glob 落空时命令静默通过，看起来像全绿。
- 目录即入口：包级命令写 `bun test tests` 或 `node --test 'tests/**/*.test.mjs'`，宿主聚合命令写 `'../studio/packages/biz/scada-*/tests/**/*.test.mjs'`，不再按 `frontend/<子目录>` 逐条列举。
- 测试专用夹具（`*.testkit.mjs`、`widget-test-kit.mjs`、固定语料）可以留在源码旁边，但只有测试能 import 它；被生产代码引用就不再是测试夹具。
- 该约束已由门禁强制：`node studio/scripts/feature-package-check/cli.mjs` 的第十五条会逐个扫描 `*.test.*` / `*.spec.*`，出现在 `tests/` / `test/` / `__tests__/` 之外即红；回归在 `scripts/feature-package-check/tests/index.test.mjs`。
