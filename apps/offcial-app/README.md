# 官网宿主

该模块提供公开官网 API 和 `/admin/` 管理端所需的统一鉴权、菜单、文件及站点管理后端。

- 公开官网本身不提供登录页，`/api/public/**` 保持匿名访问。
- 管理端统一使用 `/system/auth/login`、JWT 和 `system-user` 权限。
- 站点业务能力来自 `//studio/lib/full-stack-site-management`。
- Vue 管理壳位于宿主仓库 `apps/iot-app/ui`，本模块不维护第二套前端。
- `offcial-app` contributor ID、应用包名和 Flyway 版本为生产兼容标识，首轮归并不改名。

在包含该 Studio checkout 的产品工作区执行：

```bash
./kotlin test -m offcial-app -m full-stack-site-management
./kotlin package -m offcial-app -f executable-jar
```
