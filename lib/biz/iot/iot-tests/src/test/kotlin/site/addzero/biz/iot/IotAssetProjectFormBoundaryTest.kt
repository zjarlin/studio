package site.addzero.biz.iot

import java.nio.file.Path
import kotlin.io.path.readText
import kotlin.test.Test
import kotlin.test.assertContains
import kotlin.test.assertFalse

/**
 * 资产所属项目由右上角全局项目上下文唯一决定。
 *
 * 表单不得再暴露项目选择，否则会与上下文形成第二真相来源并触发“与当前项目不一致”的提交拦截。
 */
class IotAssetProjectFormBoundaryTest {
    @Test
    fun `产品和设备表单不再暴露项目选择`() {
        val sql = Path.of(MIGRATION_PATH).readText()

        assertContains(sql, "model_code IN ('iotDevice', 'iotProduct')")
        assertContains(sql, "relation_code = 'project'")
        assertContains(sql, "form_visible = false")
        assertContains(sql, "create_writable = false")
        assertContains(sql, "update_writable = false")
    }

    @Test
    fun `设备表单必填项不再包含项目`() {
        val sql = Path.of(MIGRATION_PATH).readText()

        assertContains(sql, "'[\"name\",\"deviceKey\"]'::JSONB")
        assertFalse(sql.contains("projectId\"'::JSONB"), "设备必填项不应再包含项目字段")
    }

    @Test
    fun `请求拦截器不再伪造或校验项目字段`() {
        val interceptor = Path.of(INTERCEPTOR_PATH).readText()

        assertFalse(
            interceptor.contains("资产所属项目与当前项目不一致"),
            "拦截器不应再因为表单项目字段与上下文不一致而拦截提交",
        )
        assertFalse(
            interceptor.contains("查询项目与当前项目不一致"),
            "拦截器不应再因为查询参数与上下文不一致而拦截请求",
        )
        assertContains(interceptor, "request.headers['project-id'] = projectId")
    }
}

private const val MIGRATION_PATH =
    "../iot-contracts/src/main/lowcode-metadata/db/studio/migration/V20261014_100000__hide_project_in_asset_forms.sql"
private const val INTERCEPTOR_PATH =
    "../../../../packages/common/ui-kit/src/http/service.ts"
