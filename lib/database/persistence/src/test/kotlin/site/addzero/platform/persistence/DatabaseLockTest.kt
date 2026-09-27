package site.addzero.platform.persistence

import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.async
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.withContext
import kotlinx.coroutines.yield
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertNotNull
import org.junit.jupiter.api.Assertions.assertNull
import org.junit.jupiter.api.Test
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit

class DatabaseLockTest {
    @Test
    fun `同一 key 重入返回 null 且不执行 block`() = runBlocking {
        val lock = InProcessDatabaseLock()
        val entered = CountDownLatch(1)
        val release = CountDownLatch(1)

        val holder = async(Dispatchers.IO) {
            lock.tryExecute("iot.collection.poll") {
                entered.countDown()
                release.await(5, TimeUnit.SECONDS)
                "holder"
            }
        }
        assertEquals(true, entered.await(5, TimeUnit.SECONDS))

        val innerResult = withContext(Dispatchers.IO) {
            lock.tryExecute("iot.collection.poll") { "重入不应执行" }
        }
        release.countDown()

        assertEquals("holder", holder.await())
        assertNull(innerResult)
    }

    @Test
    fun `不同 key 互不阻塞且执行后释放`() = runBlocking {
        val lock = InProcessDatabaseLock()

        assertEquals("a", lock.tryExecute("key-a") { yield(); "a" })
        assertEquals("b", lock.tryExecute("key-b") { "b" })
        assertNotNull(lock.tryExecute("key-a") { yield(); "a-again" })
    }
}
