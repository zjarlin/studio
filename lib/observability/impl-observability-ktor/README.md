# starter-observability

Ktor 可观测性 starter，提供 Prometheus 注册表、健康检查与指标端点，并管理注册表生命周期。

- `GET /actuator/health` 返回 `{"status":"UP"}`，用于存活探针。
- `GET /actuator/prometheus` 返回 Prometheus 文本格式指标，供 Prometheus 服务端抓取，不属于交互式前端 API。

Maven 坐标：`site.addzero:starter-observability`
