package site.addzero.starter.database

import org.babyfish.jimmer.sql.JSqlClient
import org.babyfish.jimmer.sql.TransientResolver
import org.babyfish.jimmer.sql.di.DefaultTransientResolverProvider
import org.babyfish.jimmer.sql.di.TransientResolverProvider
import org.koin.core.qualifier.named
import org.koin.mp.KoinPlatform
import kotlin.reflect.KClass

/**
 * 让 Jimmer 按注解中的 Resolver 类型延迟获取 Koin 实例。
 */
class KoinTransientResolverProvider internal constructor(
    private val typeResolver: (KClass<*>) -> TransientResolver<*, *>?,
    private val referenceResolver: (String) -> TransientResolver<*, *>?,
) : TransientResolverProvider {
    constructor() : this(
        typeResolver = { type ->
            @Suppress("UNCHECKED_CAST")
            KoinPlatform.getKoin().getOrNull(type) as TransientResolver<*, *>?
        },
        referenceResolver = { reference ->
            KoinPlatform.getKoin().getOrNull(TransientResolver::class, named(reference))
        },
    )

    override fun get(
        type: Class<TransientResolver<*, *>>,
        sqlClient: JSqlClient,
    ): TransientResolver<*, *> = typeResolver(type.kotlin)
        ?: DefaultTransientResolverProvider.INSTANCE[type, sqlClient]

    override fun get(
        ref: String,
        sqlClient: JSqlClient,
    ): TransientResolver<*, *> = referenceResolver(ref)
        ?: DefaultTransientResolverProvider.INSTANCE[ref, sqlClient]
}
