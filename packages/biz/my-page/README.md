# 我的页面业务模块（@zjarlin/my-page-ui）

本包提供独立移动个人中心页面，现有 SCADA 移动个人中心仍归 `scada-runtime`，本包不迁移或复用其页面。

## 分层

| 目录 | 职责 |
| --- | --- |
| `shared/` | 后续放置跨前后端共享的接口、模型、传输契约与 DI token |
| `backend/` | 后续放置本功能的服务实现与后端适配 |
| `frontend/` | 放置本功能的页面与前端实现；路由页面按 `frontend/views/<域>/<切片>/` 组织，静态移动展示稿放在 `frontend/mobile/` |

`frontend/views/mobile/me/index.vue` 通过页面锚点注册隐藏移动路由 `/m/me`，实际路由由宿主页面目录和授权菜单装配，不在宿主手写路由表。当前菜单权限码为 `my-page:profile:view`；用户需获得对应菜单权限才能访问。移动页底栏默认关闭；本页未声明 `mobileFooter: true`，因此不显示默认 Tabbar。`frontend/mobile/MyPage.vue` 仍是无接口、无交互的静态展示稿。
