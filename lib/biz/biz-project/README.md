# 业务项目管理

Jimmer + Ktor 实现的业务项目 REST 模块，项目成员使用 Jimmer 多对多关联，通用 CRUD 由低代码 KSP 从模型生成。

Maven 坐标：`site.addzero:biz-project`

`ProjectAccess` 读取已有项目成员及创建者关系，提供当前用户可访问项目；平台超级管理员可访问所有未删除项目。Controller 提供 `GET /iot/project/accessible` 和 `GET /iot/project/access?id=...`，供统一宿主选择上下文及画面桥逐操作鉴权。SQL 同时支持 PostgreSQL 和桌面 SQLite，不维护独立 SCADA 工程表。测试：根目录 `./studio/kotlin test -m biz-project`。
