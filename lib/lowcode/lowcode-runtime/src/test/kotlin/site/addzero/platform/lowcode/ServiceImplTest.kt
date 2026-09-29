package site.addzero.platform.lowcode

import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test
import site.addzero.platform.crud.entity.service.CrudService as CrudService

class ServiceImplTest {
    @Test
    fun `ServiceImpl 使用空构造并从泛型继承链解析实体类型`() {
        val parameters = ServiceImpl::class.constructors.single().parameters

        assertTrue(parameters.isEmpty())
        assertEquals(ExampleEntity::class, ExampleEntityServiceImpl().entityClass)
        assertEquals(ExampleEntity::class, ExampleEntityExcelServiceImpl().entityClass)
        assertTrue(ServiceImpl::class.supertypes.any { type -> type.classifier == IService::class })
        assertTrue(CrudService::class.java.isAssignableFrom(IService::class.java))
        assertTrue(IService::class.java.isAssignableFrom(IExcelService::class.java))
        assertTrue(CrudService::class.java.isAssignableFrom(IExcelService::class.java))
        assertTrue(IExcelService::class.java.isAssignableFrom(ExcelServiceImpl::class.java))
    }

    @Test
    fun `运行时契约使用稳定元数据键`() {
        assertEquals("MODEL:iotFaultAlarm", modelContractKey("iotFaultAlarm"))
        assertEquals("CONTRACT:iotFaultAlarmStats", apiContractKey("iotFaultAlarmStats"))
    }

    @Test
    fun `Excel Service 上下文由低代码元数据确定`() {
        val column = LowcodeSchemaProperty(
            name = "code",
            type = "string",
            required = true,
            description = "业务编码。\n用于导入匹配。",
            dictionaryCode = "business_code",
        )
        val spec = LowcodeExcelContract(
            importEnabled = true,
            exportEnabled = true,
            fileName = "business.xlsx",
            templateFileName = "business-template.xlsx",
            sheetName = "export-data",
            templateSheetName = "import-data",
            importColumns = listOf(column),
            exportColumns = listOf(column),
            customImport = true,
            customExport = true,
        ).toCrudExcelSpec()

        assertEquals("business.xlsx", spec.fileName)
        assertEquals("business-template.xlsx", spec.templateFileName)
        assertEquals("export-data", spec.sheetName)
        assertEquals("import-data", spec.templateSheetName)
        assertEquals("业务编码", spec.importColumns.single().title)
        assertEquals("业务编码。\n用于导入匹配。", spec.importColumns.single().description)
        assertEquals("business_code", spec.exportColumns.single().dictionaryCode)
        assertTrue(spec.customImport)
        assertTrue(spec.customExport)
    }

    @Test
    fun `CRUD 与 Excel Controller 是可独立组合的同级能力`() {
        assertTrue(LowcodeEntityController::class.java.isAssignableFrom(CrudController::class.java))
        assertTrue(LowcodeEntityController::class.java.isAssignableFrom(ExcelController::class.java))
        assertFalse(CrudController::class.java.isAssignableFrom(ExcelController::class.java))
        assertFalse(ExcelController::class.java.isAssignableFrom(CrudController::class.java))
    }

}

private data class ExampleEntity(
    val id: Long,
)

private class ExampleEntityServiceImpl : ServiceImpl<ExampleEntity>()

private class ExampleEntityExcelServiceImpl : ExcelServiceImpl<ExampleEntity>()
