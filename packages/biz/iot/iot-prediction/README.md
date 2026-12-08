# `@zjarlin/iot-prediction-ui`

IoT 故障预警的处理状态流转内核。本包只提供后端两半：契约操作实现与模块求值期注册，没有页面。

## 两条契约操作

| 契约操作 | HTTP 端点 | 起点状态 | 终点状态 |
| --- | --- | --- | --- |
| `startProcessing` | `PUT /ai/power/fault-prediction/start-processing` | `"0"` 未处理 | `"1"` 处理中 |
| `process` | `PUT /ai/power/fault-prediction/process` | `"1"` 处理中 | `"2"` 已处理 |

冻结实现是 Kotlin 的 `PowerFaultPredictionApplicationServiceImpl`。本包保留它的校验顺序：

1. `process` 先读取描述，`trim()` 为空返回 400 `处理描述不能为空`；
2. 按访问租户查 `ai_power_fault_prediction`，条件是 `id`、`tenant_id`（有租户时）与 `deleted <> 1`；
3. 行不存在返回业务码 `1052015000` 与 `故障预警不存在`；
4. 状态不满足流转要求返回 400，文案逐字照抄冻结实现；
5. 当前登录用户缺失返回 403 `未获取到当前登录用户`；
6. 以下列集合更新，`update_time` 显式刷新，`creator` 不动。

`startProcessing` 更新 `process_status`、`processor_id`、`updater`、`update_time`。
`process` 在此之上还会写 trim 后的 `process_description` 与 `process_time`。

`processDescription` 在契约 DTO 里只声明了 `notBlank`，没有长度上限；数字与布尔按 Jackson 的 `String.valueOf` 兼容成文本。

## 宿主接入

契约操作的注册发生在模块求值期。宿主需要导入副路径：

```ts
import '@zjarlin/iot-prediction-ui/operations'
```

`backend/index.ts` 会重导出 `backend/operations.ts` 的常量与两个内核；因此导入 `./backend` 或 `./operations` 都会在模块求值期完成注册。宿主只需导入一次，重复的模块求值由 ESM 缓存去重。

## 当前接线缺口

契约把两条操作的 `id` 都声明在 query：`startProcessing` 还没有请求体。当前
`system-contract-crud` 的 `ContractOperationController` 对 PUT 只把请求体交给内核，既不合并 query，
`startProcessing` 的空体还会在 `receiveOperationBody()` 先被拒成 400。因此：

- 本包内核按「`id` 已合入 body」的形状实现，并用单元测试完成语义验收；
- 真实 HTTP 路由尚不能拿到 query，`startProcessing` 也还不能通过空体入口；
- 宿主修复控制器与契约参数投影前，上面两条端点没有可用的真实 HTTP 验收结果。

## 测试

```bash
cd studio/packages/biz/iot/iot-prediction
bun run test
bun run typecheck
```

测试使用轻量假库验证查询条件、精确更新列、状态文案、错误顺序、19 位编号与租户边界。
