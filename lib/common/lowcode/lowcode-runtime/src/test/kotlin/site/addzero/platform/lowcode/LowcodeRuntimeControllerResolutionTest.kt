package site.addzero.platform.lowcode

import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test
import org.koin.core.Koin
import org.koin.dsl.module
import site.addzero.platform.lowcode.generator.LsiLowcodeContract
import site.addzero.platform.lowcode.generator.LsiLowcodeCustomOperation
import site.addzero.platform.lowcode.generator.LsiLowcodeProperty
import site.addzero.platform.lowcode.generator.LsiLowcodeOrder
import site.addzero.platform.lowcode.generator.LsiLowcodeOrderDirection
import site.addzero.platform.lowcode.generator.LsiLowcodeRoute
import site.addzero.platform.lowcode.generator.LowcodeHttpMethod
import site.addzero.platform.lowcode.generator.toLowcodeRestContract

class LowcodeRuntimeControllerResolutionTest {
    @Test
    fun `单契约 Provider 默认暴露兼容 contracts 列表`() {
        val provider = DirectContractProvider()

        assertEquals(listOf(provider.contract), provider.contracts)
    }

    @Test
    fun `单个编译期 Provider 暴露多份契约`() {
        val modelContract = testContract("model", "/model")
        val publicContract = testContract("public", "/api/public")
        val provider = MultipleContractProvider(modelContract, publicContract)
        val koin = Koin()
        koin.loadModules(
            listOf(
                module {
                    single<LowcodeContractProvider> { provider }
                },
            ),
        )

        try {
            assertEquals(listOf(modelContract, publicContract), koin.resolveCompiledLowcodeContracts())
            assertEquals(listOf(publicContract, modelContract), koin.resolveLowcodeContracts())
        } finally {
            koin.close()
        }
    }

    @Test
    fun `merges Controller contracts into compiled contract providers`() {
        val direct = DirectContractProvider()
        val controller = ControllerContractProvider()

        assertEquals(
            listOf(direct, controller),
            mergeLowcodeContractProviders(
                direct = listOf(direct),
                controllers = listOf(direct, controller),
            ),
        )
    }

    @Test
    fun `does not install a dynamic route owned by a compiled controller`() {
        val compiled = route(emptyList()).toLowcodeRestContract()
        val duplicate = ConfiguredLowcodeRuntimeController(route(emptyList()), Any::class)
        val dynamic = ConfiguredLowcodeRuntimeController(
            route(emptyList()).copy(
                qualifiedName = "example.dynamic.DynamicOwner",
                className = "DynamicOwner",
                path = "/example/dynamic",
            ),
            Any::class,
        )

        assertEquals(
            listOf(dynamic),
            selectLowcodeRuntimeControllers(listOf(duplicate, dynamic), listOf(compiled)),
        )
    }

    @Test
    fun `does not install metadata only model route`() {
        val metadata = ConfiguredLowcodeRouteMetadataController(route(emptyList()))

        assertFalse(metadata.installsRuntimeRoutes)
        assertEquals(
            emptyList<LowcodeRuntimeController>(),
            selectLowcodeRuntimeControllers(listOf(metadata), emptyList()),
        )
    }

    @Test
    fun `prefers database providers over generated controller duplicates`() {
        val generated = ConfiguredLowcodeContractController(
            LsiLowcodeContract(
                contractCode = "generatedNews",
                name = "Generated news",
                packageName = "example.news",
                className = "GeneratedNewsService",
                path = "/api/news",
            ),
        )
        val persisted = ConfiguredLowcodeContractController(
            LsiLowcodeContract(
                contractCode = "generatedNews",
                name = "Persisted news",
                packageName = "example.news",
                className = "GeneratedNewsService",
                path = "/api/news",
            ),
        )

        val controllers = mergeLowcodeRuntimeControllers(
            direct = listOf(generated),
            providers = listOf(
                object : LowcodeRuntimeControllerProvider {
                    override fun controllers(): List<LowcodeRuntimeController> = listOf(persisted)
                },
            ),
        )

        assertEquals(listOf(persisted), controllers)
    }

    @Test
    fun `keeps compiled controller ownership when database metadata overrides its contract`() {
        val contract = LsiLowcodeContract(
            contractCode = "news",
            name = "新闻",
            packageName = "example.news",
            className = "NewsService",
            path = "/api/news",
        )
        val generated = ConfiguredLowcodeContractMetadataController(contract)
        val persisted = ConfiguredLowcodeContractController(contract.copy(name = "数据库新闻"))

        val controller = mergeLowcodeRuntimeControllers(
            direct = listOf(generated),
            providers = listOf(
                object : LowcodeRuntimeControllerProvider {
                    override fun controllers(): List<LowcodeRuntimeController> = listOf(persisted)
                },
            ),
        ).single()

        assertEquals("数据库新闻", controller.contract.modelName)
        assertFalse(controller.installsRuntimeRoutes)
    }

    @Test
    fun `converts persisted route to complete runtime contract`() {
        val contract = LsiLowcodeRoute(
            packageName = "site.addzero.demo",
            qualifiedName = "site.addzero.demo.DemoEntity",
            className = "DemoEntity",
            description = "演示实体",
            path = "/demo",
            authenticated = false,
            enabledOperations = setOf("GET"),
            properties = listOf(
                LsiLowcodeProperty("id", "integer", "int64", false, null, "编号"),
            ),
            defaultOrders = listOf(
                LsiLowcodeOrder("id", LsiLowcodeOrderDirection.ASC),
            ),
        ).toLowcodeRestContract()

        assertEquals("site_addzero_demo_DemoEntity", contract.schemaName)
        assertEquals(false, contract.authenticated)
        assertTrue("GET" in contract.enabledOperations)
        assertEquals("id", contract.properties.single().name)
        assertEquals(LowcodeOrderContract("id", LowcodeOrderDirection.ASC), contract.defaultOrders.single())
    }

    @Test
    fun `prefers the structurally complete database controller for duplicate routes`() {
        val stale = ConfiguredLowcodeRuntimeController(route(properties = emptyList()), Any::class)
        val complete = ConfiguredLowcodeRuntimeController(
            route(properties = listOf(LsiLowcodeProperty("fileId", "integer", "int64", false, null, "文件编号"))),
            Any::class,
        )

        val controllers = mergeLowcodeRuntimeControllers(
            direct = emptyList(),
            providers = listOf(
                object : LowcodeRuntimeControllerProvider {
                    override fun controllers(): List<LowcodeRuntimeController> = listOf(stale)
                },
                object : LowcodeRuntimeControllerProvider {
                    override fun controllers(): List<LowcodeRuntimeController> = listOf(complete)
                },
            ),
        )

        assertEquals(listOf(complete), controllers)
    }

    @Test
    fun `backfills generated properties without replacing the database controller contract`() {
        val persisted = ConfiguredLowcodeRuntimeController(route(properties = emptyList()), Any::class)
        val generated = ConfiguredLowcodeRuntimeController(
            route(
                properties = listOf(
                    LsiLowcodeProperty(
                        "fileId",
                        "integer",
                        "int64",
                        false,
                        null,
                        "文件编号",
                        referenceTargetModelCode = "storedFile",
                        referencePropertyName = "file",
                    ),
                ),
            ),
            Any::class,
        )

        val controller = mergeLowcodeRuntimeControllers(
            direct = listOf(generated),
            providers = listOf(
                object : LowcodeRuntimeControllerProvider {
                    override fun controllers(): List<LowcodeRuntimeController> = listOf(persisted)
                },
            ),
        ).single()

        assertEquals(persisted.contract.modelName, controller.contract.modelName)
        assertEquals("storedFile", controller.contract.properties.single().referenceTargetModelCode)
    }

    @Test
    fun `keeps contracts with the same root path when operation signatures differ`() {
        val readContract = apiContract(
            contractCode = "publicNews",
            className = "PublicNewsService",
            operationCode = "listNews",
            method = LowcodeHttpMethod.GET,
        )
        val writeContract = apiContract(
            contractCode = "adminNews",
            className = "AdminNewsService",
            operationCode = "createNews",
            method = LowcodeHttpMethod.POST,
        )

        assertEquals(
            listOf("Admin news", "Public news"),
            mergeLowcodeContracts(listOf(readContract, writeContract), emptyList())
                .map(LowcodeRestContract::modelName),
        )
    }

    @Test
    fun `rejects contracts with the same transport method and operation path`() {
        val first = apiContract(
            contractCode = "publicNews",
            className = "PublicNewsService",
            operationCode = "listNews",
            method = LowcodeHttpMethod.GET,
        )
        val duplicate = apiContract(
            contractCode = "featuredNews",
            className = "FeaturedNewsService",
            operationCode = "listFeaturedNews",
            method = LowcodeHttpMethod.GET,
        )

        val error = assertThrows(IllegalArgumentException::class.java) {
            mergeLowcodeContracts(listOf(first, duplicate), emptyList())
        }

        assertTrue(error.message.orEmpty().contains("HTTP:GET:/api/news"))
    }

    private fun apiContract(
        contractCode: String,
        className: String,
        operationCode: String,
        method: LowcodeHttpMethod,
    ): LowcodeRestContract = LsiLowcodeContract(
        contractCode = contractCode,
        name = if (contractCode == "adminNews") "Admin news" else "Public news",
        packageName = "example.news",
        className = className,
        path = "/api/news",
        operations = listOf(
            LsiLowcodeCustomOperation(
                operationCode = operationCode,
                name = operationCode,
                path = "/api/news",
                method = method,
            ),
        ),
    ).toLowcodeRestContract()

    private fun route(properties: List<LsiLowcodeProperty>) = LsiLowcodeRoute(
        packageName = "example.file",
        qualifiedName = "example.file.FileOwner",
        className = "FileOwner",
        description = "文件关联示例",
        path = "/example/file-owner",
        enabledOperations = setOf("CREATE"),
        properties = properties,
    )
}

private class DirectContractProvider : LowcodeContractProvider {
    override val contract = testContract("direct", "/direct")
}

private class ControllerContractProvider : LowcodeContractProvider {
    override val contract = testContract("controller", "/controller")
}

private class MultipleContractProvider(
    override val contract: LowcodeRestContract,
    publicContract: LowcodeRestContract,
) : LowcodeContractProvider {
    override val contracts = listOf(contract, publicContract)
}

private fun testContract(
    className: String,
    path: String,
): LowcodeRestContract = LsiLowcodeContract(
    contractCode = className,
    name = className,
    packageName = "example.contract",
    className = className,
    path = path,
).toLowcodeRestContract()
