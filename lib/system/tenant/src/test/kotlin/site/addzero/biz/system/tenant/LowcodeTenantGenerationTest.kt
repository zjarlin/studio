package site.addzero.biz.system.tenant


import site.addzero.biz.system.tenant.generated.entity.*
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test
import site.addzero.platform.lowcode.createResponseFetcher

class LowcodeTenantGenerationTest {
    @Test
    fun `generates tenant and package CRUD from models`() {
        val tenant = runtimeModelContract("tenant")
        val tenantPackage = runtimeModelContract("tenantPackage")

        assertEquals("/system/tenant", tenant.path)
        assertEquals("租户", tenant.modelName)
        assertEquals(
            "租户实体。\n\n用于多租户系统中标识和管理不同租户的基本信息、联系方式、状态和配额。",
            tenant.modelDescription,
        )
        assertEquals(
            "租户可创建的账号数量上限，为空表示不限制账号数量。",
            tenant.properties.single { property -> property.name == "accountCount" }.description,
        )
        assertEquals(
            "联系人手机号。",
            tenant.properties.single { property -> property.name == "contactMobile" }.description,
        )
        assertEquals(
            "租户名称。",
            tenant.queryFields.single { field -> field.parameterName == "name" }.description,
        )
        assertEquals("/system/tenant-package", tenantPackage.path)
        assertTrue("CREATE" in tenant.enabledOperations)
        assertTrue("UPDATE" in tenant.enabledOperations)
        assertTrue("PAGE" in tenant.enabledOperations)
        assertTrue("SIMPLE_LIST" in tenantPackage.enabledOperations)
        assertTrue("tenantPackage.*" in tenant.fetchPaths)
        assertEquals(listOf("contactUser.password"), tenant.excludePaths)
        assertTrue("contactUser" in tenant.createResponseFetcher(Tenant::class).toString())
    }
}
