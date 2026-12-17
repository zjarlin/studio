# 插件基础设施

`plugin-foundation` 与 Studio 底座处在同一个 GitLab monorepo 中，底座公共包和插件 SDK 共享版本、提交与发布流程。插件仓库只消费这里发布出的稳定制品，不复制源码。

## 目录

| 路径 | 职责 |
|---|---|
| [`std-plugin-sdk/`](std-plugin-sdk/) | `@zjarlin/plugin-sdk` 源码，提供插件清单、前后端运行契约、打包与部署命令 |
| [`std-studio/`](std-studio/) | 插件宿主（壳）：前后端入口、Cordis 布局/认证/市场/设置插件与 `.stdplug` 加载器 |

## 边界

- 公共包的唯一源码在 `packages/common/**`，插件通过 npm 包或宿主工作区解析，不在插件仓另存副本。
- 插件 SDK 的唯一源码在本目录；插件依赖固定为中央仓库发布的 `@zjarlin/plugin-sdk@0.1.5`。
- 发布 SDK 时只发布本目录的 `*.js`、`*.d.ts` 和 `README.md`，不发布底座或插件业务源码。
- 修改 SDK 后先执行 `bun run test:plugin-sdk`，再按独立版本号发布 npm 包并更新插件依赖。
