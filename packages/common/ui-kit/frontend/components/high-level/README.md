# high-level：高阶组合件

这个目录**不是组件**，是分组。里面每个子目录才是一个组件，README、`docs/` 与源码仍跟着组件自己走。

## 放进来的判据

只问一句：**换成另一个业务，组件的模板里除了插槽还剩什么？**

| 还剩什么 | 归属 | 例子 |
| --- | --- | --- |
| 什么都不剩 —— 只决定「是否创建子树」 | `high-level/` | `Auth`：有权限才调用默认插槽函数，子组件连 `setup()` 都不会跑 |
| 只剩结构：边框、标题栏、网格、预览位 | `high-level/` | `ContentWrap`、`ContentCard`、`CardMatrix` |
| 只剩「按注册表解析出谁来渲染」 | `high-level/` | `DetailWorkspacePanel` |
| 整页级兜底，自身不发请求、形态由共享状态推导 | `high-level/` | `RouteFallback` |
| 自己的控件、图元、动作按钮、交互状态 | `components/<component-name>/` | `Dialog`、`Drawer`、`Table`、`Pagination`、`NavigationMenu`、`Editor` |

分界线不是「代码行数」也不是「有没有 props」：`Dialog` 也全是插槽，但它自带标题栏、全屏与关闭动作，
是宿主能直接用的**控件**；`Auth` 没有一行自己的 DOM，把子树创建权交给调用方，是**组合件**。

## 约束

- 只有一层：`components/high-level/<component-name>/`，不再往下嵌套。再分一层说明该拆成独立包，而不是继续塞分组。
- 目录名是包标识，用 kebab-case（`content-wrap/`）；组件名放在 PascalCase 文件里（`ContentWrap.vue`），
  `defineOptions({ name })` 与文件名一致，`kebab(文件名)` 与目录名一致（见 `vue-component-convention.md` §3.1，门禁 `bun run test:naming`）。
- 本目录只允许出现子目录与这份 README。放一个 `.ts` 进来，组件文档门禁会把它当成一个缺 README 的组件点名。
- 移动组件到这里必须同步五处：`package.json` 的 `exports`、全部 import 说明符、包级 README 索引、
  `ui/scripts/component-shots/cases/catalog.mjs` 的 `out` 路径、以及组件 README 里的用法示例。
  相对导入会多一层（`../../host` → `../../../host`）。
