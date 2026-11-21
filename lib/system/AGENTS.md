# 系统功能 UI 使用指南

## 适用场景与职责边界

- `lib/system/<feature>` 提供后端能力，Vue 页面位于 `packages/system/system-<feature>/src/views`。
- 应用壳拥有登录、布局、全局组件、请求客户端和应用专属页面；系统模块不得复制完整应用壳。
- 页面继续使用后端菜单中的稳定 `component` 路径，例如 `system/user/index`。
- 低代码页面生成当前不是运行前提，不在系统页面包中增加设计器或生成器逻辑。

## 页面包入口

每个带页面的模块通过包的 `pages.ts`（`exports["./pages"]`） 导出 `pages`：

```ts
export const pages = import.meta.glob('./src/views/**/*.{vue,tsx}')
```

当前宿主入口是应用壳 `ui/src/router.ts`，路由表来自 `vite.config.ts` 里 `pageCatalog({ hostViews })` 生成的 `virtual:page-catalog`；它只合并宿主 `package.json.dependencies` 显式依赖包的 `/pages` 导出（iot-platform 用 `ui/src/utils/routerHelper.ts` 到达同一虚拟模块）。页面 `v-meta` 提供默认视图声明，视图管理里的字段覆盖优先。页面路径缺失时进入 404，路径重复时启动失败并报告冲突。

## 依赖与配置

- 系统页面只消费 `@ui-kit/host`（配置/会话/字典/词条/权限/缓存/账号等宿主端口）、`@ui-kit/http`（请求门面，宿主注入传输层）、`@ui-kit/components`（组件）与 `@ui-kit/system-services`（系统服务契约）。**包内不得出现 `@/`**——那是应用壳自身源码的别名；宿主也不再保留 `src/api/**` 转发层，应用壳与包一律直接引用本包。
- 地址、账号、密码和部署路径只由宿主环境变量提供，系统页面不得硬编码。
- 宿主负责 Vue、Element Plus、路由、Pinia、国际化、鉴权和 HTTP 请求生命周期；包内拿不到的能力一律先加端口，不要在包里另写一份实现或直接 import 宿主模块。

## 验证

在应用仓库的 `ui` 执行：

```bash
corepack pnpm build
corepack pnpm dev
```

在仓库根目录同时执行 `./kotlin run -m backend`，通过真实登录菜单打开本次修改的页面。新增页面还应确认菜单 `component` 与 页面包 `src/views` 下的相对路径一致。
