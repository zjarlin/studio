package site.addzero.biz.system.user.menu

import org.babyfish.jimmer.ImmutableObjects
import org.babyfish.jimmer.sql.ast.mutation.SaveMode
import org.babyfish.jimmer.sql.fetcher.impl.FetcherImpl
import org.babyfish.jimmer.sql.kt.KSqlClient
import org.babyfish.jimmer.sql.kt.ast.expression.eq
import org.koin.core.annotation.Single
import site.addzero.biz.system.user.generated.entity.SystemMenu
import site.addzero.platform.crud.entity.service.CrudMutationSpi
import tools.jackson.core.type.TypeReference
import tools.jackson.databind.ObjectMapper

/** 人工提交的字段立即成为覆盖值，即使与源码默认值相同；沿用 CRUD 的事务与权限校验。 */
@Single
class MenuOverrides(
    private val sqlClient: KSqlClient,
    private val mapper: ObjectMapper,
) : CrudMutationSpi<SystemMenu> {
    override val entityClass = SystemMenu::class

    override fun afterUpdate(entity: SystemMenu) = record(entity)
    override fun afterUpsert(entity: SystemMenu) = record(entity)

    fun record(entity: SystemMenu) {
        val states = sqlClient.createQuery(MenuMetadata::class) {
            where(table.menuId eq entity.id)
            select(table.fetch(FetcherImpl(MenuMetadata::class.java).allScalarFields()))
        }.execute()
        if (states.isEmpty()) {
            return
        }
        val current = sqlClient.findById(
            FetcherImpl(SystemMenu::class.java).allScalarFields().add("parent"), entity.id,
        ) ?: return
        val submitted = current.values().filterKeys { key ->
            val property = if (key == "parentId") "parent" else key
            key !in setOf("component", "componentName") && ImmutableObjects.isLoaded(entity, property)
        }
        for (state in states) {
            val previous = mapper.readValue(state.overrides, STRING_MAP)
            val overrides = previous + submitted
            val updated = MenuMetadata {
                id = state.id
                this.overrides = mapper.writeValueAsString(overrides)
                applied = mapper.writeValueAsString(current.values())
            }
            sqlClient.save(updated) {
                setMode(SaveMode.UPDATE_ONLY)
            }
        }
    }
}

private val STRING_MAP = object : TypeReference<Map<String, String>>() {}
