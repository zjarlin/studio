# object-storage-minio

MinIO 对象存储 provider。依赖本模块即可向 Koin 暴露
`ObjectStorageProviderSpi(id = "minio")`。

宿主配置：

```yaml
app:
  objectStorage:
    type: minio
    minio:
      endpoint: "$MINIO_ENDPOINT"
      accessKey: "$MINIO_ACCESS_KEY"
      secretKey: "$MINIO_SECRET_KEY"
      bucket: "$MINIO_BUCKET"
      createBucket: "$MINIO_CREATE_BUCKET:false"
```

