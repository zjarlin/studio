# 驾驶舱槽位 Agent 使用指南

## 职责边界

`@zjarlin/large-screen-cockpit` 只负责「选哪一份画面当首屏」这一层：
偏好读写、呈现器 SPI、首屏面板与设置页签。

它**不**实现任何画面渲染，也**不**认识业务数据：组态的发布页、编排大屏、视频墙、
三维场景都在各自的功能包里注册成呈现器。反过来说，它不含任何宿主品牌、租户、
菜单或权限判断 —— 通用层不该知道「首页」这个词长什么样。

## 真实入口

| 入口 | 内容 |
| --- | --- |
| `@zjarlin/large-screen-cockpit` | `CockpitPanel`、`CockpitSettings`、`CockpitCanvasContribution`、选择端口与纯函数 |
| `@zjarlin/large-screen-cockpit/shared` | 契约与纯规则（`normalizeCockpitConfig` / `resolveCockpitView`） |
| `@zjarlin/large-screen-cockpit/di` | `CockpitCompiletimePlugin`：把选择端口绑到配置中心偏好 |
| `@zjarlin/large-screen-cockpit/cordis-plugin` | 市场条目 `large-screen/cockpit-settings`（设置页签，可装卸） |

## 三条不能破的约束

1. **呈现器只收 `code`**。面板不传尺寸、容器、主题或任何上下文；传了就变成
   「呈现器依赖面板的 DOM」，两个包再也拆不开。
2. **选择与渲染是两个契约**。偏好（`CockpitSelectionPort`）不知道画面是什么，
   呈现器（`CockpitCanvasContribution`）不知道偏好存在。混起来之后，
   换渲染器必须改偏好存储。
3. **`kind` 与 `code` 必须一起成立**。只有 `code` 时落到哪个呈现器取决于
   `useAll()` 顺序 —— 那比「没有驾驶舱」更难排查，所以归一化整段丢弃。

## 换大屏靠市场装卸，不靠改代码

呈现器是**可装卸的插件条目**，两条现成的条目分别在 `@zjarlin/scada-runtime` 的
`./cordis-plugin` 里（「组态发布画面」`scada/published-page` 与「画面工作台画面」
`scada/live-screen`）。改渲染器时守这三条：

1. **市场条目一条一个呈现器**。合成一条会让两个实现共用一个开关 —— 想换成工作台画面
   就必须先失去发布页画面，那不叫换。
2. **装卸用 `ctx.di.contribute()`**，注册在插件 Fiber 内。`@Single` 在模块求值期登记、
   随进程存活，卸载不摘除，`useAll()` 也不会重算。
3. **画面工作台那一条不给 `defaultSelection`**。它画的是某人正在编辑的临时图纸，
   参与默认回落等于让个人的草稿变成全员首页；它只在显式选中后生效。
4. **包的 `./cordis-plugin` 出口不能省**。宿主真实注册模块（`ui/src/host/registrations.ts`） 只扫宿主
   **直接依赖**的这个出口，漏了市场里就没有这条记录，而代码里看起来一切正确。

## 最小验证

```bash
cd studio/packages/common/components/large-screen-cockpit
node --test tests/cockpit-rules.test.mjs
```

覆盖：偏好写坏、呈现器被卸载、从没选过、显式选中无默认值的呈现器。
界面层（首屏渲染、设置页签装卸）随宿主执行真实浏览器验收。
