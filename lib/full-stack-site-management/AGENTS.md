# 站点内容管理功能包维护指南

## 适用场景与职责边界

- 本功能包提供可被 Vue 3 管理后台宿主加载的站点内容管理页面。
- 页面覆盖站点配置、首页素材、产品、解决方案、新闻、公司介绍和客户线索。
- 功能包不提供登录、注册、路由器、侧栏、权限存储或独立应用入口。
- 宿主负责登录态、访问令牌、菜单、布局、主题、Element Plus 注册和 HTTP 生命周期。

## 真实依赖入口

- 页面注册入口是 `ui/pages.ts`。
- 页面通过宿主的 `@/config/axios` 发送请求，因此只能由提供该别名的管理后台消费。
- 公共 CRUD 请求位于 `ui/src/api/siteCrud.ts`。
- 页面资源契约位于 `ui/src/resources/siteResources.ts`。
- 通用工作区位于 `ui/src/components/SiteCrudWorkspace.vue`。

## 公共页面与最小使用方式

后端菜单的 `component` 可使用以下路径：

```text
site/home/index
site/product/index
site/solution/index
site/news/company/index
site/news/industry/index
site/about/index
site/leads/index
```

宿主通过 `import.meta.glob` 加载 `ui/pages.ts`，不需要在功能包内创建路由器。

## 配置与运行依赖

- API 路径均为 `/site/*`，实际域名和管理 API 前缀由宿主请求实例决定。
- 图片字段通过 `/infra/file/upload-with-id` 上传，并始终把返回的 ID 按字符串传递，以保留 19 位主键精度。
- 宿主必须提供 Vue 3、Element Plus、`ContentWrap`、`Pagination` 和 `Icon`。
- 宿主请求拦截器负责附加访问令牌并处理统一响应。

## 生命周期与错误处理

- 页面挂载后加载第一页数据，搜索、重置、翻页和资源标签切换会重新请求。
- 创建和更新前使用 Element Plus 表单校验；服务端错误保持原始请求错误链，并由页面提示。
- 删除操作必须经过确认；批量删除调用后端 `/delete-list`，不循环模拟单条删除。
- 不在功能包内读写令牌、本地会话或宿主菜单状态。

## 验证

在宿主 UI 目录执行：

```bash
cd apps/iot-app/ui
corepack pnpm test:page-packages
```

在 Studio 仓库执行新增文件检查：

```bash
git diff --check -- lib/full-stack-site-management
```
