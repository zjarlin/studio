package site.addzero.platform.inject

import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertNull
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

class GenericTypeResolutionTest {
    @Test
    fun `解析多层继承中的泛型换位`() {
        assertEquals(
            listOf(Alpha::class, Beta::class, Gamma::class),
            TripleBean::class.resolveGenericTypeArguments(TriplePort::class),
        )
    }

    @Test
    fun `顶层参数化类型按 JVM 擦除类型解析`() {
        assertEquals(
            listOf(List::class, Map::class),
            NestedBean::class.resolveGenericTypeArguments(NestedPort::class),
        )
    }

    @Test
    fun `泛型数组在类型变量落地后解析数组类型`() {
        val alphaArrayClass = java.lang.reflect.Array.newInstance(Alpha::class.java, 0).javaClass.kotlin

        assertEquals(
            listOf(alphaArrayClass),
            ArrayBean::class.resolveGenericTypeArguments(ArrayPort::class),
        )
    }

    @Test
    fun `未落地的类型变量不猜测上界`() {
        assertNull(UnresolvedBean::class.resolveGenericTypeArguments(Repository::class))
    }

    @Test
    fun `require 失败时包含实现与目标类型`() {
        val error = assertThrows(IllegalArgumentException::class.java) {
            Alpha::class.requireGenericTypeArguments(Repository::class)
        }

        assertTrue(error.message.orEmpty().contains(Alpha::class.qualifiedName.orEmpty()))
        assertTrue(error.message.orEmpty().contains(Repository::class.qualifiedName.orEmpty()))
    }
}

private interface NestedPort<A : Any, B : Any>

private interface ArrayPort<A : Any>

private class NestedBean : NestedPort<List<Alpha>, Map<Beta, Gamma>>

private abstract class ArrayParent<T : Any> : ArrayPort<Array<T>>

private class ArrayBean : ArrayParent<Alpha>()

private class UnresolvedBean<T : Any> : Repository<T>
