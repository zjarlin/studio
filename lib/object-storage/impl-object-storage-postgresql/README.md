# object-storage-postgresql

PostgreSQL `BYTEA` 对象存储 provider。依赖本模块即可向 Koin 暴露
`ObjectStorageProviderSpi(id = "pg")`，并携带所需 Flyway 迁移。

宿主配置：

```yaml
app:
  objectStorage:
    type: pg
```

