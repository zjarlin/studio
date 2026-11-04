package site.addzero.platform.crud

import org.babyfish.jimmer.sql.Entity
import org.babyfish.jimmer.sql.Id
import org.babyfish.jimmer.sql.JoinColumn
import org.babyfish.jimmer.sql.JoinTable
import org.babyfish.jimmer.sql.ManyToOne

/**
 * 通过中间表关联的 `@ManyToOne`：外键不在本表，而在 `linked_record_owner`。
 *
 * IoT 设备的「所属产品」就是这种形状（`iot_device_product_link`），产品编号过滤必须
 * 在这种关联上可用，否则「左产品、右设备」无法收窄右表。
 */
@Entity
interface LinkedQueryRecord {
    @Id
    val id: Long

    @ManyToOne
    @JoinTable(
        name = "linked_record_owner",
        joinColumnName = "record_id",
        inverseJoinColumnName = "owner_id",
    )
    val owner: AssociationQueryCategory?

    /** 本表直连外键的对照项，用来比较两种关联的 SQL 形状。 */
    @ManyToOne
    @JoinColumn(name = "primary_owner_id")
    val primaryOwner: AssociationQueryCategory?
}
