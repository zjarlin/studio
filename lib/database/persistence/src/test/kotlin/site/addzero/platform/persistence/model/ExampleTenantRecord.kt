package site.addzero.platform.persistence.model

import org.babyfish.jimmer.sql.Entity
import org.babyfish.jimmer.sql.Table

/** 验证租户基模型过滤行为的实体。 */
@Entity
@Table(name = "example_tenant_record")
interface ExampleTenantRecord : BaseEntity, BaseTenant
