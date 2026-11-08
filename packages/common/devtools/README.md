# @zjarlin/devtools

生产构建也能打开的 Vue DevTools：宿主管后台加一个按钮，排查线上组件树/状态/路由/Pinia。

- 使用与边界：[AGENTS.md](./AGENTS.md)
- 源码：[`src/vite.ts`](./src/vite.ts)（构建期拷贝客户端）、[`src/runtime.ts`](./src/runtime.ts)（hook + broadcast RPC）、[`src/DevToolsSection.vue`](./src/DevToolsSection.vue)（入口 UI）

## 三层

| 入口 | 职责 | 运行位置 |
| --- | --- | --- |
| `@zjarlin/devtools/vite` | 把官方客户端拷进 `dist/devtools/`，校验 `features.prodDevtools` | 构建期（Node） |
| `@zjarlin/devtools/runtime` | 提前注册 devtools hook，开 broadcast RPC | 浏览器 |
| `@zjarlin/devtools/DevToolsSection.vue` | 「打开 Vue DevTools」入口 | 浏览器 |

## 接入三步

```ts
// 1. vite.config.ts
vue({ features: { prodDevtools: true } }),
vueDevTools(),
```

```ts
// 2. src/main.ts：mount 之前
await installDevTools({ enabled: devtoolsAllowed() })
```

```vue
<!-- 3. 个性化设置里 -->
<DevToolsSection v-if="devtoolsAllowed()" />
```

宿主要按 `base` 部署时无需额外配置：

- 构建期只把客户端拷到 `dist/devtools/`（Vite 的 `base` 只改 URL，不会在 dist 里再建一层目录）。
- 运行期按 `import.meta.env.BASE_URL` 拼地址，`basePath: "/console/"` 时打开的是 `/console/devtools/index.html`。
- 网关按 `/(?:.*/)?devtools/` 匹配静态目录并返回 404、不回落到 SPA；见 `studio/scripts/deploy/nginx.conf`。

## 体积

客户端静态文件约 5.1 MB（主 JS 约 3.15 MB，gzip 后约 942 KB），只在你点开 DevTools 时下载；运行期依赖约 50 KB gzip，且只在启用时懒加载。不要让它在首屏无条件加载。
