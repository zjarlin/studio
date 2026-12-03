# 移动端页面业务模块（@zjarlin/mobile-ui）

本包聚合移动端业务页面（我的 / 编辑资料 / 移动首页）与 Vant 组件库注册。移动首页已从 `scada-runtime` 迁入（经 `@zjarlin/scada-runtime/published` 渲染组态发布页）。

`./di` 注册移动页面和布局用到的异步组件入口。首次渲染这些组件时才下载 Vant 和它的样式。

## 分层

| 目录 | 职责 |
| --- | --- |
| `shared/` | 后续放置跨前后端共享的接口、模型、传输契约与 DI token |
| `backend/` | 后续放置本功能的服务实现与后端适配 |
| `frontend/` | 放置本功能的页面与前端实现；路由页面按 `frontend/views/<域>/<切片>/` 组织，静态移动展示稿放在 `frontend/mobile/` |

三个页面都放在 `frontend/views/mobile/` 下，所以 URL **由文件夹位置决定**：目录 `/mobile`、页面 `/mobile/{home,edit,me}`。实际路由由宿主页面目录 + 授权菜单装配，不在宿主手写路由表；改目录 URL 是运行期菜单配置的事（源码里不写 `path` / `parent`）。

三页的**页面形状**都写在各自文件的 `defineOptions` 里（`layout: 'mobile'`，`home` 与 `me` 另有 `mobileFooter: true`），`v-meta` 只留两项：`name` + `parentName`（URL 从文件位置来，不需要 `path` / `parent`）。移动页底栏默认关闭，只有声明 `mobileFooter: true` 的页面才渲染默认 Tabbar，两项入口按路由名 `MobileHome` / `MyPageMobile` 现取地址。`frontend/mobile/MyPage.vue` 仍是无接口、无交互的静态展示稿。
