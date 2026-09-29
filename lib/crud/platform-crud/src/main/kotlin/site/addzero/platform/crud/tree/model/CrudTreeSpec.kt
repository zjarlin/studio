package site.addzero.platform.crud.tree.model

data class CrudTreeSpec(
    val parentIdProperty: String = "parentId",
    val childrenProperty: String = "children",
    val keywordProperty: String = "name",
    val sortProperty: String? = "sort",
)
