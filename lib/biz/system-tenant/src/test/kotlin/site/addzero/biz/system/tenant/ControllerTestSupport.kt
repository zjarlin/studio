package site.addzero.biz.system.tenant

import site.addzero.biz.system.tenant.generated.entity.Tenant
import site.addzero.biz.system.tenant.generated.service.TenantService
import site.addzero.platform.core.PageResult

internal class TestTenantService : TenantService {
    override val contract = runtimeModelContract("tenant")
    override val entityClass = Tenant::class
    var pageNo: Int? = null
    var pageSize: Int? = null

    override suspend fun create(entity: Tenant): Tenant = entity

    override suspend fun upsert(entity: Tenant): Tenant = entity

    override suspend fun update(entity: Tenant): Int = 1

    override suspend fun delete(id: Long): Boolean = true

    override suspend fun deleteList(ids: List<Long>): Boolean = true

    override suspend fun findById(id: Long): Tenant? = null

    override suspend fun page(
        pageNo: Int,
        pageSize: Int,
        conditions: Map<String, List<String>>,
    ): PageResult<Tenant> {
        this.pageNo = pageNo
        this.pageSize = pageSize
        return PageResult(emptyList(), 0)
    }

    override suspend fun simpleList(conditions: Map<String, List<String>>): List<Tenant> = emptyList()

    override suspend fun listByCondition(condition: Tenant?): List<Tenant> = emptyList()
}
