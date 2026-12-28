# 样式规范：UnoCSS 原子类优先，必要 CSS 才写 `<style>`

适用：`studio` 下所有前端包（`.vue` / `.tsx`）的编写与修改，存量与增量一视同仁。结合本仓库现状：UnoCSS 只按扫到的类名生成原子类，能覆盖组件里大部分元素自身样式，但无法完备替代 `<style>`——所以规则是「原子类优先 + 必要的少量 CSS」，不搞一刀切禁止。

## 1. 默认：能用原子类就用原子类

- 元素自身的布局、间距、字号、圆角、溢出、命名断点响应、`hover:` / `focus:` 等状态，一律用原子类写在模板 `class`（React 为 `className`）上：`flex items-center gap-12px`、`grid grid-cols-[260px_minmax(0,1fr)]`、`text-13px`、`rounded-4px`、`max-[900px]:grid-cols-[minmax(0,1fr)]`。
- 颜色与阴影只用 `@zjarlin/ui-overlay/ui-uno` 的语义映射类：`text-muted` / `text-primary` / `bg-surface` / `bg-primary/10` / `border-line` / `shadow-light` / `font-code` 等，**不得硬编码色值**或另造一套 class 体系。
- 重复组合抽组件或 UnoCSS `shortcuts`；新增语义类或规则改共享配置 `packages/common/components/ui-overlay/frontend/ui-uno/index.ts`，不在单个组件或页面另起配置。

## 2. 例外：以下情形允许写 `<style>`（默认 `<style scoped>`）

1. **第三方组件内部节点**：需要 `:deep()`（如 `:deep(.el-checkbox__label)`、`:deep(.el-tabs__nav)`、`:deep(.el-button + .el-button)`）或一条全局规则覆盖所有实例；目标节点挂不到自渲染祖先上，`[&_.el-input__inner]:...` 这类任意变体表达不了或需要在每个使用点重复写。
2. **原子类没有对应写法的 at-rule / 全局定义**：`@keyframes`、`@font-face`、`@property`、`@layer`、命名 `@container`、`::selection`、属性选择器，以及 `@import` / `<style src="@wangeditor/editor/dist/css/style.css">` 这类第三方 CSS 引入。
3. **皮肤 / 主题令牌本身**：`--ui-*`、`--el-*` 变量的定义（UnoCSS 只消费，不定义）。
4. **运行时计算的值**：颜色、尺寸运行时才算出的，写入 CSS 变量后配合 `bg-[var(--x)]` 等原子类使用。
5. **作用域 / 优先级冲突**：UnoCSS 没有 `scoped` 隔离，覆盖组件库样式时 Uno 产物生成顺序不保证在某些规则之后，确实需要落到 CSS 处理的情况。
6. **独立 HTML / 自包含源包**：运行时以字符串形式注入、构建期扫描不到的 `<style>`（如 `symbol-source-package`、`haloflux` 这类自包含文档）。

## 3. 检测到 `<style>` 时怎么做

逐条判断块内规则，不要一刀切：

- **能用原子类表达** → 警告并迁移，迁移后删掉对应规则，规则删空就删整个 `<style>` 块。警告示例：

  > ⚠️ 样式规范：`文件:位置` 这段样式可用 UnoCSS 原子类表达，请迁移到 `class` 并删除对应 `<style>` 规则。

- **属于第 2 节例外** → 保留，不必强求改写，简单说明原因即可。
- **修改存量代码**：改到哪个组件就检查哪个组件，能迁则迁；不得新增"可用原子类表达"的 `<style>` 规则，不得扩大原有可原子类表达的 CSS。
- **新建文件**：出现 `<style>` 同样逐条判断——可表达的立即警告并要求重构；属例外的可保留但要最小化，不要留空 `<style>` 壳子。

## 4. 禁止新增独立样式文件

- 严禁创建任何新的 `.css`、`.scss`、`.sass`、`.less`、`.styl` 等独立样式文件。
- 不得把业务样式追加进已有全局/独立样式文件规避。
- 框架/主题入口不算业务样式：`uno.config.ts` 与共享 `ui-uno`（含 `preflights` / `keyframes` / 令牌映射）只做配置与令牌声明；`@keyframes`、`@font-face` 等需要集中管理时优先放进这些入口或已有皮肤/主题样式文件，确需新建独立样式文件先向用户确认。
