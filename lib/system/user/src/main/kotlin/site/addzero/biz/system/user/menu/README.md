# 菜单默认值与人工覆盖

`MenuCatalogOperations` 由现有 `SystemMenuController` 消费。`synchronize` 接收前端按显式页面包依赖生成的 `MenuCatalog`，仅平台管理员可调用 HTTP 同步入口；`hasDefaults` 与 `reset` 复用菜单读写权限。

沿用 SystemMenu 和角色菜单关联；MenuMetadata 是保存源码默认值、人工覆盖、上次生效值和安装状态的技术实体。首次接管按 component 匹配既有菜单并保留 ID，后续按 application/metaId 定位。移除清单只停用；重装保留覆盖；恢复默认清空覆盖。普通角色的授权不自动扩展。

同步持有 DatabaseLock 和事务；支持行锁的数据库读取菜单时加锁，SQLite 依靠事务写冲突回滚。人工 CRUD 与上次生效值之间的字段差异在下次同步时记录。新菜单负 ID 取 SHA256 前 6 字节，保持 JavaScript 安全整数范围。

PG 与 SQLite 迁移只创建状态表，不插入菜单。测试位于 user/src/test/kotlin/site/addzero/biz/system/user/menu，仓库根执行 `./studio/kotlin test -m user`。模块由仓库 `studio/lib/system/user` 依赖，不新增宿主启动逻辑。
