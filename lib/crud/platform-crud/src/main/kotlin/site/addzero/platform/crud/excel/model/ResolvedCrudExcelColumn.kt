package site.addzero.platform.crud.excel.model

import org.babyfish.jimmer.meta.ImmutableProp

internal data class ResolvedCrudExcelColumn(
    val metadata: CrudExcelColumn,
    val property: ImmutableProp,
)
