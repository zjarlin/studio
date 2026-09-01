package site.addzero.platform.persistence.model

import org.babyfish.jimmer.sql.Column
import org.babyfish.jimmer.sql.MappedSuperclass

/** 命名空间隔离能力。字典翻译由宿主的字段元数据配置。 */
@MappedSuperclass
interface BaseNamespace {
    @Column(name = "namespace")
    val namespace: String?
}
