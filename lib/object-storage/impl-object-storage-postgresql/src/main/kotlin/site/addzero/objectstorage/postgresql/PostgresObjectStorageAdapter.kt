package site.addzero.objectstorage.postgresql

import org.babyfish.jimmer.sql.transaction.Propagation
import org.babyfish.jimmer.sql.transaction.TxConnectionManager
import site.addzero.objectstorage.ObjectStorage
import java.io.InputStream
import java.io.OutputStream

/** 使用 PostgreSQL BYTEA 的对象存储实现。 */
class PostgresObjectStorageAdapter(
    private val connectionManager: TxConnectionManager,
) : ObjectStorage {
    override fun put(key: String, contentLength: Long, inputStream: InputStream) {
        requireValidKey(key)
        require(contentLength >= 0) { "对象内容长度不能为负数" }
        connectionManager.executeTransaction(Propagation.REQUIRED) { connection ->
            connection.prepareStatement(PUT_SQL).use { statement ->
                statement.setString(1, key)
                statement.setBinaryStream(2, inputStream, contentLength)
                statement.setLong(3, contentLength)
                statement.executeUpdate()
            }
        }
    }

    override fun writeTo(key: String, outputStream: OutputStream): Boolean {
        requireValidKey(key)
        return connectionManager.executeTransaction(Propagation.REQUIRED) { connection ->
            connection.prepareStatement(GET_SQL).use { statement ->
                statement.setString(1, key)
                statement.executeQuery().use { result ->
                    if (!result.next()) return@executeTransaction false
                    result.getBinaryStream(1).use { input -> input.copyTo(outputStream) }
                    true
                }
            }
        }
    }

    override fun writeRangeTo(key: String, range: LongRange, outputStream: OutputStream): Boolean {
        requireValidKey(key)
        require(!range.isEmpty() && range.first >= 0) { "对象字节区间必须为非负非空区间" }
        val start = Math.toIntExact(Math.addExact(range.first, 1))
        val length = Math.toIntExact(Math.addExact(Math.subtractExact(range.last, range.first), 1))
        return connectionManager.executeTransaction(Propagation.REQUIRED) { connection ->
            connection.prepareStatement(GET_RANGE_SQL).use { statement ->
                statement.setInt(1, start)
                statement.setInt(2, length)
                statement.setString(3, key)
                statement.executeQuery().use { result ->
                    if (!result.next()) return@executeTransaction false
                    result.getBinaryStream(1).use { input -> input.copyTo(outputStream) }
                    true
                }
            }
        }
    }

    override fun delete(key: String): Boolean {
        requireValidKey(key)
        return connectionManager.executeTransaction(Propagation.REQUIRED) { connection ->
            connection.prepareStatement(DELETE_SQL).use { statement ->
                statement.setString(1, key)
                statement.executeUpdate() > 0
            }
        }
    }

    override fun exists(key: String): Boolean {
        requireValidKey(key)
        return connectionManager.executeTransaction(Propagation.REQUIRED) { connection ->
            connection.prepareStatement(EXISTS_SQL).use { statement ->
                statement.setString(1, key)
                statement.executeQuery().use { result -> result.next() }
            }
        }
    }

    private fun requireValidKey(key: String) {
        require(key.isNotBlank()) { "对象键不能为空" }
    }
}

private const val PUT_SQL = """
    INSERT INTO platform_object_storage(object_key, content, content_length, created_at, updated_at)
    VALUES (?, ?, ?, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
    ON CONFLICT (object_key) DO UPDATE
    SET content = EXCLUDED.content,
        content_length = EXCLUDED.content_length,
        updated_at = CURRENT_TIMESTAMP
"""
private const val GET_SQL = "SELECT content FROM platform_object_storage WHERE object_key = ?"
private const val GET_RANGE_SQL =
    "SELECT substring(content FROM ? FOR ?) FROM platform_object_storage WHERE object_key = ?"
private const val DELETE_SQL = "DELETE FROM platform_object_storage WHERE object_key = ?"
private const val EXISTS_SQL = "SELECT 1 FROM platform_object_storage WHERE object_key = ?"
