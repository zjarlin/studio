package site.addzero.platform.crud

import tools.jackson.databind.ObjectMapper
import tools.jackson.databind.node.ObjectNode
import org.babyfish.jimmer.ImmutableObjects
import org.babyfish.jimmer.meta.ImmutableProp
import org.babyfish.jimmer.meta.ImmutableType
import org.babyfish.jimmer.meta.TargetLevel
import site.addzero.platform.core.ValidationException
import java.math.BigDecimal
import java.time.LocalDate
import java.time.LocalDateTime
import java.time.LocalTime
import java.time.format.DateTimeFormatter
import kotlin.reflect.KClass

/** Excel 列元数据。 */
data class CrudExcelColumn(
    val propertyName: String,
    val title: String,
    val required: Boolean,
    val type: String,
    val format: String? = null,
    val dictionaryCode: String? = null,
    val description: String? = null,
)

/** Excel 字典项。 */
data class CrudExcelDictionaryOption(
    val value: String,
    val label: String,
)

/** 按请求提供 Excel 导入、导出所需的实时字典快照。 */
interface CrudExcelDictionaryProvider {
    suspend fun findOptions(codes: Set<String>): Map<String, List<CrudExcelDictionaryOption>>
}

/** 低代码 Excel 路由配置。 */
data class CrudExcelSpec(
    val importEnabled: Boolean,
    val exportEnabled: Boolean,
    val fileName: String,
    val templateFileName: String,
    val sheetName: String,
    val templateSheetName: String = sheetName,
    val importColumns: List<CrudExcelColumn>,
    val exportColumns: List<CrudExcelColumn>,
    val customImport: Boolean = false,
    val customExport: Boolean = false,
) {
    init {
        require(importEnabled || exportEnabled) { "Excel 至少需要启用导入或导出" }
        require(!customExport || exportEnabled) { "Excel 自定义导出需要启用导出接口" }
        require(!customImport || importEnabled) { "Excel 自定义导入需要启用导入接口" }
        require(sheetName.isNotBlank()) { "Excel 工作表名称不能为空" }
        require(templateSheetName.isNotBlank()) { "Excel 导入模板工作表名称不能为空" }
        require(!importEnabled || importColumns.isNotEmpty()) { "Excel 导入字段不能为空" }
        require(!exportEnabled || exportColumns.isNotEmpty()) { "Excel 导出字段不能为空" }
        importColumns.requireValidColumns("导入")
        exportColumns.requireValidColumns("导出")
    }
}

/** 自定义 Excel 导入模板列。 */
data class CrudExcelTemplateColumn(
    val title: String,
    val required: Boolean = false,
    val example: Any? = null,
    val options: List<String> = emptyList(),
)

/** 自定义 Excel 导入模板。 */
data class CrudExcelTemplate(
    val columns: List<CrudExcelTemplateColumn>,
) {
    init {
        require(columns.isNotEmpty()) { "Excel 导入模板列不能为空" }
        require(columns.all { column -> column.title.isNotBlank() }) { "Excel 导入模板列标题不能为空" }
        require(columns.map(CrudExcelTemplateColumn::title).distinct().size == columns.size) {
            "Excel 导入模板列标题不能重复"
        }
    }
}

/** 自定义 Excel 导入的原始数据行。 */
data class CrudExcelRawRow(
    val rowNumber: Int,
    val values: Map<String, String>,
)

/** 为关联字段或复合业务字段提供自定义 Excel 导入。 */
interface CrudExcelImportProvider<E : Any> {
    val entityClass: KClass<E>

    suspend fun template(): CrudExcelTemplate

    suspend fun import(
        rows: List<CrudExcelRawRow>,
        updateSupport: Boolean,
    ): Int
}

private fun List<CrudExcelColumn>.requireValidColumns(direction: String) {
    require(map(CrudExcelColumn::propertyName).distinct().size == size) {
        "Excel ${direction}字段不能重复"
    }
    require(map(CrudExcelColumn::title).distinct().size == size) {
        "Excel ${direction}列标题不能重复"
    }
}

/** 自定义 Excel 导出数据。 */
data class CrudExcelExportData(
    val rows: List<Map<String, Any?>>,
)

internal fun CrudExcelExportData.resolveRows(columns: List<CrudExcelColumn>): List<List<Any?>> {
    val propertyNames = columns.mapTo(linkedSetOf(), CrudExcelColumn::propertyName)
    return rows.mapIndexed { index, row ->
        val missing = propertyNames - row.keys
        val extra = row.keys - propertyNames
        require(missing.isEmpty() && extra.isEmpty()) {
            buildString {
                append("Excel 自定义导出第 ${index + 1} 行字段与元数据不一致")
                if (missing.isNotEmpty()) append("，缺少：${missing.joinToString()}")
                if (extra.isNotEmpty()) append("，多余：${extra.joinToString()}")
            }
        }
        columns.map { column -> row[column.propertyName] }
    }
}

/** 按实体类型提供关联字段或派生字段的 Excel 导出投影。 */
interface CrudExcelExportProvider<E : Any> {
    val entityClass: KClass<E>

    suspend fun load(
        query: CrudPageQuery<E>,
        conditions: Map<String, List<String>>,
    ): CrudExcelExportData
}

/** 待响应的 Excel 文件。 */
data class CrudExcelFile(
    val fileName: String,
    val bytes: ByteArray,
)

/** 低代码 Excel 路由操作。 */
interface CrudExcelOperations {
    val spec: CrudExcelSpec

    suspend fun importTemplate(): CrudExcelFile

    suspend fun export(conditions: Map<String, List<String>>): CrudExcelFile

    suspend fun import(
        bytes: ByteArray,
        updateSupport: Boolean,
    ): Int
}

/** 基于 Jimmer CRUD 的 Excel 导入导出实现。 */
class JimmerCrudExcelOperations<E : Any>(
    private val entityClass: KClass<E>,
    objectMapper: ObjectMapper,
    private val operations: JimmerCrudOperations<E>,
    override val spec: CrudExcelSpec,
    private val importProvider: CrudExcelImportProvider<E>? = null,
    private val exportProvider: CrudExcelExportProvider<E>? = null,
    private val dictionaryProvider: CrudExcelDictionaryProvider? = null,
) : CrudExcelOperations {
    private val codec by lazy { CrudExcelCodec(entityClass, objectMapper, spec) }

    init {
        require(!spec.customExport || exportProvider != null) {
            "Excel 自定义导出提供器不存在: ${entityClass.qualifiedName}"
        }
        require(spec.customExport || exportProvider == null) {
            "Excel 自定义导出未启用: ${entityClass.qualifiedName}"
        }
        require(exportProvider == null || exportProvider.entityClass == entityClass) {
            "Excel 自定义导出提供器实体类型不匹配: ${entityClass.qualifiedName}"
        }
        require(!spec.customImport || importProvider != null) {
            "Excel 自定义导入提供器不存在: ${entityClass.qualifiedName}"
        }
        require(spec.customImport || importProvider == null) {
            "Excel 自定义导入未启用: ${entityClass.qualifiedName}"
        }
        require(importProvider == null || importProvider.entityClass == entityClass) {
            "Excel 自定义导入提供器实体类型不匹配: ${entityClass.qualifiedName}"
        }
    }

    override suspend fun importTemplate(): CrudExcelFile {
        val fileName = spec.templateFileName.toExcelFileName()
        val bytes = importProvider?.template()?.writeWorkbook(
            sheetName = spec.templateSheetName,
            fileName = fileName,
            metadataColumns = spec.importColumns + spec.exportColumns,
        )
            ?: codec.writeTemplate(loadDictionarySnapshot(spec.importColumns))
        return CrudExcelFile(fileName, bytes)
    }

    override suspend fun export(conditions: Map<String, List<String>>): CrudExcelFile {
        val fileName = spec.fileName.toExcelFileName()
        val dictionarySnapshot = loadDictionarySnapshot(spec.importColumns + spec.exportColumns)
        val importSheetColumns = when {
            !spec.importEnabled -> emptyList()
            importProvider != null -> importProvider.template()
                .toImportSheetColumns(spec.importColumns + spec.exportColumns)
            else -> spec.importColumns.toImportSheetColumns(dictionarySnapshot)
        }
        val exportSheetColumns = spec.exportColumns.toExportSheetColumns(importSheetColumns)
        val bytes = exportProvider?.load(operations, conditions)?.let { data ->
            writeExcelWorkbook(
                columns = exportSheetColumns,
                rows = data.resolveRows(spec.exportColumns),
                sheetName = spec.sheetName,
                fileName = fileName,
            )
        } ?: codec.writeEntities(
            operations.page(1, -1, conditions).list,
            dictionarySnapshot,
            importSheetColumns,
        )
        return CrudExcelFile(fileName, bytes)
    }

    override suspend fun import(
        bytes: ByteArray,
        updateSupport: Boolean,
    ): Int {
        importProvider?.let { provider ->
            val template = provider.template()
            return provider.import(readCrudExcelRows(bytes, template), updateSupport)
        }
        val entities = try {
            codec.readEntities(bytes, loadDictionarySnapshot(spec.importColumns))
        } catch (cause: IllegalArgumentException) {
            throw ValidationException(cause.message ?: "Excel 数据格式错误")
        }
        return operations.importRows(entities, updateSupport)
    }

    private suspend fun loadDictionarySnapshot(columns: List<CrudExcelColumn>): CrudExcelDictionarySnapshot {
        val codes = columns
            .mapNotNullTo(linkedSetOf(), CrudExcelColumn::dictionaryCode)
        if (codes.isEmpty() || dictionaryProvider == null) {
            return CrudExcelDictionarySnapshot.EMPTY
        }
        return CrudExcelDictionarySnapshot(dictionaryProvider.findOptions(codes))
    }
}

internal fun CrudExcelTemplate.writeWorkbook(
    sheetName: String,
    fileName: String,
    metadataColumns: List<CrudExcelColumn> = emptyList(),
): ByteArray {
    val exampleRow = columns.map(CrudExcelTemplateColumn::example)
    val rows = if (exampleRow.any { value -> value != null }) listOf(exampleRow) else emptyList()
    return writeExcelWorkbook(
        columns = toImportSheetColumns(metadataColumns),
        rows = rows,
        sheetName = sheetName,
        fileName = fileName,
        exampleRow = rows.isNotEmpty(),
    )
}

/** 按自定义模板读取 Excel 原始行。 */
fun readCrudExcelRows(bytes: ByteArray, template: CrudExcelTemplate): List<CrudExcelRawRow> {
    if (bytes.isEmpty()) {
        throw ValidationException("Excel 文件不能为空")
    }
    return try {
        readValidatedRows(
            content = readExcelSheet(bytes),
            knownTitles = template.columns.mapTo(linkedSetOf(), CrudExcelTemplateColumn::title),
            requiredTitles = template.columns.filter(CrudExcelTemplateColumn::required)
                .mapTo(linkedSetOf(), CrudExcelTemplateColumn::title),
            mismatchMessage = "Excel 表头与当前导入模板不匹配",
        )
    } catch (cause: IllegalArgumentException) {
        throw ValidationException(cause.message ?: "Excel 数据格式错误")
    }
}

internal class CrudExcelCodec<E : Any>(
    private val entityClass: KClass<E>,
    private val objectMapper: ObjectMapper,
    private val spec: CrudExcelSpec,
) {
    private val immutableType = ImmutableType.get(entityClass.java)
    private val importColumns = if (spec.customImport) emptyList() else resolveColumns(spec.importColumns)
    private val exportColumns = if (spec.customExport) emptyList() else resolveColumns(spec.exportColumns)

    private fun resolveColumns(columns: List<CrudExcelColumn>): List<ResolvedCrudExcelColumn> =
        columns.map { column ->
            val property = immutableType.props[column.propertyName]
                ?: throw IllegalArgumentException("Excel 字段不存在: ${entityClass.qualifiedName}.${column.propertyName}")
            require(!property.isAssociation(TargetLevel.ENTITY) && !property.isTransient) {
                "Excel 仅支持直接持久化标量字段: ${entityClass.qualifiedName}.${column.propertyName}"
            }
            ResolvedCrudExcelColumn(column, property)
        }

    fun writeTemplate(dictionarySnapshot: CrudExcelDictionarySnapshot = CrudExcelDictionarySnapshot.EMPTY): ByteArray {
        return writeExcelWorkbook(
            columns = spec.importColumns.toImportSheetColumns(dictionarySnapshot),
            rows = emptyList(),
            sheetName = spec.templateSheetName,
            fileName = spec.templateFileName.toExcelFileName(),
        )
    }

    fun writeEntities(
        entities: List<E>,
        dictionarySnapshot: CrudExcelDictionarySnapshot = CrudExcelDictionarySnapshot.EMPTY,
        importSheetColumns: List<CrudExcelSheetColumn> = spec.importColumns.toImportSheetColumns(dictionarySnapshot),
    ): ByteArray {
        val rows = entities.map { entity ->
            exportColumns.map { column -> entity.readCell(column, dictionarySnapshot) }
        }
        return writeExcelWorkbook(
            columns = spec.exportColumns.toExportSheetColumns(importSheetColumns),
            rows = rows,
            sheetName = spec.sheetName,
            fileName = spec.fileName.toExcelFileName(),
        )
    }

    fun readEntities(
        bytes: ByteArray,
        dictionarySnapshot: CrudExcelDictionarySnapshot = CrudExcelDictionarySnapshot.EMPTY,
    ): List<E> {
        if (bytes.isEmpty()) {
            throw IllegalArgumentException("Excel 文件不能为空")
        }
        val columnsByTitle = importColumns.associateBy { column -> column.metadata.title }
        val rows = readValidatedRows(
            content = readExcelSheet(bytes),
            knownTitles = columnsByTitle.keys,
            requiredTitles = importColumns.filter { column -> column.metadata.required }
                .mapTo(linkedSetOf()) { column -> column.metadata.title },
            mismatchMessage = "Excel 表头与当前实体不匹配",
        )
        return rows.map { row ->
            row.values.mapKeys { (title) -> columnsByTitle.getValue(title) }
                .toEntity(dictionarySnapshot)
        }
    }

    private fun Map<ResolvedCrudExcelColumn, String>.toEntity(
        dictionarySnapshot: CrudExcelDictionarySnapshot,
    ): E {
        val node = objectMapper.createObjectNode()
        forEach { (column, value) -> node.putConverted(column, value, dictionarySnapshot) }
        return objectMapper.treeToValue(node, entityClass.java)
    }

    private fun ObjectNode.putConverted(
        column: ResolvedCrudExcelColumn,
        rawValue: String,
        dictionarySnapshot: CrudExcelDictionarySnapshot,
    ) {
        val property = column.property
        val value = column.metadata.dictionaryCode
            ?.let { code -> dictionarySnapshot.normalize(code, rawValue, column.metadata.title) }
            ?: rawValue.trim()
        when (property.returnClass.toBoxedClass()) {
            Boolean::class.javaObjectType -> put(property.name, value.toExcelBoolean(column.metadata.title))
            Byte::class.javaObjectType -> put(property.name, value.toByte().toInt())
            Short::class.javaObjectType -> put(property.name, value.toShort())
            Int::class.javaObjectType -> put(property.name, value.toInt())
            Long::class.javaObjectType -> put(property.name, value.toLong())
            Float::class.javaObjectType -> put(property.name, value.toFloat())
            Double::class.javaObjectType -> put(property.name, value.toDouble())
            BigDecimal::class.java -> put(property.name, value.toBigDecimal())
            LocalDate::class.java -> put(property.name, LocalDate.parse(value.replace('/', '-')).toString())
            LocalDateTime::class.java -> put(property.name, value.toLocalDateTime().toString())
            LocalTime::class.java -> put(property.name, LocalTime.parse(value).toString())
            else -> put(property.name, value)
        }
    }
}

internal class CrudExcelDictionarySnapshot(
    optionsByCode: Map<String, List<CrudExcelDictionaryOption>>,
) {
    private val optionsByCode = optionsByCode.mapValues { (_, options) ->
        options.filter { option -> option.value.isNotBlank() && option.label.isNotBlank() }
            .distinctBy(CrudExcelDictionaryOption::value)
    }

    fun labels(code: String): List<String> =
        optionsByCode[code].orEmpty().map(CrudExcelDictionaryOption::label).distinct()

    fun findLabel(code: String, value: String): String? =
        optionsByCode[code].orEmpty().firstOrNull { option -> option.value == value }?.label

    fun normalize(code: String, rawValue: String, columnTitle: String): String {
        val value = rawValue.trim()
        val options = optionsByCode[code].orEmpty()
        if (options.any { option -> option.value == value }) {
            return value
        }
        val matches = options.filter { option -> option.label == value }
        if (matches.size > 1) {
            throw IllegalArgumentException("Excel 列 $columnTitle 的字典标签 '$value' 对应多个值")
        }
        return matches.singleOrNull()?.value ?: value
    }

    companion object {
        val EMPTY = CrudExcelDictionarySnapshot(emptyMap())
    }
}

private data class ResolvedCrudExcelColumn(
    val metadata: CrudExcelColumn,
    val property: ImmutableProp,
)

private fun readValidatedRows(
    content: ExcelSheetContent,
    knownTitles: Set<String>,
    requiredTitles: Set<String>,
    mismatchMessage: String,
): List<CrudExcelRawRow> {
    val headers = content.headers.mapValues { (_, value) ->
        value.trim().removePrefix(REQUIRED_HEADER_PREFIX)
    }
    val duplicateHeaders = headers.values.filter(String::isNotEmpty)
        .groupingBy { title -> title }
        .eachCount()
        .filterValues { count -> count > 1 }
        .keys
    require(duplicateHeaders.isEmpty()) {
        "Excel 表头重复：${duplicateHeaders.joinToString()}"
    }
    val titlesByIndex = headers.mapNotNull { (index, title) ->
        title.takeIf(knownTitles::contains)?.let { knownTitle -> index to knownTitle }
    }.toMap()
    require(titlesByIndex.isNotEmpty()) { mismatchMessage }
    val missingHeaders = requiredTitles - headers.values.toSet()
    require(missingHeaders.isEmpty()) {
        "Excel 缺少必填表头：${missingHeaders.joinToString()}"
    }
    return content.rows.mapNotNull { row ->
        val values = row.values.mapNotNull { (index, rawValue) ->
            val value = rawValue.trim().takeIf(String::isNotEmpty) ?: return@mapNotNull null
            titlesByIndex[index]?.let { title -> title to value }
        }.toMap()
        if (values.isEmpty()) {
            return@mapNotNull null
        }
        val missingValues = requiredTitles - values.keys
        require(missingValues.isEmpty()) {
            "Excel 第${row.rowNumber}行必填字段不能为空：${missingValues.joinToString()}"
        }
        CrudExcelRawRow(row.rowNumber, values)
    }
}

private fun Any.readCell(
    column: ResolvedCrudExcelColumn,
    dictionarySnapshot: CrudExcelDictionarySnapshot,
): Any? {
    val property = column.property
    if (!ImmutableObjects.isLoaded(this, property)) {
        return null
    }
    val value = ImmutableObjects.get(this, property)
    val dictionaryCode = column.metadata.dictionaryCode
    if (dictionaryCode != null && value != null) {
        return dictionarySnapshot.findLabel(dictionaryCode, value.toString()) ?: value
    }
    return when (value) {
        is Long -> value.toString()
        is BigDecimal -> value.toPlainString()
        is LocalDateTime -> value.format(EXCEL_DATE_TIME_FORMATTER)
        is Enum<*> -> value.name
        else -> value
    }
}

private fun Class<*>.toBoxedClass(): Class<*> = when (this) {
    Boolean::class.javaPrimitiveType -> Boolean::class.javaObjectType
    Byte::class.javaPrimitiveType -> Byte::class.javaObjectType
    Short::class.javaPrimitiveType -> Short::class.javaObjectType
    Int::class.javaPrimitiveType -> Int::class.javaObjectType
    Long::class.javaPrimitiveType -> Long::class.javaObjectType
    Float::class.javaPrimitiveType -> Float::class.javaObjectType
    Double::class.javaPrimitiveType -> Double::class.javaObjectType
    else -> this
}

private fun String.toExcelBoolean(title: String): Boolean = when (lowercase()) {
    "true", "1" -> true
    "false", "0" -> false
    else -> throw IllegalArgumentException("Excel 列 $title 必须是 true、false、1 或 0")
}

private fun String.toLocalDateTime(): LocalDateTime =
    runCatching { LocalDateTime.parse(this, EXCEL_DATE_TIME_FORMATTER) }
        .recoverCatching { LocalDateTime.parse(this) }
        .getOrThrow()

private fun String.toExcelFileName(): String {
    val normalized = trim().ifBlank { "download.xlsx" }
    return when {
        normalized.endsWith(".xlsx", ignoreCase = true) -> normalized
        normalized.endsWith(".xls", ignoreCase = true) -> normalized
        else -> "$normalized.xlsx"
    }
}

internal const val REQUIRED_HEADER_PREFIX = "*"
private val EXCEL_DATE_TIME_FORMATTER: DateTimeFormatter = DateTimeFormatter.ofPattern("yyyy-MM-dd HH:mm:ss")
