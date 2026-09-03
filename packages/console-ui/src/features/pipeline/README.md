# 流水线配置

只配置应用使用的前端仓库地址，并通过应用保存接口交给 `teamcity-compiler`。

分支、工作目录、安装命令、构建命令和制品目录使用编译器约定。未启用前端流水线时，保存请求会将 `pipeline.frontend` 设为 `null`，并保留已有 `pipeline.backend`。
