# 部署配置物化

`generate.main.kts` 从 UTF-8 properties 快照生成完整 TeamCity DSL 和 Compose 文件。
先执行 `./kotlin build -m deployment`，再使用同版本 JDK 的 Kotlin 脚本运行器：

```sh
kotlinc -classpath build/tasks/_deployment_jarJvm/deployment-jvm.jar -script \
  studio/lib/common/compiler/deployment/scripts/generate.main.kts -- deployment.properties output-directory
```

应用与环境字段对应 `LsiDeploymentDefinition` 和 `LsiDeploymentEnvironment`。
环境参数覆盖使用 `environment.<对象标识>.parameter.env.<变量名>`；密码只保存 TeamCity 参数引用。
修改快照后重新物化，不手改生成的 DSL。
