package site.addzero.biz.system.user.menu

import org.babyfish.jimmer.ImmutableObjects
import org.babyfish.jimmer.sql.ast.mutation.SaveMode
import org.babyfish.jimmer.sql.fetcher.impl.FetcherImpl
import org.babyfish.jimmer.sql.kt.KSqlClient
import org.babyfish.jimmer.sql.kt.ast.expression.eq
import org.koin.core.annotation.Single
import site.addzero.biz.system.user.generated.entity.SystemMenu
import site.addzero.biz.system.user.validateMenuParentChange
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

    /**
     * 表单一次提交就能改上级，因此环校验必须挂在更新链路上，
     * 不能只在 change-parent 接口里拦。规则与 change-parent 共用同一份实现。
     */
    override fun beforeUpdate(entity: SystemMenu) {
        if (!ImmutableObjects.isLoaded(entity, "parent")) {
            return
        }
        val menus = sqlClient.createQuery(SystemMenu::class) {
            select(table.fetch(MENU_PARENT_FETCHER))
        }.execute()
        validateMenuParentChange(menus, entity.id, entity.parent?.id)
    }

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

// 只需要每个节点的父级编号，用它整表判断环，避免依赖 fetcher DSL 的包可见性。
private val MENU_PARENT_FETCHER = FetcherImpl<SystemMenu>(SystemMenu::class.java).add("parent")

private val STRING_MAP = object : TypeReference<Map<String, String>>() {}
