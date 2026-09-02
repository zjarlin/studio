package site.addzero.studio.contract

import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable

@Serializable
enum class MetadataTableColumnKind {
    @SerialName("scalar")
    SCALAR,
}

@Serializable
enum class MetadataTableOperation {
    @SerialName("translate")
    TRANSLATE,
}

@Serializable
data class MetadataTableColumnView(
    val key: String,
    val label: String,
    val kind: MetadataTableColumnKind,
    val agentEditable: Boolean,
    val context: Boolean,
)

@Serializable
data class MetadataTableRowView(
    val rowKey: String,
    val values: Map<String, String>,
)

@Serializable
data class MetadataTableSelectionView(
    val rowKeys: List<String>,
    val filteredRowCount: Int,
)

@Serializable
data class MetadataTableContextView(
    val tableId: String,
    val revision: String,
    val targetColumnKey: String,
    val rowIdentityKey: String,
    val context: Map<String, String>,
    val operations: List<MetadataTableOperation>,
    val columns: List<MetadataTableColumnView>,
    val rows: List<MetadataTableRowView>,
    val selection: MetadataTableSelectionView,
)

@Serializable
data class MetadataValueEdit(
    val path: String? = null,
    val match: String,
    val replacement: String,
)

@Serializable
data class MetadataCellPatch(
    val rowKey: String,
    val columnKey: String,
    val expectedValue: String,
    val edits: List<MetadataValueEdit>,
)

@Serializable
data class MetadataPatchCommand(
    val tableId: String,
    val revision: String,
    val patches: List<MetadataCellPatch>,
    val questions: List<String> = emptyList(),
    val summary: String? = null,
)
