package site.addzero.biz.system.oauth2

import kotlin.test.Test
import kotlin.test.assertContains
import kotlin.test.assertNotNull

class OAuth2ClientLogoMigrationResourceTest {
    @Test
    fun `insecure seeded client logo urls are cleared for https hosts`() {
        val sql = assertNotNull(javaClass.classLoader.getResource(INSECURE_LOGO_MIGRATION)).readText()

        // logo 列非空，因此清空为无图标而不是 NULL；相对路径与 https 地址必须保留。
        assertContains(sql, "UPDATE \"system_oauth2_client\"")
        assertContains(sql, "\"logo\" = ''")
        assertContains(sql, "'^[[:space:]]*http://'")
    }
}

private const val INSECURE_LOGO_MIGRATION =
    "db/migration/V20261007_120100__drop_insecure_oauth2_client_logo_urls.sql"
