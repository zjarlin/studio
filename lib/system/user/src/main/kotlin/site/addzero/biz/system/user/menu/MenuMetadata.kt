package site.addzero.biz.system.user.menu

import org.babyfish.jimmer.sql.Column
import org.babyfish.jimmer.sql.Entity
import org.babyfish.jimmer.sql.Id
import org.babyfish.jimmer.sql.Table

/** 菜单源码默认值、人工覆盖及上次生效值；业务菜单和角色授权继续复用原有实体。 */
@Entity
@Table(name = "system_menu_metadata")
interface MenuMetadata {
    @Id
    val id: String
    val application: String
    // 菜单被删除后仍保留身份，用标量 ID 表达墓碑，避免加载不存在的关联对象。
    @Column(name = "menu_id")
    val menuId: Long
    val defaults: String
    val overrides: String
    val applied: String
    val active: Boolean
}
