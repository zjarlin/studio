# 标准物模型：Agent 使用指南

## 依赖与职责

宿主依赖 `//studio/lib/biz/iot/thing-model`，使用 `site.addzero.iot.model.ThingModels`；依赖版本以 module.yaml 为准。公共 API 使用标准 JSON 文本和中性模型，不返回 Ditto/Jackson 类型。版本持久化、权限、设备装配与通信由宿主负责。

## 最小使用

```kotlin
val model = ThingModels.parse("""{
  "@context": "https://www.w3.org/2022/wot/td/v1.1",
  "@type": "tm:ThingModel",
  "title": "温度组件",
  "properties": { "temperature": { "type": "number", "unit": "°C", "readOnly": true } }
}""")
val effective = ThingModels.compose(model, emptyList())
check(effective.properties.single().key == "temperature")
```

## 语义

- 标准 schema 校验失败抛出 `IllegalArgumentException`，错误含 JSON 位置。
- TM 与 TD 分别校验，未知扩展字段原样保留在 `document`。合法模型不表示其协议绑定能够执行。
- 同一模板可通过不同组件实例组合；组合键必须唯一，模型属性不能覆盖另一实例。
- 模型版本必须由宿主固定引用；本库不自动获取网络引用，也不自动升级模型。
- `validateValue()` 使用属性／动作输入／事件数据的标准 JSON Schema。
- `ThingReferences.resolve(document, repository)` 解析 `tm:extends` 和 `tm:ref`，引用仅来自宿主传入的已授权、固定版本文档，不自行联网；`tm:submodel` 列在定义中，由装配层确定实例。
- `ThingDescriptions.create(...)` 从模板生成有端点和明确安全声明的 TD，父子设备用标准 links 关联；未绑定模板参数会拒绝导出。

## 验证

宿主根目录执行 `./studio/kotlin test -m thing-model`。schema 资源来自 W3C REC1.1，来源和许可位于资源 README；升级时重新运行标准文档、非法定义、组合冲突、引用和导出测试。

- `ThingEndpoint` 可指定 `contentType` 与 `subprotocol`；例如事件端点使用 `text/event-stream` 和 `sse`。宿主必须实现所声明的端点，TD 导出本身不会启动 HTTP 服务。
