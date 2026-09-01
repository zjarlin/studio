package site.addzero.platform.persistence.model

import org.babyfish.jimmer.sql.MappedSuperclass

/** 创建与更新时间能力。 */
@MappedSuperclass
interface BaseDateTime : BaseCreateTime, BaseUpdateTime
