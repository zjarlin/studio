package site.addzero.biz.system.tenant

import java.nio.file.Path
import kotlin.io.path.readText
import kotlin.test.Test
import kotlin.test.assertContains

class TenantMetadataMigrationTest {
    @Test
    fun `租户元数据提供中文模型字段和查询说明`() {
        val sql = Path.of(MIGRATION_PATH).readText()

        assertContains(sql, "'租户'")
        assertContains(sql, "用于多租户系统中标识和管理不同租户的基本信息、联系方式、状态和配额。")
        assertContains(sql, "('accountCount', '账号数量上限', '租户可创建的账号数量上限，为空表示不限制账号数量。')")
        assertContains(sql, "('contactMobile', '联系人手机号', '联系人手机号。')")
        assertContains(sql, "('contactName', '联系人姓名', '联系人姓名。')")
        assertContains(sql, "('expireTime', '租户过期时间', '租户服务的到期时间，为空表示永久有效。')")
        assertContains(sql, "('name', '租户名称', '租户名称。')")
        assertContains(sql, "('status', '租户状态', '租户状态。')")
        assertContains(sql, "('websites', '绑定网站域名', '租户绑定的网站域名列表。')")
        assertContains(sql, "('contactUserId', '联系人用户编号')")
        assertContains(sql, "('tenantPackageId', '租户套餐编号')")
    }
}

private const val MIGRATION_PATH =
    "src/main/lowcode-metadata/db/migration/V20260818_194000__localize_tenant_metadata.sql"
