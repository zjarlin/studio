package site.addzero.biz.system.user


import site.addzero.biz.system.user.generated.entity.*
import site.addzero.biz.system.user.generated.dto.RolePageQuery
import kotlinx.coroutines.runBlocking
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Test
import site.addzero.platform.core.PageResult
import site.addzero.platform.crud.CrudExcelDictionaryOption
import site.addzero.platform.crud.CrudExcelDictionaryProvider
import site.addzero.platform.crud.CrudPageQuery
import java.time.LocalDateTime

class SystemRoleExcelExportProviderTest {
    @Test
    fun `exports legacy role columns and query conditions`() = runBlocking {
        val role = SystemRole {
            code = "operator"
            sort = 10
            name = "运维人员"
            status = 1
            type = 2
            dataScope = 3
        }
        val dictionaryProvider = RecordingExcelDictionaryProvider()
        val provider = SystemRoleExcelExportProvider(dictionaryProvider)
        lateinit var query: RolePageQuery

        val data = provider.load(
            query = CrudPageQuery { _, _, conditions ->
                query = RolePageQuery(
                    name = conditions["name"]?.firstOrNull(),
                    code = conditions["code"]?.firstOrNull(),
                    status = conditions["status"]?.firstOrNull()?.toIntOrNull(),
                    createTimeStart = LocalDateTime.of(2026, 7, 1, 0, 0),
                    createTimeEnd = LocalDateTime.of(2026, 7, 30, 23, 59, 59),
                    pageNo = 1,
                    pageSize = -1,
                )
                PageResult(listOf(role), 1)
            },
            conditions = mapOf(
                "name" to listOf("运维"),
                "code" to listOf("operator"),
                "status" to listOf("1"),
                "createTime[]" to listOf("2026-07-01 00:00:00", "2026-07-30 23:59:59"),
            ),
        )

        assertEquals(
            mapOf(
                "code" to "operator",
                "sort" to 10,
                "name" to "运维人员",
                "status" to "开启",
                "type" to 2,
                "dataScope" to 3,
            ),
            data.rows.single(),
        )
        assertEquals("运维", query.name)
        assertEquals("operator", query.code)
        assertEquals(1, query.status)
        assertEquals(LocalDateTime.of(2026, 7, 1, 0, 0), query.createTimeStart)
        assertEquals(LocalDateTime.of(2026, 7, 30, 23, 59, 59), query.createTimeEnd)
        assertEquals(-1, query.pageSize)
        assertEquals(setOf("common_status"), dictionaryProvider.codes)
    }
}

private class RecordingExcelDictionaryProvider : CrudExcelDictionaryProvider {
    var codes: Set<String> = emptySet()

    override suspend fun findOptions(codes: Set<String>): Map<String, List<CrudExcelDictionaryOption>> {
        this.codes = codes
        return mapOf(
            "common_status" to listOf(
                CrudExcelDictionaryOption("0", "关闭"),
                CrudExcelDictionaryOption("1", "开启"),
            ),
        )
    }
}
