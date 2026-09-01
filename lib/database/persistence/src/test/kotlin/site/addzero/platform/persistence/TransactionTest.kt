package site.addzero.platform.persistence

import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.runBlocking
import org.babyfish.jimmer.sql.transaction.Propagation
import org.babyfish.jimmer.sql.transaction.TxConnectionManager
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertSame
import org.junit.jupiter.api.Test
import java.lang.reflect.Proxy
import java.sql.Connection
import java.util.function.Function

class TransactionTest {
    @Test
    fun `direct invocation uses required propagation by default`() = runBlocking {
        val connectionManager = RecordingTxConnectionManager()
        val runner = Transaction(connectionManager, Dispatchers.Unconfined)

        val result = runner { connection ->
            assertSame(connectionManager.connection, connection)
            "result"
        }

        assertEquals("result", result)
        assertEquals(Propagation.REQUIRED, connectionManager.propagation)
    }

    @Test
    fun `direct invocation forwards explicit propagation`() = runBlocking {
        val connectionManager = RecordingTxConnectionManager()
        val runner = Transaction(connectionManager, Dispatchers.Unconfined)

        runner(Propagation.REQUIRES_NEW) { Unit }

        assertEquals(Propagation.REQUIRES_NEW, connectionManager.propagation)
    }

    @Test
    fun `legacy transaction function remains compatible`() = runBlocking {
        val connectionManager = RecordingTxConnectionManager()
        val runner = Transaction(connectionManager, Dispatchers.Unconfined)

        val result = runner.transaction { "legacy" }

        assertEquals("legacy", result)
        assertEquals(Propagation.REQUIRED, connectionManager.propagation)
    }
}

private class RecordingTxConnectionManager : TxConnectionManager {
    val connection: Connection = Proxy.newProxyInstance(
        Connection::class.java.classLoader,
        arrayOf(Connection::class.java),
    ) { _, method, _ ->
        when (method.name) {
            "toString" -> "RecordingConnection"
            else -> null
        }
    } as Connection

    var propagation: Propagation? = null

    override fun <R> execute(connection: Connection?, block: Function<Connection, R>): R =
        block.apply(requireNotNull(connection))

    override fun <R> executeTransaction(propagation: Propagation, block: Function<Connection, R>): R {
        this.propagation = propagation
        return block.apply(connection)
    }
}
