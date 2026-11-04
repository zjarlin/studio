package site.addzero.platform.persistence.model

import org.babyfish.jimmer.sql.MappedSuperclass

/** 默认实体基础模型，只组合与宿主身份体系无关的主键和时间能力。 */
@MappedSuperclass
interface BaseEntity : BaseSnowflakeId, BaseDateTime
