# 最小 v-meta 页面示例包

演示「studio 页面包 → 宿主菜单 → 后台接口」的最小闭环，只有两个文件需要看：

| 文件 | 职责 |
| --- | --- |
| `src/views/demo/screen/index.vue` | 页面锚点：声明 `v-meta:id` 与 `v-meta="{ page: true, ... }"` |
| `src/views/demo/screen/DemoScreen.vue` | 展示组件：进入页面后调用一次后台接口并渲染结果 |
| `src/views/demo/screen/api/demoScreen.ts` | 接口封装：`import request from '@ui-kit/http'`，由宿主注入传输层；与该页面同一切片，不放 `src/api/` |

## 菜单为什么能出现在左侧

`pages.ts` 导出 `import.meta.glob('./src/views/**/*.{vue,tsx}')`，宿主 `pageCatalog()` 只在
`package.json.dependencies` 里显式安装了本包时才会发现它，然后：

1. 扫描 `index.vue` 的 `v-meta`，得到菜单默认值（名称/路径/父目录/分组/`component`）；
2. 用 `component`（这里是 `demo/screen/index`）在页面注册表里定位组件；
3. 平台管理员登录时宿主把清单同步给后端 `/system/menu/metadata/sync`，之后从后端生效菜单装配路由与侧栏。

所以三步缺一不可：**被宿主依赖 → 页面写了 `page: true` 的 `v-meta` → 管理员会话同步过一次后端菜单**。

## 接口约定

- 页面包不直接 import 宿主 `@/api`，统一走 `@ui-kit/http` 门面；宿主在 `ui/src/config/axios` 里 `configureHttpClient()` 注入。
- 示例用匿名可读的 `/system/captcha/config`，不依赖登录态；换成业务接口时把 `url` 换成 `@zjarlin/system-api/**` 里的模块即可。

## 验证

```bash
cd ui && corepack pnpm typecheck && corepack pnpm dev
```

构建时若锚点写错（缺少 `v-meta:id`、`path` 不是绝对路径、`parent` 不是 `path` 前缀、`component` 与文件路径不符），
`pageCatalog()` 会直接报错并指出文件，而不是静默少一个菜单。
