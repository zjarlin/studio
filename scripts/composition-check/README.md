# 页面组合度量（composition-check）

回答一个问题：**页面里还剩多少「换一个业务也照样成立」的知识？**
这些知识本该住在高阶件、设计令牌或既有元数据表单里，而不是每个页面各写一遍。

本目录包含度量与门禁两层：`analyze.mjs`（可测的纯函数）+ `metrics.mjs`（只读打印）+
`cli.mjs` / `rules.mjs` / `baseline.json`（C1–C9 门禁与例外台账）。夹具挂在
`bun run test:composition`，口径写在
[`docs/features/page-composition`](../../../docs/features/page-composition/README.md)。

## 为什么不能只用 `rg`

初稿的度量就是几条 `rg`，核对后发现三处会系统性偏离事实：

| 偏差 | 后果 | 本目录的处理 |
| --- | --- | --- |
| 只扫 `frontend/views/**` | 最大的页面样式看不见：`ProjectWorkspace.css` 459 行、`PluginMarketPanel` 323 行都住在 views 之外，只被一行 `<X v-meta=… />` 挂载 | 页面范围 = `views/**` ∪ 被它们**直接挂载**的 `.vue`（解析真实 import + 模板渲染，不是按名字猜） |
| 只数 `<style` 标签 | `<style scoped src="./rule-form.css"></style>` 与 `<style scoped src="./x.css" />` 两种写法，一种被记成「纯皮肤，不算违约」，另一种被记成 0 | 两种写法都跟随 `src` 解析，按声明行计入 |
| 只 grep `variant="x"` | `SymbolLibraryList` 的 `inline` 支只被 `ProjectSymbolLibrary` 的**死分支**调用，单看一处 grep 会漏掉这层传导 | 调用点 → 所在模板 `v-if`/`v-else` 区域 → 值域可达性，求不动点 |

## 度量（只读，永远退出 0）

```bash
# 应用仓库根
node studio/scripts/composition-check/metrics.mjs
node studio/scripts/composition-check/metrics.mjs --json
# studio 单独检出
cd studio && node scripts/composition-check/metrics.mjs
```

输出的关键列：

- `page_scope_distinct`：页面 CSS 按**文件**去重后的行数（2026-12-02 基线 3624）。批次收尾比对用这一列 —— 按页面累加会把
  `rule-form.css` 数 5 遍，改一个文件看起来像改了五处。
- `scope.page_bodies`：views 之外被直接挂载的页面体，以及每个被挂载几次。挂载一次的是纯路由壳（删掉即可），
  多处挂载的（`PluginMarketPanel`、`PublishedPage`）只能改内部，不能删壳。
- `literal_variants[].dead_branches`：字面量联合里不可达的取值。零调用点的组件不判死
  （「本仓没用到」≠「分支写死了」），动态绑定无法解析时也不判死（宁可漏报，不误伤透传）。

## 门禁（C1–C9）

```bash
node studio/scripts/composition-check/cli.mjs            # 只读；违规或过期例外退出 1
node studio/scripts/composition-check/cli.mjs --json     # 机器可读
node studio/scripts/composition-check/cli.mjs --update-baseline  # 批次登记，写 baseline.json
```

规则与当前判据：

| # | rule | 判据 |
| --- | --- | --- |
| C1 | `style-layout-declaration` | 页面单元或 `ui-kit` 组件的样式仍有可原子化的 layout / skin 声明 |
| C1b | `style-block-unexplained` | 块里仍有可原子化声明，但没有 `composition-allow:` 注释说明为什么原子类表达不了 |
| C2 | `page-deep-element` | 页面出现 `:deep(.el-` 内部选择器 |
| C3 | `page-static-style` | 页面出现字面量 `style="…"`（`:style` 数据驱动的不算） |
| C4 | `page-grid-template` | 页面出现 `grid-template-columns` |
| C5 | `page-inline-form-fields` | 单文件 ≥6 个字面量 `el-form-item`，且没有走 `FormSchema`；复合控件 / 非实体表单在 `scripts/feature-package-check/manual-form-whitelist.mjs` 登记 |
| C6 | `shared-mode-branch` | `packages/common/**` 根层级用 `variant` / `mode` 比较式切整段模板 |
| C7 | `dead-literal-branch` | 字面量联合的某个取值在全部调用点都不可达（按调用点求不动点） |
| C8 | `theme-token-shortcut` | 已有语义类仍写 `bg-[var(--el-…)]` 这类长串 |
| C9 | `alpha-silently-dropped` | ① 斜杠 alpha 生成成功但没有 `color-mix`；② 类名在 `uno.config.ts` 下生成不出 |

C9 真的调用 UnoCSS `createGenerator`（配置用 `jiti` 加载 `ui/uno.config.ts`），
不是按类名白名单猜。宿主检出里配置一定存在；studio 单独检出没有 `ui/` 时只跳过 C9 的
生成器部分，其余规则照跑。

例外按 `rule + file + symbol` 唯一，必须带 `reason` 与 `plan`。代码合规后条目仍留着会报
stale 并退出 1；批次迁移时用 `--update-baseline` 重新登记。

根目录探测会先向上找真正的应用根（`studio/packages` + `studio/package.json`），
找不到才回落到 studio 单独检出；这样宿主里的 `findings.file` 始终是 `studio/packages/...`，
不会把 `studio/` 误当成仓库根。

## 判据内核

`analyze.mjs` 导出两个纯函数，测试与度量共用同一份实现：

| 导出 | 作用 |
| --- | --- |
| `variantRegions(template)` | 找出模板里所有 `variant === 'x'` 条件区域（`v-if` / `v-else-if` / `v-else` 的兄弟链） |
| `classifyStyle(text)` | 把一个 `{file, text}` 的 `<style>` 拆成 layout / skin / permitted / other 四桶，回答「有多少条是原子类能表达的」 |
| `analyze({ root, sources, extraDirs })` | 对一组 `{file, text}` 产出全部指标 |

`analyze()` 不接受「目录」，只接受源文件列表 —— 这样夹具可以构造任意形状，不必落地成真仓库。

### 死分支的判定链

1. **调用点**：模板里出现 `<Name ... />`，收集 `variant="x"` / `:variant="'x' | 'y'"`；省略属性时取声明默认值；
   `:variant="variant"` 视为**透传**（值域交给宿主，再与所在分支求交）。
2. **区域**：调用点若落在 `<section v-if="variant === 'page'">` 里，则它只在宿主取 `page` 时可达；
   `v-else` 区域可达 ⇔ 宿主值域里存在不在此前兄弟链上的值。
3. **不动点**：可达调用点收窄目标组件的值域，再回代。重复到不再变化，剩余值即死分支。

这条链是「项目符号库三件套」能被一句话说清的原因：`ProjectSymbolLibrary` 只有 `page` 调用点 →
它的 `v-else`（`inline`）不可达 → 那个分支里对 `SymbolLibraryList` 的调用点不可达 →
`SymbolLibraryList` 的 `inline` 不可达 → 它内部对 `SymbolLibraryCard` 的透传同理。

## 组件库的原子类口径（`classifyStyle`）

`ui-kit` 是独立 npm 包，它的 `<style>` 与页面同一口径：**布局与皮肤都该走原子类**。
但「有多少行可以迁」不能按物理行数数 —— `transition:\n  border-color 160ms,\n  box-shadow 160ms;`
是一条声明、一个类，按行数是三条。所以口径是**声明条数**，分成四个桶：

| 桶 | 含义 | 能不能留在 `<style>` |
| --- | --- | --- |
| `layout` | display / flex / grid / gap / margin / padding / 尺寸 / 定位 / 溢出 / 顺序 | 否 —— 原子类全部能表达 |
| `skin` | border / color / background / font / line-height / shadow / cursor / transition / opacity | 否 —— 同上，但**依赖 `uno.config.ts` 的映射** |
| `keyframes` / `deep` / `pseudo` | `@keyframes` 子树、`:deep(.el-*)` 内部覆盖、`::before` 这类装饰 | 是（三类许可） |
| `other` | 渐变、SCSS 插值 `$prefix-cls`、字体平滑 | 是（原子类确实表达不了） |

`migratable = layout + skin`，`permitted = keyframes + deep + pseudo`。

2026-12-13 批 1 完成后的现状（`frontend/components/**`，39 个 `.vue`、12 个含声明）：

```text
物理行 345 / 声明 187
layout 0  skin 0  keyframes 0  deep 151  pseudo 32  other 4
→ 可迁移 0 (0%)，允许留下 187 (100%)
```

批 1 开始前（两个先行样本已迁走）是 688 行 / 366 条声明 / 297 条可迁移 / 22 个含声明组件；
再往前是 776 行 / 422 条声明 / 353 条可迁移 / 24 个含声明组件。三组数字都可由 `metrics.mjs` 复算。

两处容易踩的口径错误，都写进了夹具（`F*`）：

1. **把「非许可」当成「布局」**：91.6% 是「规则里至少有一条布局声明」的比例，不是「布局占 91.6%」。
   本规格初稿写成「86% 是布局」，就是这个误标。
2. **只断言「类名能生成」**：`bg-surface/50` 在 `surface` 直接映射 `var(--el-bg-color)` 时**会生成**，
   只是 alpha 被静默丢弃。所以 `analyze.mjs` 只做计量，判定要另配「输出里有 `color-mix`」的断言。

解析层面还有四个必须做对的点，每个都有夹具：`@media` 要下钻、SCSS 里嵌套在规则内的 `@media`
归到最近选择器、`//` 行注释不是声明（`url(https://…)` 不能被截断）、`@keyframes` 整棵子树算动画。

## 回归测试（45 条）

```bash
node --test 'studio/scripts/composition-check/tests/*.test.mjs'
```

`index.test.mjs` 是度量内核（31 条），`rules.test.mjs` 是 C1–C9 门禁（11 条），
`baseline.test.mjs` 是台账失效与字段校验（3 条）。每条判据都配了坏样本与合规样本，
重点负样本：

- `A3` 注释掉的 `<Panel />` 不算挂载；
- `B1` / `B2` `<style src>` 的两种写法都跟随，共用皮肤只记一次但每次都算「有声明」；
- `C2` `:style="rowStyle(row)"` 不算字面量样式；
- `E2` 省略属性只让**默认值**可达，另一支仍判死；
- `E2b` 零调用点不判死；
- `E3` 动态绑定不判死；
- `E5` 两支都有真实调用点（`ConnectionEditor` 的正样本）都不报；
- `E7` 透传 `:variant="variant"` 收窄到宿主值域，且与所在分支求交；
- `F2` / `F3` `@media` 下钻与 SCSS 嵌套归位（写坏任一处，`media` 里的声明会整段消失）；
- `F5` 多行 `transition` 算一条（按行数会虚报成三条）；
- `F6` `//` 注释与 `url(https://…)` 的区分；
- `F7` 渐变与 SCSS 插值要落进 `other`，不能摊进可迁移工作量；
- `F4b` 嵌套在 `:deep(.el-*)` 子树里的声明仍归 deep，不能因为内层选择器不是 `:deep` 就算成可迁移；
- `F9` 组件库口径：`migratable` 只由 layout + skin 组成。
- `C1b` 加 `composition-allow:` 只消除「未解释」，不消除 C1 本身；
- `C5` 走 `FormSchema`、在白名单里、或只有 5 个字段都不报；
- `C6` 嵌套分支与密度差异不报；
- `C9` 生成器正负样本：缺 `color-mix`、生成不出、正确映射三种都钉住；
- `R5.2` 同文件新增一处不在台账里的违规仍然报红，代码合规后条目变成 stale。

## 不做

- 不在这里判断「该不该用某个组件」：门禁只管可机械判定的形状，架构取舍写在 feature README。
- 不把 CSS 行数做成硬阈值：它随业务体量变化，只用于批次收尾的**单调下降**比对。
- 不在本目录放 `.vue` 或业务夹具：夹具一律在测试里用 `mkdtemp` 现造。
