package site.addzero.biz.site.test.generated.controller

import io.ktor.server.routing.Route
import io.ktor.server.util.getValue
import org.koin.core.annotation.Single
import site.addzero.platform.web.Controller
import site.addzero.platform.web.getMapping

@Single
class TestController : Controller {
    override val routeKey = "/test"

    override fun Route.installEndpoints() {
        getMapping("test1") {
            val id: Long by call.parameters
            "test1 $id"
        }
    }
}
