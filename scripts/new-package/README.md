# 新功能包脚手架与依赖 catalogs（`new-package`）

负责人：@owner-frontend。范围：新功能包的**目录骨架**与**依赖版本的单一真源**。

回答两个问题：

1. 「npm 有 `package.json` 模板吗，像 Gradle 复合构建 / Kotlin toolchain 那样？」——
   有，但它不在 npm 里，而在 **bun workspaces 的 `catalogs` 分组**（版本真源）+ 本目录的模板（文件骨架）。
2. 「`vue`、`element-plus`、`@zjarlin/http` 这些每个模块都在用的东西，能不能只写一次？」——
   能，写一次在根 `package.json` 的 `catalogs.<组>` 里，子包写 `catalog:<组>`。**但**「最小功能模板」
   不能按「出现频率最高的几个」来定，只能按「模板文件真的 import 了什么」来定。

## 为什么没有「一份公共 package.json」

先给结论：**本仓 101 份 workspace 清单的依赖交集是空集**（`node studio/scripts/new-package/frequency.mjs`）。
不是「接近空集」，是真的一个包名都没有。

| 量 | 数值（2026-12-13 现算） |
| --- | --- |
| 包清单 | 101 份（`ui` + `backend-ts` + `studio/packages/**`，不含被 `workspaces` 排除的 `element-picker`） |
| 依赖声明 | 1205 条 |
| 不同包名 | 204 个 |
| 不同 `name@spec` 组合 | 232 种 |
| 不同版本写法（`spec` 去重） | 50 种（catalog 迁移后） |
| `workspace:*` 声明 | 709 条 |
| 同一包名有 ≥2 种写法的 | 28 个包名（迁移前）；具名 `catalog:<组>` 与 `catalog:peer` 归一后只剩 `@types/node` 1 个 |
| 全部清单的依赖交集 | **0** |
| 半边形态 | `ui+backend` 20 / `ui` 45 / `backend` 24 / `shared` 12 |
| 根 catalogs | 57 条精确值（frontend 29 / backend 14 / runtime 1 / tooling 12 / sdk 1）+ 27 条 `catalogs.peer` |

所以任何「从现有包抽一份公共清单」的做法都会立刻退化成空文件。模板只能是**新写的**，
并且只包含模板自身要用的东西。

## 机制对比：四种「版本只写一次」的做法

| 机制 | 真源放在哪 | 子模块怎么引用 | 能否钉死版本 | 本仓是否可用 |
| --- | --- | --- | --- | --- |
| Gradle version catalog（`libs.versions.toml`） | 一个 TOML | `implementation(libs.vue)` | 能，`strictly` | 不适用（无 Gradle） |
| Maven BOM / `dependencyManagement` | 一个 POM | 不写 `<version>` | 能 | 不适用 |
| pnpm `catalog:`（`pnpm-workspace.yaml`） | 工作区 YAML | `"vue": "catalog:"` | 能 | 不适用（本仓只认 bun） |
| **bun `catalogs`（根 `package.json`）** | **根清单的具名分组** | `"vue": "catalog:frontend"` | **能，但有坑（见下）** | **本仓采用** |

本仓采用最后一行那套写法，所有版本定义都收进根 `package.json` 的 `catalogs`：

```jsonc
{
  "catalogs": {
    "frontend": { "vue": "3.5.47" },                 // 精确值，dependencies / devDependencies 用
    "peer": { "vue": "^3.5.0" }                      // 范围，peerDependencies 用 `catalog:peer`
  }
}
```

这条路径上有个反直觉的收尾：**`catalogs.peer` 只放「在 `peerDependencies` 里真的出现过的范围」**。
`catalog:frontend` 等精确组需要一条精确值，`catalog:peer` 需要一条范围，两者缺一都会在安装期报
`is not in the catalog`；反过来，早先生成的候选里混进了两条**永远引用不到**的条目 ——
`zod` 只有 `dependencies` 写过 `^4.6.7`、`@types/pg` 只有 `devDependencies` 写过 `^8.16.0`，
它们各自在 `catalogs.peer` 里留了一条没人用的范围（实测 `--check` 报 unused，
`--emit` 在迁移前后给出两份不同的 catalog）。

## 十一条实测行为（bun 1.4.5，逐条有命令/证据）

这些不是读文档得到的，每一条都是踩过之后钉住的；`scripts/new-package/tests/catalog.test.mjs`
把其中可离线复现的部分做成了 23 条用例（`tests/index.test.mjs` 另有 10 条守模板）。

1. **`catalog:<组>` 三个字段都能用**（`dependencies` / `devDependencies` / `peerDependencies`），
   精确版本写 `catalog:frontend` / `catalog:backend` / `catalog:runtime` / `catalog:tooling` / `catalog:sdk`，兼容范围写 `catalog:peer`。
2. **catalogs 只在工作区根的 `package.json` 生效**。子工作区自带目录直接报
   `is not in the catalog`。所以 `workspaceRootOf()` 在碰到 `.git`
   **目录**时取最外层（宿主根；`studio/.git` 是 gitfile，不在那里停）；没有 `.git` 目录的
   临时副本取**最近**一层，避免被 `/` 或 `/tmp` 里遗留的 `package.json` + `bun.lock` 抢走。
3. **catalogs 里的范围会解析到最高版**。目录写 `^3.5.0`，锁里可能出现更新版本
   —— 钉版被悄悄放宽。所以 peer 的范围必须进具名目录 `catalogs.peer`，精确版本放进用途分组。
4. **`overrides` 优先于 catalogs**（两者冲突时以 overrides 为准）。
5. **`npm:` 别名必须原样进 catalogs**。`"@typescript/native": "npm:typescript@7.0.2"` 写成
   `"7.0.2"` 会报 `No version matching "7.0.2" found`，并且 `.bin/tsc` 从 `node_modules`
   里消失（锁里 `packages` 段的 ident 是 `typescript@7.0.2`，与清单里的包名是两件事）。
6. **`@zjarlin/*` 的 peer 必须写 `workspace:*` 字面量**。`studio/scripts/feature-package-check/boundaries.mjs:384`
   硬断言 `version === 'workspace:*'`；写 `catalog:<组>` 判红。
   → 模板的铁律：**内包 `workspace:*`，外部包 `catalog:<组>`**。
7. **两份 program 都要有**：后端 `types: ["bun"]`；前端 `types: ["bun", "vite/client"]` 且
   `lib` 含 DOM（否则 `import.meta.glob` 报 TS2339）。`emitDecoratorMetadata` **故意不开**：
   Bun 按进程级 tsconfig 决定是否生成它，包级设置无效。
8. **零破坏迁移已验证**：历史迁移先使用单个 `catalog`；2026-12-15 再将它拆成具名 `catalogs`，保留 `peer` 范围目录并按 `frontend` / `backend` / `runtime` / `tooling` / `sdk` 分类。原默认目录中
   `--rewrite --apply` 改写 **440 行 / 97 份清单**；改写前备份 `bun.lock`，重新
   `bun install --lockfile-only` 后 `packages` 段逐字节相同（421605 B / 1357 条解析项），
   `bun install --frozen-lockfile` EXIT=0。更早的临时副本对照（283 行 / 78 份清单）
   结论同向。基线必须在**加 catalog 之前**取，而不是拿仓库里旧锁文件当基线。
9. **`--emit` 必须幂等**：把候选写进根清单、把 97 份清单的 440 行改写成
   `catalog:<组>` / `workspace:*` 之后再跑一次，输出必须逐字不变
   （否则「迁移有没有收敛」就只能靠人眼看）。这一条最初不成立：旧 `catalog:` 被当成
   「不覆盖任何版本的范围写法」，每个已迁移包名都变成 conflict（副本里 52 个）；
   补上解引用 + 「只按 peer 字段产 `catalogs.peer`」两条之后才稳定。
10. **不能盲目统一的只剩 `@types/node`**（`ui` 的 22.20.7 与 `permission-meta` 的 24.19.4）。
   `--emit` 的判据是「**精确值必须等于锁解析版本**」，这类一律进 `conflicts` 等人工决定，
   不自动收进 catalog。`@types/bun` / `vite` / `vue` / `sql.js` 等早期分歧已收敛。
11. **`workspaces` 的否定模式是契约**：被排除的独立发布包不算本工作区成员。
   `workspaceMembersOf()` 按正/负模式算成员，把它当外部包（可写 `catalog:<组>`），
   但**不扫描、不改写它的清单** —— 它的 peer 会原样进 npm 包，`catalog:peer` 会让消费者装不上。

## 「最小功能模板」的口径

**最小 = 模板渲染出来的文件真的 import 了什么**，不是「本仓最常见的几个」。

频率只用来决定**形状**（哪条进 peer、哪条进 devDependencies），不直接充当清单内容。
两个口径在本仓给出不同答案，这是刻意的：

| 包 | UI 半边声明率 | 模板里有没有 | 为什么 |
| --- | --- | --- | --- |
| `vue` | 56/65 = 86% | 有（peer + dev） | 页面 `import { ref } from 'vue'` |
| `element-plus` | 47/65 = 72% | 有（peer + dev） | 页面用 `v-loading`（宿主注册，不在包内 import） |
| `@zjarlin/cordis-ext` | 39/65 = 60% | 有（peer / dependencies） | `@Single` / `@inject` |
| `@zjarlin/ui-kit` | 27/65 = 42% | 有（peer） | 页面用 `<ContentWrap>` |
| `@zjarlin/ui-foundation` | 32/65 = 49% | **没有** | 模板一行都没 import；要用 `PageResult` 时再加 |
| `@deepseek-ai/cordis` | 26/65 = 40% | **没有** | 只有 `CompiletimePlugin` 类包需要它 |
| `typescript` | 22/65 = 34% | 有（dev） | `scripts.typecheck` 的执行者 |

按频率累加的覆盖率（`frequency.mjs` 现算；读法：同时声明前 k 个包的包数）：

单独声明率与「同时声明前 k 个」的差，正是「交集为空」的另一种说法：

```
UI 半边（分母 65）        单独声明  与前面全部同时声明
vue                       56      86%   56   86%
element-plus              47      72%   47   72%
@zjarlin/cordis-ext       39      60%   31   48%
@zjarlin/ui-foundation    32      49%   23   35%
@zjarlin/http             28      43%   21   32%
@zjarlin/ui-kit           27      42%   16   25%

后端半边（分母 44）
typescript                39      89%   39   89%
@types/bun                38      86%   38   86%
@deepseek-ai/cordis       28      64%   25   57%
@zjarlin/cordis-ext       27      61%   21   48%
@zjarlin/platform-http-contract 25 57%   18   41%
@zjarlin/tgm-ext          25      57%   17   39%
```

脚本到第 6 个就停：交集已经降到 25% 以下，再往下加只会更小；没有新增信息。

「最小」靠两条用例守住（`tests/index.test.mjs`）：清单里有、源码没 import → 红；
源码 import 了、清单没写 → 红（`typescript` / `vue-tsc` / `@types/bun` / `vue` / `element-plus`
单列工具链白名单，它们不出现为 `import`）。

## 四类半边

`--kind` 与 `feature-package-check` 的目录判据一一对应：

| kind | 目录骨架 | typecheck |
| --- | --- | --- |
| `ui` | `frontend/views`、`frontend/components`、`frontend/index.ts`、`shared/`、`tests/`（**不生成 `pages.ts`**：页面目录本身就是发现契约） | `vue-tsc -p tsconfig.json` |
| `ui-backend` | 上面 + `backend/{controller,service,model}`、`exports["./controllers"]` | `tsc -p tsconfig.json && vue-tsc -p tsconfig.ui.json` |
| `backend` | `backend/{controller,service,model}`、`shared/`、`tests/` | `tsc -p tsconfig.json` |
| `shared` | `shared/`、`tests/`（`types: []`：三边都能 import） | `tsc -p tsconfig.json` |

`ui-backend` 必须两份 program：合成一份之后后端文件也能看见 `document`、前端也能看见 `Bun`，
「这个端点不该用 DOM」在包内永远不报。

## 用法

```bash
# 1) 看频率与写法分歧（只读，不装依赖）
node studio/scripts/new-package/frequency.mjs

# 2) 生成候选 catalogs（不写盘）：stderr 是 conflicts，stdout 是可直接落盘的 JSON
node studio/scripts/new-package/catalog.mjs --emit > /tmp/catalogs.json

# 3) 把清单字面量改写成 catalog:<组>（默认只打印计划）
node studio/scripts/new-package/catalog.mjs --rewrite
node studio/scripts/new-package/catalog.mjs --rewrite --apply
bun install --lockfile-only        # 之后 bun.lock 的 packages 段必须没变

# 4) 迁移后核对清单与 catalogs 是否还对得上
node studio/scripts/new-package/catalog.mjs --check
# 迁移完成后再跑 --emit，输出必须与根清单逐字相同（幂等，见上面第 9 条）

# 5) 生成一个包
node studio/scripts/new-package/index.mjs --kind ui-backend --name @zjarlin/demo-ui \
  --dir studio/packages/biz/demo-ui --slice demo --title 演示 --route /demo/demo \
  --description "演示包：最小功能模板。" [--dry-run]
```

`--dir` 的目录名必须等于 `--name` 里 `@zjarlin/` 后面的名字（`@zjarlin/demo-ui` → `demo-ui/`）。
`index.mjs` 拒绝对已存在的文件写入（列出全部冲突、不写半个包），占位符渲染后有残留直接失败，
并在工作区根缺 catalogs 分组成员时提前报出来（否则那行报错出现在 `bun install` 时、离这里很远）。

## 验收命令

```bash
# 脚手架与 catalogs 的回归用例（33 条：10 条守模板、23 条守 catalogs）；在 studio 根跑
bun run test:new-package

# 端到端：在隔离副本里生成包 → 包内 typecheck / test → 两条门禁（别污染工作树）
cd /tmp/pkg-template-e2e && node studio/scripts/new-package/index.mjs --kind ui-backend \
  --name @zjarlin/gate2-demo-ui --dir studio/packages/biz/gate2-demo-ui --slice gate2 \
  --title 门禁验证二 --route /gate2/demo --description "门禁验证二。"
node studio/scripts/feature-package-check/cli.mjs     # 28 个页面包 0 问题
node studio/scripts/naming-check/cli.mjs              # 86 个包名全一致

# 迁移零破坏：`packages` 段逐字节相同（加 catalog 前取的基线 vs 改写后 relock）
node -e "const fs=require('fs');const grab=f=>{const t=fs.readFileSync(f,'utf8');return t.slice(t.indexOf('\"packages\": {'))};console.log(grab('/tmp/bun.lock.before-catalog')===grab('bun.lock'))"
```

## 不做

- 不自动写根 `package.json`：`--emit` 只打印候选，`--rewrite` 也只改**子包清单**的字面量
  （默认 `--dry-run`，要加 `--apply` 才落盘）。catalogs 本身要不要收某个包名、收成什么版本，
  是人工比对锁文件后的决定；`--emit` 只收至少被 2 份清单声明的外部包，单次出现的依赖
  保留在子包字面量。
- 不替人决定唯一的冲突包 `@types/node`（`22.20.7` vs `24.19.4`）；其余单份清单的独有依赖
  按 `--emit` 规则不进 catalogs。
- 不做 npm / pnpm 的等价物，也不生成 `package-lock.json`、`pnpm-workspace.yaml`。
- 不产出构建物，不做发布；生成的包仍是不产物化的源码包（Vite 直吃源码）。
- 不在模板里塞「因为大家都这么写」的依赖（例：`@zjarlin/ui-foundation` 49% 的 UI 半边在用，
  但模板一行都没 import 它）。

## 证据路径

| 内容 | 路径 |
| --- | --- |
| 迁移前锁文件基线 | `/tmp/bun.lock.before-catalog` |
| 迁移前 109 份清单快照 | `/tmp/pkg-manifests-before-catalog.tgz` |
| `--emit` 迁移后两次输出（必须逐字相同） | `/tmp/catalog-emit2.json`、`/tmp/catalog-emit3.json` |
| 改写后频率原始数据 | `/tmp/frequency-after.json` |
| 隔离工作区副本（用于验证 workspace 否定模式） | `/tmp/wt-catalog-verify.SKTQ7z` |
| 频率原始数据 | `node studio/scripts/new-package/frequency.mjs --json` |
