package site.addzero.platform.persistence

import java.util.concurrent.ConcurrentHashMap

/**
 * 单进程数据库锁：同一 key 重复进入时立即返回 null，行为与 advisory lock 的 try 语义一致。
 *
 * 用于单文件 SQLite 等单实例运行环境；它不提供跨进程互斥，多实例部署必须使用 PostgreSQL 实现。
 */
class InProcessDatabaseLock : DatabaseLock {
    private val heldKeys = ConcurrentHashMap.newKeySet<String>()

    override suspend fun <T> tryExecute(key: String, block: suspend () -> T): T? {
        val acquired = heldKeys.add(key)
        if (!acquired) {
            return null
        }
        try {
            return block()
        } finally {
            heldKeys.remove(key)
        }
    }
}
