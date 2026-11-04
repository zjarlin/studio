package site.addzero.platform.crud

import org.babyfish.jimmer.meta.ImmutableType
import org.babyfish.jimmer.sql.fetcher.impl.FetcherImplementor
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test
import site.addzero.platform.crud.metadata.assist.buildResponseFetcher

class InheritanceFetcherTest {
    @Test
    fun `response fetcher includes concrete inheritance branches`() {
        val branchType = ImmutableType.get(InheritanceFetcherChild::class.java)

        val fetcher = buildResponseFetcher(InheritanceFetcherRoot::class, emptyList())
        val branchFetchers = (fetcher as FetcherImplementor<*>).__getTypeBranchFetcherMap()

        assertEquals(setOf(branchType), branchFetchers.keys)
        assertTrue(branchFetchers.getValue(branchType).fieldMap.keys.containsAll(setOf("id", "kind", "rootName", "childName")))
    }

    @Test
    fun `response fetcher accepts paths declared only by a concrete subtype`() {
        val branchType = ImmutableType.get(InheritanceFetcherChild::class.java)

        val fetcher = buildResponseFetcher(InheritanceFetcherRoot::class, listOf("childName"))
        val branchFetchers = (fetcher as FetcherImplementor<*>).__getTypeBranchFetcherMap()

        assertTrue(branchFetchers.getValue(branchType).fieldMap.containsKey("childName"))
    }
}
