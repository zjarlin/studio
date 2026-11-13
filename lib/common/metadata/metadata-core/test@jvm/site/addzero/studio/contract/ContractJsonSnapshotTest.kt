package site.addzero.studio.contract

import kotlinx.serialization.encodeToString
import kotlinx.serialization.json.Json
import kotlin.test.Test
import kotlin.test.assertEquals

class ContractJsonSnapshotTest {
    private val json = Json {
        encodeDefaults = true
        explicitNulls = true
    }

    @Test
    fun `公共包络与分页字段保持稳定`() {
        assertEquals(
            """{"code":403,"msg":"Forbidden","data":null}""",
            json.encodeToString(CommonResult<String>(403, "Forbidden")),
        )
        assertEquals(
            """{"rows":["a"],"totalRowCount":1,"totalPageCount":1}""",
            json.encodeToString(PageResult(listOf("a"), 1, 1)),
        )
    }
}
