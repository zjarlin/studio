# 驱动配置 Schema 的 x-* 扩展契约（版本 1）

`DriverCapabilityDescriptor.configSchema` / `bindingSchema` 是标准 JSON Schema，
另用下列 `x-` 键承载界面语义。**后端是唯一裁剪与校验出口**（`DriverConfigValidator`），
前端只按这些键决定控件可见性与编辑器样式，不重复实现业务规则。

向后兼容约定：新增键必须可选；消费方遇到未知 `x-` 键必须忽略而不是报错。
`x-schema-version` 从版本 1 起随 schema 一起下发，后续不兼容变更升版本并保留旧版本解析。

| 键 | 取值 | 出现位置 | 含义 |
| --- | --- | --- | --- |
| `x-schema-version` | `"1"` | schema 根 | 本契约版本；缺失时按 1 处理 |
| `x-group` | `connection` / `decode` / `mapping` / `advanced` / `command` | 属性 | 界面分组；`command` 仅在能力声明 ENCODE 时保留 |
| `x-transports` | `DriverTransport[]` | 属性 | 仅这些传输方式显示该字段 |
| `x-mode` | `MappingMode[]` | 属性 | 仅这些映射模式显示；`single`/`batch`/`device`/`passthrough` |
| `x-mapping-modes` | `MappingMode[]` | schema 根 | 该能力支持的映射模式白名单 |
| `x-hidden` | `boolean` | 属性 | 真值时不渲染该字段，校验时同样跳过 |
| `x-editor` | `path-picker` / `range-map` | 属性 | 指定专用编辑器 |
| `x-path-base` | 点分路径 | 属性 | path-picker 取路径时相对样例的层级 |
| `x-sample` / `x-sample-config` | 样例对象 | schema 根 | 路径选择器的样例与预填配置 |

## 消费规则

1. 后端 `DriverConfigValidator` 先按 `x-transports`、`x-mode`、`x-group=command`、`x-hidden` 裁剪，
   再对剩余属性做 JSON Schema 基础校验；`POST /iot/driver/config/validate` 是权威判定。
2. 前端 `ingestion/schema.ts` 的过滤只用于交互体验，不能替代服务端校验；
   自研校验器只覆盖基础子集，遇到 `$ref` / `oneOf` / `if-then` 应交给后端校验端点。
3. 通用上报映射能力的 schema 目前仍由 Kotlin 字符串模板构造（含运行时枚举展开），
   字段语义与专有驱动一致；后续资源化时本契约版本不变，只改变来源。
