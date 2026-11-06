package site.addzero.biz.system.user.menu

import org.babyfish.jimmer.sql.Entity
import org.babyfish.jimmer.sql.ForeignKeyType
import org.babyfish.jimmer.sql.Id
import org.babyfish.jimmer.sql.JoinColumn
import org.babyfish.jimmer.sql.ManyToOne
import org.babyfish.jimmer.sql.Table
import site.addzero.biz.system.user.generated.entity.SystemMenu

/** 菜单源码默认值、人工覆盖及上次生效值；业务菜单和角色授权继续复用原有实体。 */
@Entity
@Table(name = "system_menu_metadata")
interface MenuMetadata {
    @Id
    val id: String
    val application: String
    @ManyToOne
    @JoinColumn(name = "menu_id", foreignKeyType = ForeignKeyType.FAKE)
    val menu: SystemMenu
    val defaults: String
    val overrides: String
    val applied: String
    val active: Boolean
}
