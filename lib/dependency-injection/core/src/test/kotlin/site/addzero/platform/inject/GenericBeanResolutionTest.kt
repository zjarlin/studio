package site.addzero.platform.inject

import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertSame
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test
import org.koin.core.Koin
import org.koin.core.module.Module
import org.koin.core.qualifier.named
import org.koin.dsl.bind
import org.koin.dsl.module

class GenericBeanResolutionTest {
    @Test
    fun `按一个泛型实参获取未显式绑定原始接口的实现`() {
        val bean = AlphaRepository()
        val definitions = module {
            single<AlphaRepository> { bean }
            single<BetaRepository> { BetaRepository() }
        }

        withKoin(definitions) { koin ->
            assertSame(bean, koin.getGenericBean(Repository::class, Alpha::class))
        }
    }

    @Test
    fun `按任意数量泛型实参获取多层继承实现`() {
        val bean = TripleBean()
        val definitions = module {
            single<TripleBean> { bean }
        }

        withKoin(definitions) { koin ->
            assertSame(
                bean,
                koin.getGenericBean(TriplePort::class, Alpha::class, Beta::class, Gamma::class),
            )
        }
    }

    @Test
    fun `主注册类型是擦除后的泛型接口时检查实际实现`() {
        val bean = AlphaRepository()
        val definitions = module {
            single<Repository<Alpha>> { bean }
        }

        withKoin(definitions) { koin ->
            assertSame(bean, koin.getGenericBean(Repository::class, Alpha::class))
        }
    }

    @Test
    fun `主注册类型擦除的 factory 只创建一次`() {
        var creations = 0
        val definitions = module {
            factory<Repository<Alpha>> {
                creations += 1
                AlphaRepository()
            }
        }

        withKoin(definitions) { koin ->
            koin.getGenericBean(Repository::class, Alpha::class)
            assertEquals(1, creations)
        }
    }

    @Test
    fun `默认忽略 named Bean 并支持显式 qualifier`() {
        val defaultBean = AlphaRepository()
        val namedBean = SecondAlphaRepository()
        val namedQualifier = named("secondary")
        val definitions = module {
            single<AlphaRepository> { defaultBean }
            single<SecondAlphaRepository>(namedQualifier) { namedBean }
        }

        withKoin(definitions) { koin ->
            assertSame(defaultBean, koin.getGenericBean(Repository::class, Alpha::class))
            assertSame(
                namedBean,
                koin.getGenericBean(
                    Repository::class,
                    Alpha::class,
                    qualifier = namedQualifier,
                ),
            )
        }
    }

    @Test
    fun `同一定义的多个 Koin 映射只匹配一次`() {
        val bean = AlphaRepository()
        val definitions = module {
            single<AlphaRepository> { bean } bind Repository::class
        }

        withKoin(definitions) { koin ->
            assertSame(bean, koin.getGenericBean(Repository::class, Alpha::class))
        }
    }

    @Test
    fun `泛型实参数量错误时在解析 Bean 前失败`() {
        withKoin(module {}) { koin ->
            val error = assertThrows(IllegalArgumentException::class.java) {
                koin.getGenericBean(TriplePort::class, Alpha::class, Beta::class)
            }

            assertTrue(error.message.orEmpty().contains("需要 3 个类型实参"))
        }
    }

    @Test
    fun `缺失与重复匹配包含完整泛型签名和实现类型`() {
        val definitions = module {
            single<AlphaRepository> { AlphaRepository() }
            single<SecondAlphaRepository> { SecondAlphaRepository() }
        }

        withKoin(definitions) { koin ->
            val missing = assertThrows(IllegalStateException::class.java) {
                koin.getGenericBean(Repository::class, Gamma::class)
            }
            assertTrue(missing.message.orEmpty().contains(Gamma::class.qualifiedName.orEmpty()))

            val duplicate = assertThrows(IllegalStateException::class.java) {
                koin.getGenericBean(Repository::class, Alpha::class)
            }
            assertTrue(duplicate.message.orEmpty().contains(AlphaRepository::class.qualifiedName.orEmpty()))
            assertTrue(duplicate.message.orEmpty().contains(SecondAlphaRepository::class.qualifiedName.orEmpty()))
        }
    }
}

private fun withKoin(
    definitions: Module,
    block: (Koin) -> Unit,
) {
    val koin = Koin()
    koin.loadModules(listOf(definitions))
    try {
        block(koin)
    } finally {
        koin.close()
    }
}

internal interface Repository<E : Any>

internal interface TriplePort<A : Any, B : Any, C : Any>

internal class Alpha

internal class Beta

internal class Gamma

private class AlphaRepository : Repository<Alpha>

private class SecondAlphaRepository : Repository<Alpha>

private class BetaRepository : Repository<Beta>

internal abstract class ReorderedTriple<X : Any, Y : Any> : TriplePort<Y, Beta, X>

internal class TripleBean : ReorderedTriple<Gamma, Alpha>()
