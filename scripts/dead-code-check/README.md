# 死代码门禁（dead-code-check）

一条判据：**仓库里不允许存在「零生产引用」的源码文件。**

## 为什么需要它

删除本身不难，难的是**证明可以删**。没有门禁时，「这个文件好像没人用」只能靠 grep，
而 grep 恰好对这几类真引用视而不见：

| 真引用 | grep 为什么漏 |
| --- | --- |
| `defineAsyncComponent(() => import('./X.vue'))` | 不是 `import … from` 语句 |
| `import.meta.glob('./views/**/*.vue')` | 目标路径是模式串，不是文件 |
| `package.json` 的 `exports` | 消费者是生成器与 Vite 插件，源码树里没有 import |
| `new URL('./x.worker.mjs', import.meta.url)` | Worker 装载 |
| 符号编译器读 `'…/Symbol.vue'` 这类路径字面量 | 是字符串，不是模块说明符 |

反过来，grep 又能轻易「证明」一个文件活着 —— 只要注释里提过它的名字。于是死代码的清点
长期停留在人工判断，而人工判断的实际结果是：**删不掉的越攒越多**，且每次删都要重新论证一遍。

## 判据

从**入口**做一次正向可达，圈外的报出来。不用「入度为 0」：死代码常常成串
（`a.ts` 只被已死的 `b.ts` 引用），只看入度会让 `a.ts` 看起来活着，于是每删一层都要再跑一遍。

**节点**：`studio/packages`、`studio/lib`、`ui/src`、`backend-ts/src` 下的 `.ts` / `.tsx` / `.mjs`
/ `.mts` / `.vue`。跳过生成物（`.generated.`）、声明文件（`.d.ts` / `.d.mts`）与非代码资源。
`examples/` / `standalone/` / `demo/` / `proof/` / `skills/` / `opener/` / `scripts/` /
`docs/` / `tools/` 目录不进图（验收脚本与一次性工具的调用方式是命令行按路径，不是 import，
生命周期由所属功能的 README / AGENTS 管；判据写在 `index.mjs` 的 `NON_NODE_DIR_RE` 注释里）。

**边**：静态 `import` / `export … from`、动态 `import()` / `require()`、`new URL(…, import.meta.url)`、
`import.meta.glob()`（花括号展开）、按路径字符串引用、`<script setup>` 里的 import。
静态部分走 TypeScript AST，**不用正则**：仓库里大量反例注释写着 `import … from '@ui-kit/x'`。

**入口**（四类，每一类都要能说清「谁按什么路径启动它」）：

1. `package.json` 的 `exports` 目标 —— 外部消费者的 API 面；
2. 装载契约子路径 `./di` / `./controllers` / `./entities` / `./operations` / `./cordis-plugin` /
   `./layout-plugin` / `./pages` —— 由生成器与 Vite 插件读取，键本身就是契约；
3. `ENTRY_PATTERNS` 登记的**结构**（`main.ts`、`processes/*.ts`、`pages.ts`、构建配置）；
4. 页面包的 `frontend/views` —— `permission-meta` 插件在构建期内联 glob 装载。

## 为什么「测试引用不算引用」

只有测试引用的文件是**为测试而存在**的：测试同时是它唯一的消费者与唯一的保镖。
改坏它没有任何生产症状，测试却会红 —— 这类文件必须删，而不是靠测试续命。
报告里仍然会列出引用点，因为「删文件 + 删测试」是同一次改动。

## 为什么解析失败也红

解析不到的**仓内**说明符（相对路径、别名前缀、本仓 scope 的包名）会让一个活文件看起来没人引用
—— 那是误报，不是死代码。所以这类说明符单列 `unresolved`，门禁一样红：

> 先修解析，再谈死代码。

例外只有**生成物**：指向 `*/generated/**/*.generated.ts` / `*.bundle.ts` 的相对说明符在干净检出里
解析不到是正常状态（生成器还没跑）。生成物本来就不进节点集，因此不报 `unresolved`；
文件名拼错（例如 `*.bundel.ts`）仍会如实报出，构建时的 `bun run bundle:*` 与 `tsc` 也会拦住。

本仓 scope 从**包索引现取**（`@zjarlin` / `@studio`），不写死：`import '@zjarlin/typo'` 当成第三方
依赖静默跳过时，症状是「目标文件被判死」+「拼错的名字没人管」两件事同时静默发生。

## 只在宿主检出里跑

消费者几乎全在宿主：`ui/src/**`、`ui/vite.config.ts`、`backend-ts/src/**`、页面包的 `views/`、
宿主 `package.json` 的 dependencies。studio **单独检出**（GitHub Actions 的 `zjarlin/studio` 仓库）
里这四类证据一个都不在，结果是 80 个活文件全被判死。

所以缺 `ui/` 或 `backend-ts/` 时**直接拒跑（退出码 2）并给出可用入口**，不产出假死代码。
`1`（查出问题）与 `2`（这里没法判定）必须分开：把后者报成前者，下一个人就会照着报告删真代码。

## 用法

```bash
# 应用仓库根
node studio/scripts/dead-code-check/cli.mjs
# studio 根（宿主检出时等价；单独检出时退出 2）
node scripts/dead-code-check/cli.mjs
```

退出码：`0` 全可达 / `1` 有死代码或解析不到 / `2` 环境不成立。

## 回归测试

`tests/index.test.mjs` 的 23 条，两侧都测：

- **抓得住**：静态链外、只有测试引用（且引用点不重复、不被别的文件清掉）、`unresolved`、`.js`→`.ts`；
- **不误报**：动态 import / `require` / `new URL` / `import.meta.glob`（含花括号）/ `exports` 字面与
  通配目标 / 包名与别名 / 目录 `index.*` / `?raw` / 路径字面量 / `<script setup>` / 结构入口 /
  非节点文件引用 / 示例与脚本目录 / 生成物与声明文件。

跑法：

```bash
cd studio && node --test scripts/dead-code-check/tests/index.test.mjs
```

## 删除时的实际口径

报告给了文件与引用点，处理顺序是：

1. 文件真的没人用 → **删文件**；同时删掉只测它的测试（报告里的 `←` 行）；
2. 由约定路径装载 → 把**结构**登记进 `ENTRY_PATTERNS` 并写明谁按什么路径启动它，
   **不许登记具体文件**（下一个死文件会照着抄）；
3. 解析不到 → 修说明符，不要给门禁加例外。
