# RouteFallback

兜底路由页面：把「页面不存在」「菜单还在装配」「菜单装配失败」三种情况分开显示。

```ts
// 宿主 `ui/src/router.ts` 的最后一条（menu 路由是运行期 addRoute 的，首帧必然先落到这里）
{ path: '/:pathMatch(.*)*', name: 'not-found', component: () => import('@zjarlin/ui-kit/components/high-level/route-fallback/RouteFallback.vue') }
```

写包名而不是宿主别名 `@ui-kit/components/high-level/route-fallback/RouteFallback.vue`（两者等价）：
宿主那几条懒加载入口统一是 `@zjarlin/<包名>`，一眼能看出这里跨了包边界。

组件不接收 props，也不发事件：它的三种形态由 `@ui-kit/features/navigation/access` 的共享状态推导
（`menuAccessPending` / `menuAssemblyError` / `isRetiredPath`），重试按钮派发
`@ui-kit/features/navigation/events` 的 `admin:menus-changed`，由布局重新装配菜单，不在这里第二次取数。

| 形态 | 判定 | 显示 |
| --- | --- | --- |
| 装配中 | `menuAccessPending` 为真（首次装配未完成、或在重试窗口内） | 骨架屏 + 「正在加载页面…」 |
| 装配失败 | 装配结束但仍然失败，`menuAssemblyError` 非空 | 错误结果页 + 「重新加载菜单」 |
| 真 404 | 装配完成且当前地址不可访问 | 404 编号 + 返回首页 |

为什么不合并成一张 404：菜单路由来自数据库，后端重启窗口里的 502 会让菜单为空、路由没注册。
那时把服务端事故渲染成「页面不存在」，用户会去改地址而不是等部署，排查方向直接跑偏。
退役地址（旧收藏、旧页签）另外处理：`isRetiredPath` 为真时提示一次并 `replace('/')`，
只重定向一次，避免「首页本身不可访问 → 回首页 → 又落到兜底」的死循环。

依赖：`vue-router` 的路由实例（`useRoute` / `useRouter`），以及宿主端口 `HOST_I18N`、`HOST_MESSAGE`；
未注入时分别回落到键名与 Element Plus 的实现，独立挂载不会崩。

## 形态

![RouteFallback：真 404](./docs/route-fallback-404.png)

真 404：菜单已装配完成、当前地址不在授权路径内 —— 404 编号 + 「返回首页」。

![RouteFallback：装配失败](./docs/route-fallback-error.png)

装配失败：菜单接口没取到（502 / 断网），显示错误原因与「重新加载菜单」，不显示 404。

截图由 `cd ui && node scripts/component-shots/shoot.mjs ui-route-fallback-404 ui-route-fallback-error` 生成。
装配中的骨架态与壳的 `HomeEntry` 一致，不单独出图：两者的骨架与文案共用 `styles/shell.css` 的
`.page-pending`，画一遍只是重复同一块像素。
