# 业务项目管理

Jimmer + Ktor 实现的业务项目 REST 模块，项目成员使用 Jimmer 多对多关联，通用 CRUD 由低代码 KSP 从模型生成。

Maven 坐标：`site.addzero:biz-project`

`ProjectAccess` 读取已有项目成员及创建者关系，提供当前用户可访问项目；平台超级管理员可访问所有未删除项目。Controller 提供 `GET /iot/project/accessible` 和 `GET /iot/project/access?id=...`，供统一宿主选择上下文及画面桥逐操作鉴权。SQL 同时支持 PostgreSQL 和桌面 SQLite，不维护独立 SCADA 工程表。测试：根目录 `./studio/kotlin test -m biz-project`。

## 多租户前置条件（当前为单租户，代码已 fail-closed）

`iot_project` 目前**没有** `tenant_id`：模型的 `baseModels` 是 `NODE, CREATE_TIME, UPDATE_TIME, AUDIT, DELETED, STATUS, DESCRIPTION`
（`src/main/lowcode-metadata/db/studio/migration/V20260826_200000_010__biz-project_baseline.sql`），
而 `V1000.38035534.20260729140537__model_jimmer_generated.sql` 里显式执行了
`ALTER TABLE "iot_project" DROP COLUMN IF EXISTS "tenant_id"`。`BaseNode` 本身也不含租户字段。

因此本模块对「跨租户代访问」采取 **fail-closed**：`CallContext.visitTenantId` 与登录租户不一致时，
`ProjectAccess.list()` / `requireAccess()` 直接抛 `AuthorizationException("业务项目尚未支持跨租户访问")`，
而不是返回一批无法证明归属的项目。同一租户内（常见情形）行为不变。

真正支持多租户需要同时补齐三处，缺一即为越权或串数据：

1. 给 `iot_project` 加回 `tenant_id`（元数据 `baseModels` 加 `TENANT` + 迁移回填现有行），并让 `ProjectAccess` 的 SQL 按 `tenant_id` 收窄；
2. `iot_project_do_user_mapping` 加 `tenant_id`，否则成员关系跨租户共享同一份映射；
3. `iot_node` 的唯一键是 `UNIQUE (source_type, source_id)`，不含租户，多个租户各自建模会直接撞唯一键。

在完成上述迁移前，本模块的正确部署约束是**单租户**。
