# Studio 约束的详细版（`studio/AGENTS.md` 的溢出区）

studio 是独立 git 子仓：在它里面 Codex 不叠加宿主根文件，但 `studio/AGENTS.md` 与**包级**
`AGENTS.md` 共用同一份 32768 字节预算，包级文件排在链尾、最先被挤掉。所以 `studio/AGENTS.md`
只留判据，这里放完整规则与实测来源。

| 文件 | 对应章节 | 内容 |
| --- | --- | --- |
| [generalization.md](generalization.md) | 角色与通用化 | 通用化清单、命名分工、禁止出现的业务名 |
| [naming-and-identity.md](naming-and-identity.md) | 标识由名称派生 | 适用范围、逐资源清单、落库口径 |
| [module-ownership.md](module-ownership.md) | 模块归属 | `biz` / `system` / `common` 三桶判据与反例 |
| [frontend-pages.md](frontend-pages.md) | 前端页面来源 | 页面来源、组件目录两层语义、宿主装配 |
| [service-layering.md](service-layering.md) | 后端服务命名与分层 | `controller / service / model` 写法、四条硬约束、样板包、组合根 |
| [controller-and-response.md](controller-and-response.md) | Controller 归属与响应构造 | `defineRouteApp`、鉴权切面、响应辅助 |
| [entities.md](entities.md) | 实体注册 | `@Entity` 声明与 DI 收集 |
| [metadata-first.md](metadata-first.md) | 元数据优先 | 生成链退役后的边界、`storage` 列信息 |
| [bun-in-studio.md](bun-in-studio.md) | 依赖约束 | 包管理器守卫、版本下限、workspace 内依赖、两套锁与漂移排查手册 |
| [crypto-and-library-docs.md](crypto-and-library-docs.md) | 库文档与加密 | 库的 Agent 使用指南、加密约束 |
| [devtools-entry.md](devtools-entry.md) | 线上排查入口 | Vue DevTools 入口 |
| [docs-cohesion.md](docs-cohesion.md) | 文档与截图内聚 | 归档判据、聚合页边界 |
| [delivery-checklist.md](delivery-checklist.md) | 交付检查 | 交付前逐项核对 |
| [../scripts/dead-code-check/README.md](../scripts/dead-code-check/README.md) | 零引用代码不留 | 可达性判据、为什么测试引用不算引用、只在宿主检出里跑 |

改完跑 `bun run check:agents`（在 studio 里跑，守 studio 自己的合并链）。
