package site.addzero.platform.web

import io.ktor.server.routing.Route
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Test

class ControllerTest {
    @Test
    fun `同时合并普通和开发态路由且按类型去重`() {
        val ordinary = ExampleController()
        val development = ExampleDevelopmentController()

        assertEquals(
            listOf(ordinary, development),
            mergeControllers(
                controllers = listOf(ordinary, development),
                developmentControllers = listOf(development),
            ),
        )
    }
}

private class ExampleController : Controller {
    override val routeKey: String = "/example"

    override fun install(route: Route) = Unit
}

private class ExampleDevelopmentController : DevelopmentController {
    override val routeKey: String = "/example-development"

    override fun install(route: Route) = Unit

    override fun installForDevelopment(route: Route) = Unit
}
