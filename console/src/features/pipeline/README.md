# 流水线配置

配置应用使用的前端仓库、工作目录和构建命令，并通过应用保存接口交给 TeamCity 生成器。

本 feature 不保存凭据或部署环境默认值。未启用前端流水线时，保存请求会将 `pipeline.frontend` 设为 `null`，并保留已有 `pipeline.backend`。
