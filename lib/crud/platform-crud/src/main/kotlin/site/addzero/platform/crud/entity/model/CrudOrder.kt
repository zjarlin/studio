package site.addzero.platform.crud.entity.model

import site.addzero.platform.crud.entity.enums.CrudOrderDirection

data class CrudOrder(
    val propertyName: String,
    val direction: CrudOrderDirection = CrudOrderDirection.ASC,
)
