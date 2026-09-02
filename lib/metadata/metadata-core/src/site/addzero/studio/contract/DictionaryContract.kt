package site.addzero.studio.contract

import kotlinx.serialization.Serializable

@Serializable
data class DictionaryListCommand(
    val ownerModelId: Long? = null,
    val keyword: String? = null,
)

@Serializable
data class DictionaryItemCommand(
    val id: Long? = null,
    val orderNo: Int = 1,
    val value: String,
    val label: String,
    val enumName: String? = null,
    val status: Int = 1,
)

@Serializable
data class DictionaryCommand(
    val id: Long? = null,
    val ownerModelId: Long,
    val dictionaryCode: String,
    val name: String,
    val generateEnum: Boolean = false,
    val enumClassName: String? = null,
    val enumStorage: EnumStorage = EnumStorage.NAME,
    val status: Int = 1,
    val items: List<DictionaryItemCommand> = emptyList(),
)

@Serializable
data class DictionaryView(
    val id: Long,
    val ownerModelId: Long,
    val ownerModelCode: String,
    val dictionaryCode: String,
    val name: String,
    val generateEnum: Boolean,
    val enumClassName: String? = null,
    val enumStorage: EnumStorage,
    val status: Int,
    val items: List<DictionaryItemCommand> = emptyList(),
)
