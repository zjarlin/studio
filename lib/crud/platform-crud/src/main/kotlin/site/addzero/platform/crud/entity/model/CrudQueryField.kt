package site.addzero.platform.crud.entity.model

import site.addzero.platform.crud.entity.enums.CrudQueryOperator

data class CrudQueryField(
    val propertyName: String,
    val parameterName: String,
    val operator: CrudQueryOperator,
    val endParameterName: String? = null,
    val required: Boolean = false,
    val stateCases: List<CrudQueryStateCase> = emptyList(),
)
