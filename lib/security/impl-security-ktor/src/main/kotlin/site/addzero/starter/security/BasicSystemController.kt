package site.addzero.starter.security

import io.ktor.server.routing.Route
import io.ktor.server.routing.get
import io.ktor.server.routing.route
import io.ktor.server.response.respond

fun Route.installBasicSystemController() {
    route("/system") {
        route("/notify-message") {
            get("/get-unread-count") {
                call.respond("0")
            }
            get("/get-unread-list") {
                val response = emptyList<NotifyMessageSummary>()
                call.respond(response)
            }
        }
    }
}

data class NotifyMessageSummary(
    val id: String,
    val type: String,
    val title: String,
    val content: String,
    val readStatus: Boolean,
    val createTime: String,
)
