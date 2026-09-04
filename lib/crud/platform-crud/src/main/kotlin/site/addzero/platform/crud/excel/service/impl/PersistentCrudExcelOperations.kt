package site.addzero.platform.crud.excel.service.impl

import site.addzero.platform.crud.entity.service.impl.PersistentCrudOperations
import site.addzero.platform.crud.excel.assist.CrudExcelCodec
import site.addzero.platform.crud.excel.assist.CrudExcelDictionarySnapshot
import site.addzero.platform.crud.excel.assist.readCrudExcelRows
import site.addzero.platform.crud.excel.assist.resolveRows
import site.addzero.platform.crud.excel.assist.toExportSheetColumns
import site.addzero.platform.crud.excel.assist.toImportSheetColumns
import site.addzero.platform.crud.excel.assist.toExcelFileName
import site.addzero.platform.crud.excel.assist.writeWorkbook
import site.addzero.platform.crud.excel.adapter.writeExcelWorkbook
import site.addzero.platform.crud.excel.model.CrudExcelColumn
import site.addzero.platform.crud.excel.model.CrudExcelFile
import site.addzero.platform.crud.excel.model.CrudExcelSpec
import site.addzero.platform.crud.excel.service.CrudExcelDictionarySpi
import site.addzero.platform.crud.excel.service.CrudExcelExportSpi
import site.addzero.platform.crud.excel.service.CrudExcelImportSpi
import site.addzero.platform.crud.excel.service.CrudExcelOperations
import site.addzero.platform.core.ValidationException
import tools.jackson.databind.ObjectMapper
import kotlin.reflect.KClass

/** 基于持久化 CRUD 的 Excel 导入导出实现。 */
class PersistentCrudExcelOperations<E : Any>(
    private val entityClass: KClass<E>,
    objectMapper: ObjectMapper,
    private val operations: PersistentCrudOperations<E>,
    override val spec: CrudExcelSpec,
    private val importSpi: CrudExcelImportSpi<E>? = null,
    private val exportSpi: CrudExcelExportSpi<E>? = null,
    private val dictionarySpi: CrudExcelDictionarySpi? = null,
) : CrudExcelOperations {
    private val codec by lazy { CrudExcelCodec(entityClass, objectMapper, spec) }

    init {
        require(!spec.customExport || exportSpi != null) {
            "Excel 自定义导出提供器不存在: ${entityClass.qualifiedName}"
        }
        require(spec.customExport || exportSpi == null) {
            "Excel 自定义导出未启用: ${entityClass.qualifiedName}"
        }
        require(exportSpi == null || exportSpi.entityClass == entityClass) {
            "Excel 自定义导出提供器实体类型不匹配: ${entityClass.qualifiedName}"
        }
        require(!spec.customImport || importSpi != null) {
            "Excel 自定义导入提供器不存在: ${entityClass.qualifiedName}"
        }
        require(spec.customImport || importSpi == null) {
            "Excel 自定义导入未启用: ${entityClass.qualifiedName}"
        }
        require(importSpi == null || importSpi.entityClass == entityClass) {
            "Excel 自定义导入提供器实体类型不匹配: ${entityClass.qualifiedName}"
        }
    }

    override suspend fun importTemplate(): CrudExcelFile {
        val fileName = spec.templateFileName.toExcelFileName()
        val bytes = importSpi?.template()?.writeWorkbook(
            sheetName = spec.templateSheetName,
            fileName = fileName,
            metadataColumns = spec.importColumns + spec.exportColumns,
        ) ?: codec.writeTemplate(loadDictionarySnapshot(spec.importColumns))
        return CrudExcelFile(fileName, bytes)
    }

    override suspend fun export(conditions: Map<String, List<String>>): CrudExcelFile {
        val fileName = spec.fileName.toExcelFileName()
        val dictionarySnapshot = loadDictionarySnapshot(spec.importColumns + spec.exportColumns)
        val importSheetColumns = when {
            !spec.importEnabled -> emptyList()
            importSpi != null -> importSpi.template()
                .toImportSheetColumns(spec.importColumns + spec.exportColumns)
            else -> spec.importColumns.toImportSheetColumns(dictionarySnapshot)
        }
        val exportSheetColumns = spec.exportColumns.toExportSheetColumns(importSheetColumns)
        val bytes = exportSpi?.load(operations, conditions)?.let { data ->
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

    override suspend fun import(bytes: ByteArray, updateSupport: Boolean): Int {
        importSpi?.let { spi ->
            val template = spi.template()
            return spi.import(readCrudExcelRows(bytes, template), updateSupport)
        }
        val entities = try {
            codec.readEntities(bytes, loadDictionarySnapshot(spec.importColumns))
        } catch (cause: IllegalArgumentException) {
            throw ValidationException(cause.message ?: "Excel 数据格式错误")
        }
        return operations.importRows(entities, updateSupport)
    }

    private suspend fun loadDictionarySnapshot(columns: List<CrudExcelColumn>): CrudExcelDictionarySnapshot {
        val codes = columns.mapNotNullTo(linkedSetOf(), CrudExcelColumn::dictionaryCode)
        if (codes.isEmpty() || dictionarySpi == null) {
            return CrudExcelDictionarySnapshot.EMPTY
        }
        return CrudExcelDictionarySnapshot(dictionarySpi.findOptions(codes))
    }
}
