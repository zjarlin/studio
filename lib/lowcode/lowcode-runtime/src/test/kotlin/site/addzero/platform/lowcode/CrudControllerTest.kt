package site.addzero.platform.lowcode

import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertSame
import org.junit.jupiter.api.Test
import org.koin.core.annotation.Module
import org.koin.core.annotation.Single
import org.koin.core.context.startKoin
import org.koin.core.context.stopKoin
import org.koin.plugin.module.dsl.modules

class CrudControllerTest {
    @Test
    fun `未声明 service 时按 Controller 实体泛型获取实现`() {
        val application = startKoin {
            modules(CrudControllerTestModule::class)
        }
        try {
            val service = application.koin.get<ControllerEntityService>()
            assertSame(service, ExampleController().service)
            assertSame(service, InheritedController().service)
        } finally {
            stopKoin()
        }
    }

    @Test
    fun `Service 能从继承链解析实体泛型`() {
        assertEquals(ControllerEntity::class, ControllerEntityService().entityClass)
    }

    @Test
    fun `显式 service override 不访问 Koin 兜底`() {
        val service = ControllerEntityService()

        assertSame(service, ExplicitController(service).service)
    }
}

private class ControllerEntity

private class ControllerEntityService : ServiceImpl<ControllerEntity>()

private class ExampleController : CrudController<ControllerEntity> {
    override val routeKey = "/example"
}

private abstract class GenericController<E : Any> : CrudController<E> {
    override val routeKey = "/generic"
}

private class InheritedController : GenericController<ControllerEntity>()

private class ExplicitController(
    override val service: IService<ControllerEntity>,
) : CrudController<ControllerEntity> {
    override val routeKey = "/explicit"
}

@Module
private class CrudControllerTestModule {
    @Single
    fun service(): ControllerEntityService = ControllerEntityService()

    @Single
    fun contractResolver(): LowcodeContractResolver = error("测试不访问运行时契约")

    @Single
    fun routeRuntimeProvider(): LowcodeRouteRuntimeProvider = error("测试不访问路由运行时")
}
