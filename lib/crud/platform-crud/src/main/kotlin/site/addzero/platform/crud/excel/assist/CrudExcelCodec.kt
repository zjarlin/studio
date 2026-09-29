package site.addzero.platform.crud.excel.assist

import org.babyfish.jimmer.ImmutableObjects
import org.babyfish.jimmer.meta.ImmutableType
import org.babyfish.jimmer.meta.TargetLevel
import site.addzero.platform.crud.excel.adapter.writeExcelWorkbook
import site.addzero.platform.crud.excel.model.CrudExcelColumn
import site.addzero.platform.crud.excel.model.CrudExcelSheetColumn
import site.addzero.platform.crud.excel.model.CrudExcelSpec
import site.addzero.platform.crud.excel.model.ResolvedCrudExcelColumn
import tools.jackson.databind.ObjectMapper
import tools.jackson.databind.node.ObjectNode
import java.math.BigDecimal
import java.time.LocalDate
import java.time.LocalDateTime
import java.time.LocalTime
import java.time.format.DateTimeFormatter
import kotlin.reflect.KClass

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

    fun writeTemplate(dictionarySnapshot: CrudExcelDictionarySnapshot = CrudExcelDictionarySnapshot.EMPTY): ByteArray =
        writeExcelWorkbook(
            columns = spec.importColumns.toImportSheetColumns(dictionarySnapshot),
            rows = emptyList(),
            sheetName = spec.templateSheetName,
            fileName = spec.templateFileName.toExcelFileName(),
        )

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
            content = site.addzero.platform.crud.excel.adapter.readExcelSheet(bytes),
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

    private fun Map<ResolvedCrudExcelColumn, String>.toEntity(dictionarySnapshot: CrudExcelDictionarySnapshot): E {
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

internal fun String.toExcelFileName(): String {
    val normalized = trim().ifBlank { "download.xlsx" }
    return when {
        normalized.endsWith(".xlsx", ignoreCase = true) -> normalized
        normalized.endsWith(".xls", ignoreCase = true) -> normalized
        else -> "$normalized.xlsx"
    }
}

private val EXCEL_DATE_TIME_FORMATTER: DateTimeFormatter = DateTimeFormatter.ofPattern("yyyy-MM-dd HH:mm:ss")
