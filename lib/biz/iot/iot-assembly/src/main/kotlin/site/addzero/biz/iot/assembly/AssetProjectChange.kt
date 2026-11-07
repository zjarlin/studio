package site.addzero.biz.iot.assembly

import org.koin.core.annotation.Single
import site.addzero.biz.iot.project.ProjectAccess
import site.addzero.platform.core.CallContextProvider
import site.addzero.platform.core.ValidationException

data class AssetProjectChangeInput(val id: String, val projectId: String)
data class AssetProjectChangeResult(
    val id: String,
    val projectId: String,
    val projectName: String,
    val previousProjectId: String?,
)

/**
 * 变更设备/产品的所属项目。
 *
 * 归属只有一处事实来源：`iot_device.project_id` / `iot_product.project_id`；
 * PROJECT 关系由 `iot_asset_relation` 视图派生，所以这里不写 `base_node_relation`。
 * 迁移只递增装配修订号，避免并发的装配保存覆盖项目变更。
 */
@Single
class AssetProjectMover(
    private val database: AssemblyDatabase,
    private val projects: ProjectAccess,
    private val context: CallContextProvider,
) {
    fun move(kind: AssemblyKind, input: AssetProjectChangeInput): AssetProjectChangeResult {
        val target = projects.requireAccess(input.projectId)
        val id = input.id.toLongOrNull()?.takeIf { it > 0 } ?: throw ValidationException("资产标识不合法")
        val table = when (kind) {
            AssemblyKind.DEVICE -> "iot_device"
            AssemblyKind.PRODUCT -> "iot_product"
        }
        val owner = AssemblyOwner(kind, id.toString())
        return database.transaction { connection ->
            val node = database.owner(connection, owner, lock = true)
            val found = connection.rows("SELECT project_id FROM $table WHERE id=?", id) { it.getObject("project_id") }
            if (found.isEmpty()) throw ValidationException("设备或产品不存在")
            // 未归属项目的资产（project_id 为空）也可以直接迁入目标项目。
            val previous: Long? = (found.single() as? Number)?.toLong()
            // 迁出同样校验成员关系：只有能访问原项目的人才可以把它移走。
            val previousId = previous?.toString()
            if (previousId != null && previousId != target.id) projects.requireAccess(previousId)
            if (previousId == target.id) {
                return@transaction AssetProjectChangeResult(id.toString(), target.id, target.name, previousId)
            }
            val principal = context.current.principal
            connection.execute(
                "UPDATE $table SET project_id=?,update_time=${connection.nowSql},updater=? WHERE id=?",
                target.id.toLong(), principal?.userId, id,
            )
            connection.execute(
                "UPDATE iot_assembly_state SET revision=revision+1,updated_at=${connection.nowSql} WHERE owner_id=?",
                node,
            )
            AssetProjectChangeResult(id.toString(), target.id, target.name, previousId)
        }
    }
}
