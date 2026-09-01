package site.addzero.platform.persistence

import org.babyfish.jimmer.sql.kt.ast.expression.eq
import org.babyfish.jimmer.sql.kt.filter.KAssociationIntegrityAssuranceFilter
import org.babyfish.jimmer.sql.kt.filter.KFilterArgs
import org.babyfish.jimmer.sql.kt.filter.KShardingFilter
import site.addzero.platform.core.CallContextProvider
import site.addzero.platform.persistence.model.BaseTenant
import site.addzero.platform.persistence.model.tenantId

/** 按当前调用的数据访问租户统一隔离查询。 */
internal class TenantFilter(
    private val callContextProvider: CallContextProvider,
) : KShardingFilter<BaseTenant>, KAssociationIntegrityAssuranceFilter<BaseTenant> {
    override fun filter(args: KFilterArgs<BaseTenant>) {
        val tenantId = callContextProvider.current.visitTenantId ?: return
        args.where(args.table.tenantId eq tenantId)
    }
}
