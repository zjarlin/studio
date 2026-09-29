package site.addzero.platform.crud.entity.model

import org.babyfish.jimmer.meta.ImmutableProp

internal data class LoadedKeyGroup(
    val name: String,
    val values: Map<ImmutableProp, Any>,
)
