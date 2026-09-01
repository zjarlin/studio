package site.addzero.platform.persistence

import kotlinx.coroutines.CoroutineDispatcher
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import org.babyfish.jimmer.sql.transaction.Propagation
import org.babyfish.jimmer.sql.transaction.TxConnectionManager
import java.sql.Connection

class Transaction(
    private val connectionManager: TxConnectionManager,
    private val dispatcher: CoroutineDispatcher = Dispatchers.IO,
) {
    suspend operator fun <T> invoke(
        propagation: Propagation = Propagation.REQUIRED,
        block: (Connection) -> T,
    ): T = withContext(dispatcher) {
        connectionManager.executeTransaction(propagation, block)
    }

    suspend fun <T> transaction(block: (Connection) -> T): T = invoke(block = block)
}
