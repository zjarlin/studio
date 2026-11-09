package site.addzero.platform.plugin

import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertNull
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

class PluginManifestTest {
    @Test
    fun `清单缺少必填字段时返回中文错误`() {
        val errors = validateManifests(
            listOf(
                manifest(id = "", name = "", version = "1.0.0", revision = "r1"),
                manifest(id = "equipment", name = "设备管理", version = "", revision = ""),
            ),
        )

        assertTrue(errors.contains("插件标识不能为空"))
        assertTrue(errors.contains("插件 equipment 版本不能为空"))
        assertTrue(errors.contains("插件 equipment 修订号不能为空"))
    }

    @Test
    fun `依赖缺失与循环依赖被拒绝`() {
        val missing = validateManifests(listOf(manifest(id = "a", requires = listOf("b"))))
        assertTrue(missing.contains("插件 a 缺少依赖: b"))

        val circular = validateManifests(
            listOf(
                manifest(id = "a", requires = listOf("b")),
                manifest(id = "b", requires = listOf("a")),
            ),
        )
        assertTrue(circular.any { error -> error.startsWith("插件存在循环依赖: ") })
    }

    @Test
    fun `同一资产不能由两个插件声明`() {
        val errors = validateManifests(
            listOf(
                manifest(id = "fault", assets = listOf(asset(PluginAssetKind.PAGE, "fault.report"))),
                manifest(id = "repair", assets = listOf(asset(PluginAssetKind.PAGE, "fault.report"))),
            ),
        )

        assertEquals(
            listOf("资产重复: PAGE/fault.report 由 fault, repair 同时声明"),
            errors,
        )
    }

    @Test
    fun `进程档不能声明在线热更新`() {
        val errors = validateManifests(
            listOf(
                manifest(
                    id = "legacy",
                    runtime = PluginRuntime.PROCESS,
                    hotUpdate = PluginHotUpdate.RELOAD,
                ),
            ),
        )

        assertEquals(listOf("插件 legacy 是进程档，不能声明在线热更新（RELOAD）"), errors)
    }

    @Test
    fun `热更新计划区分新增升级删除与未变更`() {
        val catalog = PluginCatalog(
            listOf(
                manifest(id = "equipment", revision = "r1"),
                manifest(id = "deprecated", revision = "r1"),
            ),
        )

        val plan = catalog.planUpgrade(
            listOf(
                manifest(id = "equipment", revision = "r2"),
                manifest(id = "fault-repair", revision = "r1"),
            ),
        )

        assertFalse(plan.blocked)
        assertEquals(listOf("equipment"), plan.upgraded.map(PluginManifest::id))
        assertEquals(listOf("fault-repair"), plan.added.map(PluginManifest::id))
        assertEquals(listOf("deprecated"), plan.removed.map(PluginManifest::id))
        assertTrue(plan.unchanged.isEmpty())
    }

    @Test
    fun `修订号不变时计划不产生变更`() {
        val catalog = PluginCatalog(listOf(manifest(id = "equipment", revision = "r1")))

        val plan = catalog.planUpgrade(listOf(manifest(id = "equipment", revision = "r1")))

        assertFalse(plan.blocked)
        assertEquals(listOf("equipment"), plan.unchanged)
        assertTrue(plan.added.isEmpty() && plan.upgraded.isEmpty() && plan.removed.isEmpty())
    }

    @Test
    fun `被依赖插件不能卸载`() {
        val catalog = PluginCatalog(
            listOf(
                manifest(id = "project"),
                manifest(id = "equipment", requires = listOf("project")),
            ),
        )

        val plan = catalog.planUpgrade(listOf(manifest(id = "equipment", requires = listOf("project"))))

        assertTrue(plan.blocked)
        assertTrue(plan.errors.any { error -> error.contains("仍被依赖") })
    }

    @Test
    fun `计划被阻断时目录保持原状`() {
        val catalog = PluginCatalog(listOf(manifest(id = "equipment", revision = "r1")))
        val plan = catalog.planUpgrade(listOf(manifest(id = "equipment", revision = "")))

        assertTrue(plan.blocked)
        val exception = assertThrows(IllegalStateException::class.java) { catalog.apply(plan) }
        assertTrue(exception.message.orEmpty().startsWith("插件热更新被阻断: "))
        assertEquals("r1", catalog.manifest("equipment")?.revision)
    }

    @Test
    fun `应用计划后按修订号生效`() {
        val catalog = PluginCatalog(listOf(manifest(id = "equipment", revision = "r1")))
        val plan = catalog.planUpgrade(
            listOf(
                manifest(id = "equipment", revision = "r2"),
                manifest(id = "fault-repair", revision = "r1"),
            ),
        )

        catalog.apply(plan)

        assertEquals(listOf("equipment", "fault-repair"), catalog.manifests.map(PluginManifest::id))
        assertEquals("r2", catalog.manifest("equipment")?.revision)
    }

    @Test
    fun `资产按种类与标识定位到归属插件`() {
        val catalog = PluginCatalog(
            listOf(
                manifest(
                    id = "fault-repair",
                    assets = listOf(asset(PluginAssetKind.PAGE, "fault.report")),
                ),
            ),
        )

        assertEquals("fault-repair", catalog.asset(PluginAssetKind.PAGE, "fault.report")?.ownerPluginId)
        assertNull(catalog.asset(PluginAssetKind.PAGE, "missing"))
    }

    private fun manifest(
        id: String,
        name: String = "插件 $id",
        version: String = "1.0.0",
        revision: String = "r1",
        runtime: PluginRuntime = PluginRuntime.IN_PROCESS,
        hotUpdate: PluginHotUpdate = PluginHotUpdate.RELOAD,
        requires: List<String> = emptyList(),
        assets: List<PluginAsset> = emptyList(),
    ) = PluginManifest(
        id = id,
        name = name,
        version = version,
        revision = revision,
        runtime = runtime,
        hotUpdate = hotUpdate,
        requires = requires,
        assets = assets,
    )

    private fun asset(kind: PluginAssetKind, key: String) = PluginAsset(
        kind = kind,
        key = key,
        revision = "r1",
        source = "test",
    )
}
