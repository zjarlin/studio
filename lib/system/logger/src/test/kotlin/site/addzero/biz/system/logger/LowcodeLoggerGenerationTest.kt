package site.addzero.biz.system.logger

import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test
import site.addzero.biz.system.logger.generated.entity.ApiAccessLog
import site.addzero.biz.system.logger.generated.entity.ApiErrorLog
import site.addzero.biz.system.logger.generated.entity.LoginLog
import site.addzero.biz.system.logger.generated.entity.OperateLog
import site.addzero.platform.persistence.model.BaseDeleted

class LowcodeLoggerGenerationTest {
    @Test
    fun `日志实体继承逻辑删除能力`() {
        val entityTypes = listOf(
            ApiAccessLog::class.java,
            ApiErrorLog::class.java,
            LoginLog::class.java,
            OperateLog::class.java,
        )

        assertTrue(entityTypes.all(BaseDeleted::class.java::isAssignableFrom))
        assertFalse(entityTypes.any { type -> type.declaredMethods.any { method -> method.name == "getDeleted" } })
    }

    @Test
    fun `generates four logger CRUD contracts`() {
        val contracts = listOf(
            runtimeModelContract("apiAccessLog"),
            runtimeModelContract("apiErrorLog"),
            runtimeModelContract("loginLog"),
            runtimeModelContract("operateLog"),
        )
        val paths = contracts.map { contract -> contract.path }.toSet()

        assertEquals(
            setOf(
                "/infra/api-access-log",
                "/infra/api-error-log",
                "/system/login-log",
                "/system/operate-log",
            ),
            paths,
        )
        contracts.forEach { contract ->
            val excel = checkNotNull(contract.excel)
            assertTrue(excel.importEnabled)
            assertTrue(excel.exportEnabled)
            assertTrue(excel.fileName.endsWith(".xls"))
            assertTrue(excel.templateFileName.endsWith(".xls"))
            assertTrue(excel.importColumns.isNotEmpty())
            assertTrue(excel.exportColumns.isNotEmpty())
        }
    }

    @Test
    fun `keeps status switch and response association metadata`() {
        val loginContract = runtimeModelContract("loginLog")
        val status = loginContract.queryFields.single { field -> field.parameterName == "status" }

        assertEquals("登录日志。", loginContract.modelDescription)
        assertEquals("result", status.propertyName)
        assertEquals("STATE_SWITCH", status.operator)
        assertEquals(setOf("true", "false"), status.stateCases.map { state -> state.parameterValue }.toSet())
        assertTrue(loginContract.properties.any { property -> property.name == "user" })
        assertEquals(
            "链路追踪编号。",
            checkNotNull(loginContract.excel).exportColumns.single { column -> column.name == "traceId" }.description,
        )
        assertEquals("登录日志.xls", checkNotNull(loginContract.excel).fileName)
        assertEquals("登录日志", checkNotNull(loginContract.excel).sheetName)

        val errorContract = runtimeModelContract("apiErrorLog")
        assertTrue(errorContract.properties.any { property -> property.name == "processUser" })
        assertTrue(errorContract.queryFields.any { field -> field.parameterName == "processStatus" })
        assertEquals(
            "异常名。",
            checkNotNull(errorContract.excel).exportColumns.single { column -> column.name == "exceptionName" }.description,
        )
    }
}
