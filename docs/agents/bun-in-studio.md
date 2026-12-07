# 依赖约束：包管理器与 bun workspaces

> 从 `studio/AGENTS.md` 迁出（判据与措辞沿用原文件；相对链接已按新位置改写，个别过期数字已按 2026-12-05 的仓库现状核实更新）。studio 是独立 git 子仓，它的 `AGENTS.md`
> 与包级 `AGENTS.md` 共用同一份 32768 字节项目指令预算，超出的尾部会被静默丢弃；
> 本文件不计入预算，按需打开。

## 依赖约束

- 严禁直接或间接引入任何 Hutool 制品，源码中不得出现 `cn.hutool` 引用；新增或升级依赖后必须检查实际解析的依赖图，发现传递引入时必须显式排除或替换依赖来源。
- 低代码导入导出的元数据、模板、表头映射、字典、校验、行转换和实体转换必须由仓库自研；Apache POI 仅允许作为 `.xls`/`.xlsx` 文件格式读写层。严禁直接或间接引入或使用 FastExcel、AutoPoi 等第三方 Excel 业务封装，其 API 不得出现在运行时实现、业务 Provider 或测试辅助代码中。

### 包管理器与依赖安装（全仓只认 bun）

- 全仓统一 **bun workspaces**（`packageManager: bun@1.4.5`、`bunfig.toml` 的
  `linker = "hoisted"` + `exact = true`）。宿主的根 `bun.lock` 是唯一真源；studio 单独检出时
  本目录的 `bun.lock`（已提交）是唯一真源。**不要**再生成 `pnpm-lock.yaml` /
  `pnpm-workspace.yaml` / `package-lock.json`。
- 守卫实现在 `scripts/lib/package-manager.mjs`，**studio 是唯一能单独检出的半边**，
  所以这份实现住在这里而不是宿主。宿主 `scripts/lib/package-manager.mjs` 只 `export *` 转发，
  四个入口（仓库根 / `ui` / `backend-ts` / 本目录）共用同一份判据与文案。
- `scripts/tests/package-manager.test.mjs`（`bun run test:package-manager`，已挂进 `bun run test`）
  钉住判据本身：四种安装器的结论、bun 版本下限、以及**四个入口结论逐条一致**
  （任何一处被复制成第二份实现，那条用例会先红）。下限常量与 `packageManager` /
  `engines.bun` 的三方一致性也在同一处断言。
- 本目录 `preinstall` 是**三段式**：`assert-package-manager.mjs` →
  `assert-standalone-install.mjs`。后者在宿主仓库里拦「进 `studio/` 单独 install」
  （会就地造出第二棵 `studio/node_modules`）；被改写且已被 git 跟踪的 `bun.lock`
  用 `git checkout -- bun.lock` 还原，未跟踪的才挪到 `/tmp`。
- 版本下限 `>= 1.4.5` 由 `engines.bun` 声明，守卫只拒绝更旧的 bun（不钉死小版本）；
  CI 仍钉死 `1.4.5` 保证可复现。裸 `bun test` 会绕过 `package.json` 脚本，一律 `bun run test`。
- 版本号本身只有宿主根 `package.json` 的 `packageManager` 一处真源；`studio/package.json`
  的 `packageManager` / `engines.bun` 是**副本**，由宿主的
  `node scripts/check-bun-version.mjs` 一并断言（studio 单独检出时没有那个脚本，
  所以 `package-manager.test.mjs` 只钉住本目录内的三方一致，跨仓的部分归宿主门禁）。
- 包内 `typecheck` 写 `tsc`，不写 `bun x tsc` / `npx tsc`：`.bin/tsc` 此刻指向 TS 7 原生
  `tsgo`（`@typescript/native`），而 `bun x tsc` 在同时声明两个 TypeScript 时解析有歧义，
  找不到可执行文件时**退出码仍是 0**（门禁空转）。
