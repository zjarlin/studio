package site.addzero.platform.web

import kotlin.test.Test
import kotlin.test.assertFalse
import kotlin.test.assertTrue

class RestPermissionTest {
    @Test
    fun `single segment wildcard grants only the matching nested operation`() {
        val permission = "POST:/console/api/reports/*/publication"

        assertTrue(
            RestPermission.of("POST", "/console/api/reports/sales/publication")
                .isGrantedBy(permission),
        )
        assertFalse(RestPermission.of("POST", "/console/api/reports").isGrantedBy(permission))
        assertFalse(RestPermission.of("POST", "/console/api/reports/sales").isGrantedBy(permission))
        assertFalse(
            RestPermission.of("POST", "/console/api/reports/sales/draft/publication")
                .isGrantedBy(permission),
        )
        assertFalse(
            RestPermission.of("DELETE", "/console/api/reports/sales/publication")
                .isGrantedBy(permission),
        )
    }
}
