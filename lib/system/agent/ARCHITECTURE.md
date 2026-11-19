# 智能体库架构

## 边界

`system-agent` 是一个内置库。它对内提供与框架无关的 Responses 边界，把模型提供方的细节都收在适配器内部。

| 特性 | 包 | 职责 |
| --- | --- | --- |
| conversation | `site.addzero.biz.system.agent.conversation` | 会话、消息与历史 |
| response | `site.addzero.biz.system.agent.response` | Responses 协议、生命周期、流式与执行 |
| context | `site.addzero.biz.system.agent.context` | 不可变的页面上下文快照 |
| definition | `site.addzero.biz.system.agent.definition` | 智能体定义、提示词与结构化输出 |
| provider | `site.addzero.biz.system.agent.provider` | 模型发现、连接与加密凭据 |
| tool | `site.addzero.biz.system.agent.tool` | 工具发现、策略、确认与调用 |

辅助实现包放在各自所属特性的下级。公开模型与 Service 的归属来自带版本的元数据；手写代码只限于元数据无法安全推导出的行为。

## HTTP 契约

对外公开的会话接口为：

| 方法 | 路径 | 用途 |
| --- | --- | --- |
| `POST` | `/v1/responses` | 创建前台、流式或后台响应 |
| `GET` | `/v1/responses/{response_id}` | 读取已存响应 |
| `POST` | `/v1/responses/{response_id}/cancel` | 取消后台响应 |
| `POST` | `/v1/conversations` | 创建持久会话 |

不存在 `/agent/chat` 路由，也不存在界面消息传输适配器。Studio 与元数据助手都走 Responses。标准生命周期事件与 Responses 保持兼容；仓库特有的类型化数据只通过显式的 `agent.data` 扩展发出。

## 请求流程

1. HTTP 适配器对请求做认证，并建立受信调用上下文。
2. context 特性解析可选的不可变快照，校验归属与有效期。
3. response 特性解析会话历史与当前启用的工具。
4. provider 与 tool 适配器执行模型循环。
5. 类型化的生命周期事件被流式下发或持久化。
6. 会话与响应记录在事务中更新。

取消由 Responses 任务管理器负责。前台工作跟随请求协程的取消；后台工作使用响应标识。

## 生成

库定义只保存特性编码、名称、描述与包名。目标模块由其依赖决定。元数据读取器按包与目标模块收集实体、DTO、契约、字典与常量。

HTTP 自定义操作使用生成的 Service 与 Controller 契约。内部非 HTTP 的 SPI 可以使用 `SERVICE_ONLY`。生成的实体服务复用共享 CRUD 执行器；实现方不复制 CRUD 方法。

生成的源码写在 `<feature>/generated` 下。当生成的 Service 需要领域行为时，手写的契约实现写在 `<feature>/service/impl` 下。

## 运行时装配

Koin 通过 `response.configuration.AgentModule` 安装该库。工具贡献者聚合成一个列表，按请求解析。运行时没有任何代码保留第二份工具目录或特性目录。

提供方特有类型与编排引擎类型被收在 provider、response 执行与 tool 适配器包内。conversation、context、definition 与生成的 Service 契约都不暴露这些类型。
