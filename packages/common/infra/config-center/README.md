# 配置中心

`@zjarlin/config-center` 提供运行期配置中心的共享契约和后端 `getEnv(key)` 端口。
环境键值写入现有 `infra_config` 表，使用 `category = 'env'`；管理页复用
`system-foundation` 的 `/infra/config` CRUD，不另建配置表。

配置项统一包含：

- `key`：环境键，例如 `DB_HOST`、`SQLITE_LOCATION`、`MINIO_ENDPOINT`、`STORAGE_PATH`；
- `value`：字符串值，业务代码通过注入的 `ConfigCenterService.getEnv(key)` 读取；
  宿主启动时用 `listEnv()` 一次取全量（新增一个键不需要改宿主代码）；
- `description`：映射到旧协议的 `remark`；
- `deletable`：是否允许物理删除。历史行默认不可删，新建行默认可删。

共享契约导出了数据库、SQLite、对象存储的标准键：`DB_DIALECT`、`DATABASE_URL`、
`DB_HOST`、`DB_PORT`、`DB_NAME`、`DB_USER`、`DB_PASSWORD`、`DB_SCHEMA`、
`SQLITE_LOCATION`、`STORAGE_PATH`、`MINIO_ENDPOINT`、`MINIO_ACCESS_KEY`、
`MINIO_SECRET_KEY`、`MINIO_BUCKET`、`MINIO_REGION`。配置中心值优先；没有配置中心行时，
`getEnv(key)` 回退到进程环境（由 `.env` 提供）。

数据库连接有启动依赖：第一次连接业务库前只能使用构建目标和 `.env` 提供的引导值。
连接成功后配置中心覆盖运行期环境；数据库连接键不能在当前连接池上热切换，宿主首次连接仍依赖 `.env`/部署引导。

`listEnv()` 与 `getEnv()` 的差别只在「知不知道该键名」：前者一次 `SELECT category = 'env'` 的可见行，
后者按 key 查并在缺失时回退 `process.env`。宿主用它把配置中心当作**全量覆盖源**，
因此配置里的键名不需要预先登记在 TypeScript 里；连接 / 迁移 / 监听这类引导期键由宿主自己挡回
（并记一条 warn），不在本包判断。
桌面产物固定 SQLite，Web 产物固定 PostgreSQL。
