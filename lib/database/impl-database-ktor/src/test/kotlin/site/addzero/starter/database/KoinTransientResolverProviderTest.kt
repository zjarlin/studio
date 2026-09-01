package site.addzero.starter.database

import org.babyfish.jimmer.sql.JSqlClient
import org.babyfish.jimmer.sql.TransientResolver
import org.babyfish.jimmer.sql.kt.KTransientResolver
import org.junit.jupiter.api.Assertions.assertSame
import org.junit.jupiter.api.Test
import java.lang.reflect.Proxy

class KoinTransientResolverProviderTest {
    @Test
    fun `resolves transient resolver lazily by annotation type`() {
        val resolver = ExampleResolver()
        val provider = KoinTransientResolverProvider(
            typeResolver = { resolver },
            referenceResolver = { resolver },
        )

        @Suppress("UNCHECKED_CAST")
        val resolverType = ExampleResolver::class.java as Class<TransientResolver<*, *>>

        assertSame(resolver, provider[resolverType, sqlClientProxy()])
        assertSame(resolver, provider["exampleResolver", sqlClientProxy()])
    }

    @Test
    fun `falls back to jimmer constructor resolution for unmanaged resolver`() {
        val provider = KoinTransientResolverProvider(
            typeResolver = { null },
            referenceResolver = { null },
        )

        @Suppress("UNCHECKED_CAST")
        val resolverType = ExampleResolver::class.java as Class<TransientResolver<*, *>>

        assertSame(ExampleResolver::class, provider[resolverType, sqlClientProxy()]::class)
    }

    class ExampleResolver : KTransientResolver<Long, String> {
        override fun resolve(ids: Collection<Long>): Map<Long, String> = ids.associateWith(Long::toString)
    }

    private fun sqlClientProxy(): JSqlClient = Proxy.newProxyInstance(
        JSqlClient::class.java.classLoader,
        arrayOf(JSqlClient::class.java),
    ) { _, _, _ -> error("SQL Client should not be used while locating a resolver") } as JSqlClient
}
