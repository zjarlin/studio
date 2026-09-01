# IoT 管理

Maven 坐标：`site.addzero:iot`

IoT 领域的 Jimmer 模型与 Ktor REST 模块，通用 CRUD 由低代码 KSP 从模型生成，特殊业务操作使用手写 Ktor 路由。故障上报、维修任务创建和状态流转会在同一 JDBC 事务内向上报人发布 `repair` 站内消息。
