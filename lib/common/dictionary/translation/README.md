# dictionary-translation

Maven 坐标：`site.addzero:dictionary-translation`

该制品同时提供 `@Dict`、字典查询 SPI、Ktor 响应拦截器与 KSP processor。
KSP 在编译期扫描 `@Dict` 字段，为响应类型生成无反射的字典访问器。
`@Dict` 元数据保留在二进制中，具体响应类型所在模块可以读取依赖中继承属性的字典注解。
基础模型模块只需 compile-only 依赖该制品，processor 应由具体响应类型所在模块启用。

生成类位于业务包的 `dictionary.generated` 子包，并通过 Koin `@Single` 注册为
`DictionaryObjectTranslator`。Ktor 响应拦截器使用这些访问器批量收集
`DictionaryLookup`，并在 Jackson 序列化树上追加 `*_dictText`。

```yaml
dependencies:
  - //studio/lib/common/dictionary/translation

settings:
  kotlin:
    ksp:
      processors:
        - //studio/lib/common/dictionary/translation
```

宿主实现 `DictionaryLabelProvider` 以提供字典数据，并在 Ktor 应用启动时传入
宿主的 `ObjectMapper`、provider 与 Koin 收集的 `List<DictionaryObjectTranslator>`：

```kotlin
application.configureDictionaryTranslation(objectMapper, provider, translators)
```
