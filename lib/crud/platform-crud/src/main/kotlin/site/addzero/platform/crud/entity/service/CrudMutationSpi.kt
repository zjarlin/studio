package site.addzero.platform.crud.entity.service

import kotlin.reflect.KClass

/** 为指定实体扩展低代码 CRUD 写操作。 */
interface CrudMutationSpi<E : Any> {
    val entityClass: KClass<E>

    /** 在审计字段补齐后、校验和持久化前规范化新增实体。 */
    fun prepareCreate(entity: E): E = entity

    fun beforeCreate(entity: E) = Unit

    fun afterCreate(entity: E) = Unit

    fun beforeUpsert(entity: E) = Unit

    /** 在审计字段补齐后、校验和持久化前规范化保存实体。 */
    fun prepareUpsert(entity: E): E = entity

    fun afterUpsert(entity: E) = Unit

    fun beforeUpdate(entity: E) = Unit

    /** 在审计字段补齐后、校验和持久化前规范化修改实体。 */
    fun prepareUpdate(entity: E): E = entity

    fun afterUpdate(entity: E) = Unit

    fun beforeDelete(ids: List<Long>) = Unit

    fun afterDelete(ids: List<Long>) = Unit
}
