# DTO 值类型（LSI）

只剩 `LsiDtoType` 一个类型：低代码运行时契约用它描述自定义契约方法参数与返回值的 Kotlin 类型。

DTO 结构分析、注解、默认值、可见性与 DTO 定义（`DtoStructureAnalyzer` / `LsiDtoDefaultValue` /
`LsiDtoAnnotation` / `LsiDtoProperty` / `LsiDtoDefinition` / `LsiDtoVisibility`）都属于已经删除的
DTO 代码生成器，不再维护第二份 DTO 模型。需要新 DTO 时直接写 Kotlin 源码。
