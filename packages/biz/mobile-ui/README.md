# 移动端页面业务模块（@zjarlin/mobile-ui）

本包聚合移动端业务页面（我的 / 编辑资料 / 移动首页）与 Vant 组件库注册。移动首页已从 `scada-runtime` 迁入（经 `@zjarlin/scada-runtime/published` 渲染组态发布页）。

## 分层

| 目录 | 职责 |
| --- | --- |
| `shared/` | 后续放置跨前后端共享的接口、模型、传输契约与 DI token |
| `backend/` | 后续放置本功能的服务实现与后端适配 |
| `frontend/` | 放置本功能的页面与前端实现；路由页面按 `frontend/views/<域>/<切片>/` 组织，静态移动展示稿放在 `frontend/mobile/` |

`frontend/views/mobile/me/index.vue` 通过页面锚点注册隐藏移动路由 `/m/me`，实际路由由宿主页面目录和授权菜单装配，不在宿主手写路由表。当前菜单权限码为 `my-page:profile:view`；用户需获得对应菜单权限才能访问。

三页的**页面形状**都写在各自文件的 `defineOptions` 里（`layout: 'mobile'`，`/m/home` 与 `/m/me` 另有 `mobileFooter: true`），`v-meta` 只留最小页标识（`name` + `parentName`）；`path` / `parent` / `hidden` 等移动到运行时菜单配置。移动页底栏默认关闭，只有声明 `mobileFooter: true` 的页面才渲染默认 Tabbar。`frontend/mobile/MyPage.vue` 仍是无接口、无交互的静态展示稿。
