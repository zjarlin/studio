package site.addzero.platform.crud.entity.model

import site.addzero.platform.crud.entity.enums.CrudQueryOperator

data class CrudQueryStateCase(
    val parameterValue: String,
    val operator: CrudQueryOperator,
    val expression: String,
)
