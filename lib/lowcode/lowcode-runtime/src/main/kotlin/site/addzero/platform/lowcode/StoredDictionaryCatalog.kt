package site.addzero.platform.lowcode

/** 由低代码字典生成、供响应翻译使用的静态标签目录。 */
data class StoredDictionaryLookup(
    val code: String,
    val value: String,
)

interface StoredDictionaryCatalog {
    fun findLabels(lookups: Set<StoredDictionaryLookup>): Map<StoredDictionaryLookup, String>
}
