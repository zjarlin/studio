package site.addzero.platform.persistence.model

import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.Executors

class SnowflakeIdGeneratorTest {
    @Test
    fun preservesTwitterSnowflakeLayout() {
        val startedAt = System.currentTimeMillis()
        val id = SnowflakeIdGenerator().generate(null)
        val finishedAt = System.currentTimeMillis()
        val generatedAt = (id ushr TIMESTAMP_SHIFT) + TWITTER_EPOCH

        assertTrue(id > 0)
        assertTrue(generatedAt in startedAt..finishedAt)
    }

    @Test
    fun generatesUniqueIdsAcrossInstancesAndThreads() {
        val generators = List(THREAD_COUNT) { SnowflakeIdGenerator() }
        val ids = ConcurrentHashMap.newKeySet<Long>()
        val executor = Executors.newFixedThreadPool(THREAD_COUNT)

        try {
            val tasks =
                generators.map { generator ->
                    executor.submit {
                        repeat(IDS_PER_THREAD) {
                            ids.add(generator.generate(null))
                        }
                    }
                }
            tasks.forEach { it.get() }
        } finally {
            executor.shutdownNow()
        }

        assertEquals(THREAD_COUNT * IDS_PER_THREAD, ids.size)
    }

    private companion object {
        private const val THREAD_COUNT = 8
        private const val IDS_PER_THREAD = 20_000
        private const val TIMESTAMP_SHIFT = 22
        private const val TWITTER_EPOCH = 1_288_834_974_657L
    }
}
