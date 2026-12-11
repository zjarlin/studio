# 新功能包脚手架与依赖 catalog（`new-package`）

负责人：@owner-frontend。范围：新功能包的**目录骨架**与**依赖版本的单一真源**。

回答两个问题：

1. 「npm 有 `package.json` 模板吗，像 Gradle 复合构建 / Kotlin toolchain 那样？」——
   有，但它不在 npm 里，而在 **bun workspaces 的 `catalog`**（版本真源）+ 本目录的模板（文件骨架）。
2. 「`vue`、`element-plus`、`@zjarlin/http` 这些每个模块都在用的东西，能不能只写一次？」——
   能，写一次在根 `package.json` 的 `catalog` 里，子包写 `catalog:`。**但**「最小功能模板」
   不能按「出现频率最高的几个」来定，只能按「模板文件真的 import 了什么」来定。

## 为什么没有「一份公共 package.json」

先给结论：**本仓 84 份清单的依赖交集是空集**（`node studio/scripts/new-package/frequency.mjs`）。
不是「接近空集」，是真的一个包名都没有。

| 量 | 数值（2026-12-01 现算） |
| --- | --- |
| 包清单 | 84 份（`ui` + `backend-ts` + `studio/packages/**`） |
| 依赖声明 | 951 条 |
| 不同包名 | 169 个 |
| 不同 `name@spec` 写法 | 192 种 |
| `workspace:*` 声明 | 492 条 |
| 同一包名有 ≥2 种写法的 | 19 个 |
| 全部清单的依赖交集 | **0** |
| 半边形态 | `ui+backend` 19 / `ui` 38 / `backend` 19 / `shared` 8 |
| 候选 catalog | 45 条精确值 + 20 条 `catalogs.peer`（6 个包名有冲突，未收） |

所以任何「从现有包抽一份公共清单」的做法都会立刻退化成空文件。模板只能是**新写的**，
并且只包含模板自身要用的东西。

## 机制对比：四种「版本只写一次」的做法

| 机制 | 真源放在哪 | 子模块怎么引用 | 能否钉死版本 | 本仓是否可用 |
| --- | --- | --- | --- | --- |
| Gradle version catalog（`libs.versions.toml`） | 一个 TOML | `implementation(libs.vue)` | 能，`strictly` | 不适用（无 Gradle） |
| Maven BOM / `dependencyManagement` | 一个 POM | 不写 `<version>` | 能 | 不适用 |
| pnpm `catalog:`（`pnpm-workspace.yaml`） | 工作区 YAML | `"vue": "catalog:"` | 能 | 不适用（本仓只认 bun） |
| **bun `catalog`（根 `package.json`）** | **根清单的两个字段** | `"vue": "catalog:"` | **能，但有坑（见下）** | **本仓采用** |

本仓采用第三行那套写法，落到根 `package.json` 的两个字段：

```jsonc
{
  "catalog": { "vue": "3.5.12" },                    // 精确值，dependencies / devDependencies 用
  "catalogs": { "peer": { "vue": "^3.5.0" } }        // 范围，peerDependencies 用 `catalog:peer`
}
```

这条路径上有个反直觉的收尾：**`catalogs.peer` 只放「在 `peerDependencies` 里真的出现过的范围」**。
`catalog:` 需要一条精确值，`catalog:peer` 需要一条范围，两者缺一都会在安装期报
`is not in the catalog`；反过来，早先生成的候选里混进了两条**永远引用不到**的条目 ——
`zod` 只有 `dependencies` 写过 `^4.6.7`、`@types/pg` 只有 `devDependencies` 写过 `^8.16.0`，
它们各自在 `catalogs.peer` 里留了一条没人用的范围（实测 `--check` 报 unused，
`--emit` 在迁移前后给出两份不同的 catalog）。

## 九条实测行为（bun 1.4.2，逐条有命令/证据）

这些不是读文档得到的，每一条都是踩过之后钉住的；`scripts/new-package/tests/catalog.test.mjs`
把其中可离线复现的部分做成了 19 条用例（`tests/index.test.mjs` 另有 10 条守模板）。

1. **`catalog:` 三个字段都能用**（`dependencies` / `devDependencies` / `peerDependencies`），
   具名目录写 `catalog:peer`。
2. **catalog 只在工作区根的 `package.json` 生效**。子工作区自带 catalog 直接报
   `error: vue@catalog: is not in the catalog`。所以 `workspaceRootOf()` 取的是
   「含 `bun.lock` + `package.json` 的**最外层**目录」，并且 `.git` 只有在是**目录**时
   才算边界（`studio/.git` 是 31 字节 gitfile，在那里停下会得到 `studio/package.json`）。
3. **catalog 里的范围会解析到最高版**。catalog 写 `^3.5.0`，锁里出现 `vue@3.5.46`
   —— 钉版被悄悄放宽。所以 peer 的范围必须进具名目录 `catalogs.peer`。
4. **`overrides` 优先于 catalog**（两者冲突时以 overrides 为准）。
5. **`npm:` 别名必须原样进 catalog**。`"@typescript/native": "npm:typescript@7.0.2"` 写成
   `"7.0.2"` 会报 `No version matching "7.0.2" found`，并且 `.bin/tsc` 从 `node_modules`
   里消失（锁里 `packages` 段的 ident 是 `typescript@7.0.2`，与清单里的包名是两件事）。
6. **`@zjarlin/*` 的 peer 必须写 `workspace:*` 字面量**。`studio/scripts/feature-package-check/boundaries.mjs:384`
   硬断言 `version === 'workspace:*'`；写 `catalog:` 判红（副本里实测 78 条全红）。
   → 模板的铁律：**内包 `workspace:*`，外部包 `catalog:`**。
7. **两份 program 都要有**：后端 `types: ["bun"]`；前端 `types: ["bun", "vite/client"]` 且
   `lib` 含 DOM（否则 `import.meta.glob` 报 TS2339）。`emitDecoratorMetadata` **故意不开**：
   Bun 按进程级 tsconfig 决定是否生成它，包级设置无效。
8. **零破坏迁移已验证，而且是「同一份源码、只差 catalog」的对照实验**：
   `/tmp/wtfinal` 是全仓副本，先 `bun install --lockfile-only` 得到基线
   `/tmp/lock-final-baseline.txt`（1149 条解析项 / 0 处 `catalog:`），再 `--emit` 写入
   45 条 + 20 条 peer、`--rewrite --apply` 改写 **283 行 / 78 份清单**，重新
   `bun install --lockfile-only`：`bun.lock` 的 `packages` 段**逐字节相同**，
   只多了 283 处 `catalog:` 引用；该副本 `--check` 绿、`feature-package-check` 与
   `naming-check` 全绿。归档前的副本 `/tmp/wtcat3.urV4jT`（282 行 / 77 份清单）对
   `/tmp/lock-ref.txt` 同样 0 差异。
   > 注意：`studio/packages/common/infra/aspectt` 是本机未提交的新包，任何一次
   > `bun install --lockfile-only` 都会把它写进 `bun.lock`（与 catalog 无关：没加 catalog
   > 的副本 `/tmp/wtcat5` 跑一次同样多这一条）。所以对照实验的基线要在**加 catalog 之前**
   > 取，而不是拿仓库里已提交的锁文件当基线。
9. **`--emit` 必须幂等**：把候选写进根清单、把 77 份清单的 282 行改写成
   `catalog:` / `catalog:peer` / `workspace:*` 之后再跑一次，输出必须逐字不变
   （否则「迁移有没有收敛」就只能靠人眼看）。这一条最初不成立：`catalog:` 被当成
   「不覆盖任何版本的范围写法」，每个已迁移包名都变成 conflict（副本里 52 个）；
   补上解引用 + 「只按 peer 字段产 `catalogs.peer`」两条之后才稳定。
10. **三处不能盲目统一**：`@types/node`（24.19.4 / 24.1.0 / 22.12.0）、`vite`（8.2.2 / 8.3.6）、
   `vue`（3.5.12 / 3.5.44）；另 `@types/bun`、`@types/sql.js`、`sql.js` 是「36 处 `^1.4.2` +
   1 处精确 `1.4.2`」——范围写法覆盖得住，但 `bunfig.toml` 是 `exact = true`，`^1.4.2` 解成
   1.4.5，写进 catalog 会让 `backend-ts` 升版（实测锁里 `app-backend/@types/bun` 当场变版）。
   所以 `--emit` 的判据是「**精确值必须等于锁解析版本**」，这类一律进 `conflicts` 等人工决定，
   不自动收进 catalog。

## 「最小功能模板」的口径

**最小 = 模板渲染出来的文件真的 import 了什么**，不是「本仓最常见的几个」。

频率只用来决定**形状**（哪条进 peer、哪条进 devDependencies），不直接充当清单内容。
两个口径在本仓给出不同答案，这是刻意的：

| 包 | UI 半边声明率 | 模板里有没有 | 为什么 |
| --- | --- | --- | --- |
| `vue` | 51/57 = 89% | 有（peer + dev） | 页面 `import { ref } from 'vue'` |
| `element-plus` | 38/57 = 67% | 有（peer + dev） | 页面用 `v-loading`（宿主注册，不在包内 import） |
| `@zjarlin/cordis-ext` | 36/57 = 63% | 有（peer / dependencies） | `@Single` / `@inject` |
| `@zjarlin/ui-kit` | 33/57 = 58% | 有（peer） | 页面用 `<ContentWrap>` |
| `@zjarlin/ui-foundation` | 31/57 = 54% | **没有** | 模板一行都没 import；要用 `PageResult` 时再加 |
| `@deepseek-ai/cordis` | 24/57 = 42% | **没有** | 只有 `CompiletimePlugin` 类包需要它 |
| `typescript` | 23/57 = 40% | 有（dev） | `scripts.typecheck` 的执行者 |

按频率累加的覆盖率（`frequency.mjs` 现算；读法：同时声明前 k 个包的包数）：

单独声明率与「同时声明前 k 个」的差，正是「交集为空」的另一种说法：

```
UI 半边（分母 57）        单独声明  与前面全部同时声明
vue                       51      89%   52   89%
element-plus              38      67%   38   67%
@zjarlin/cordis-ext       36      63%   28   49%
@zjarlin/ui-kit           33      58%   24   42%
@zjarlin/ui-foundation    31      54%   20   35%
typescript                23      40%   14   25%

后端半边（分母 38）
@types/bun                34      89%   34   89%
typescript                34      89%   ·    ·
@deepseek-ai/cordis       26      68%   24   63%
@zjarlin/cordis-ext       24      63%   19   50%
@zjarlin/platform-http    23      61%   ·    ·
@zjarlin/tgm-ext           22      58%   ·    ·
```

`·` 是「同时声明前 k 个的包数没变」——那一行被前面几个完全包含，不提供新信息，
脚本会跳过它（打印出来的行号因此不连续，不是截断）。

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

# 2) 生成候选 catalog（不写盘）：stderr 是 conflicts，stdout 是可直接落盘的 JSON
node studio/scripts/new-package/catalog.mjs --emit > /tmp/catalog.json

# 3) 把清单字面量改写成 catalog: / catalog:peer（默认只打印计划）
node studio/scripts/new-package/catalog.mjs --rewrite
node studio/scripts/new-package/catalog.mjs --rewrite --apply
bun install --lockfile-only        # 之后 bun.lock 的 packages 段必须没变

# 4) 迁移后核对清单与 catalog 是否还对得上
node studio/scripts/new-package/catalog.mjs --check
# 迁移完成后再跑 --emit，输出必须与根清单逐字相同（幂等，见上面第 9 条）

# 5) 生成一个包
node studio/scripts/new-package/index.mjs --kind ui-backend --name @zjarlin/demo-ui \
  --dir studio/packages/biz/demo --slice demo --title 演示 --route /demo/demo \
  --description "演示包：最小功能模板。" [--dry-run]
```

`index.mjs` 拒绝对已存在的文件写入（列出全部冲突、不写半个包），占位符渲染后有残留直接失败，
并在工作区根缺 catalog 条目时提前报出来（否则那行报错出现在 `bun install` 时、离这里很远）。

## 验收命令

```bash
# 脚手架与 catalog 的回归用例（29 条）；在 studio 根跑
bun run test:new-package

# 端到端：生成包 → 包内 typecheck / test → 两条门禁
cd /tmp/wtgate.GBxnZa && node studio/scripts/new-package/index.mjs --kind ui-backend \
  --name @zjarlin/gate2-demo-ui --dir studio/packages/biz/gate2-demo --slice gate2 \
  --title 门禁验证二 --route /gate2/demo --description "门禁验证二。"
node studio/scripts/feature-package-check/cli.mjs     # 28 个页面包 0 问题
node studio/scripts/naming-check/cli.mjs              # 86 个包名全一致

# 迁移零破坏：`packages` 段逐字节相同（副本 wtfinal：加 catalog 前取的基线 vs 改写后 relock）
node -e "const fs=require('fs');const grab=f=>{const t=fs.readFileSync(f,'utf8');return t.slice(t.indexOf('\"packages\": {'))};console.log(grab('/tmp/lock-final-baseline.txt')===grab('/tmp/wtfinal/bun.lock'))"
```

## 不做

- 不自动写根 `package.json`：`--emit` 只打印候选，`--rewrite` 也只改**子包清单**的字面量
  （默认 `--dry-run`，要加 `--apply` 才落盘）。catalog 本身要不要收某个包名、收成什么版本，
  是人工比对锁文件后的决定（本仓此刻 19 个包名有多种写法）。
- 不替人决定那 6 个冲突包（`@types/node` / `vite` / `vue` / `@types/bun` / `@types/sql.js` / `sql.js`）。
- 不做 npm / pnpm 的等价物，也不生成 `package-lock.json`、`pnpm-workspace.yaml`。
- 不产出构建物，不做发布；生成的包仍是不产物化的源码包（Vite 直吃源码）。
- 不在模板里塞「因为大家都这么写」的依赖（例：`@zjarlin/ui-foundation` 54% 的 UI 半边在用，
  但模板一行都没 import 它）。

## 证据路径

| 内容 | 路径 |
| --- | --- |
| 迁移前锁文件基线 | `/tmp/lock-ref.txt` |
| 迁移后（含 catalog）工作区副本 | `/tmp/wtcat3.urV4jT` |
| 生成包的端到端副本（含运行期探针） | `/tmp/wtgate.GBxnZa` |
| 当前候选 catalog（45 条 + peer 20 条） | `/tmp/catalog-final.json`（重跑 `--emit` 覆盖） |
| 频率原始数据 | `node studio/scripts/new-package/frequency.mjs --json` |
