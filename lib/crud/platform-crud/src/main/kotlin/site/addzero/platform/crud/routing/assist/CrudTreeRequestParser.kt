package site.addzero.platform.crud.routing.assist

import io.ktor.server.application.ApplicationCall
import site.addzero.platform.core.ValidationException
import site.addzero.platform.crud.tree.model.CrudTreeMoveCommand
import site.addzero.platform.web.platformObjectMapper
import tools.jackson.databind.ObjectMapper

/** 读取并规范化树节点移动命令。 */
suspend fun ApplicationCall.receiveCrudTreeMoveCommand(
    objectMapper: ObjectMapper = platformObjectMapper(),
): CrudTreeMoveCommand {
    val command = receiveCrudJson(CrudTreeMoveCommand::class.java, objectMapper)
    if (command.dropType.isBlank()) {
        throw ValidationException("拖拽位置不能为空")
    }
    return command.copy(dropType = command.dropType.trim())
}
