package site.addzero.platform.cache

/** 带过期时间的字符串缓存。 */
interface KeyValueCacheStore {
    fun set(namespace: String, key: String, value: String, expiresInSeconds: Long)

    fun get(namespace: String, key: String): String?

    fun exists(namespace: String, key: String): Boolean

    fun delete(namespace: String, key: String)

    fun increment(namespace: String, key: String, amount: Long): Long

    fun expire(namespace: String, key: String, expiresInSeconds: Long)

    fun deleteExpired(): Int
}
