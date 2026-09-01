package site.addzero.platform.plugin

import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Test

class PluginTest {
    @Test
    fun `插件默认启用`() {
        assertEquals(true, OrderedPlugin().enabled)
    }

    @Test
    fun `禁用插件不参与插件顺序解析`() {
        val resolvedIds = listOf(
            DisabledPlugin(),
            OrderedPlugin(),
        ).resolveEnabledPluginOrder().map(Plugin::id)

        assertEquals(listOf(OrderedPlugin::class.qualifiedName), resolvedIds)
    }

    @Test
    fun `安装插件的宿主类型支持逆变`() {
        var installedTarget: Any? = null
        val broadPlugin = object : InstallablePlugin<Any> {
            override fun install(target: Any) {
                installedTarget = target
            }
        }
        val stringPlugin: InstallablePlugin<String> = broadPlugin

        stringPlugin.install("host")

        assertEquals("host", installedTarget)
    }

    @Test
    fun `启用插件依赖禁用插件时立即失败`() {
        val exception = assertThrows(IllegalStateException::class.java) {
            listOf(
                DisabledPlugin(),
                DependsOnDisabledPlugin(),
            ).resolveEnabledPluginOrder()
        }

        assertEquals(
            "插件 ${DependsOnDisabledPlugin::class.qualifiedName} 缺少依赖: " +
                DisabledPlugin::class.qualifiedName,
            exception.message,
        )
    }

    @Test
    fun `插件标识默认使用实现类全限定名`() {
        assertEquals(OrderedPlugin::class.qualifiedName, OrderedPlugin().id)
    }

    @Test
    fun `依赖关系优先于 order`() {
        val plugins = listOf(
            IndependentPlugin(),
            DependencyPlugin(),
            DependentPlugin(),
        )

        val resolvedIds = plugins.resolvePluginOrder().map(Plugin::id)

        assertEquals(
            listOf(
                DependencyPlugin::class.qualifiedName,
                DependentPlugin::class.qualifiedName,
                IndependentPlugin::class.qualifiedName,
            ),
            resolvedIds,
        )
    }

    @Test
    fun `没有依赖冲突时按 order 和标识稳定排序`() {
        val resolvedIds = listOf(
            OrderedPlugin(),
            IndependentPlugin(),
        ).resolvePluginOrder().map(Plugin::id)

        assertEquals(
            listOf(
                IndependentPlugin::class.qualifiedName,
                OrderedPlugin::class.qualifiedName,
            ),
            resolvedIds,
        )
    }

    @Test
    fun `重复标识立即失败`() {
        val exception = assertThrows(IllegalStateException::class.java) {
            listOf(OrderedPlugin(), OrderedPlugin()).resolvePluginOrder()
        }

        assertEquals(
            "插件唯一标识重复: ${OrderedPlugin::class.qualifiedName}",
            exception.message,
        )
    }

    @Test
    fun `缺少依赖立即失败`() {
        val exception = assertThrows(IllegalStateException::class.java) {
            listOf(DependentPlugin()).resolvePluginOrder()
        }

        assertEquals(
            "插件 ${DependentPlugin::class.qualifiedName} 缺少依赖: ${DependencyPlugin::class.qualifiedName}",
            exception.message,
        )
    }

    @Test
    fun `循环依赖立即失败并输出依赖链`() {
        val exception = assertThrows(IllegalStateException::class.java) {
            listOf(CircularPluginA(), CircularPluginB()).resolvePluginOrder()
        }

        assertEquals(
            "插件存在循环依赖: ${CircularPluginA::class.qualifiedName} -> " +
                "${CircularPluginB::class.qualifiedName} -> ${CircularPluginA::class.qualifiedName}",
            exception.message,
        )
    }

    private class OrderedPlugin : InstallablePlugin<Unit> {
        override val order: Int
            get() = 100

        override fun install(target: Unit) = Unit
    }

    private class IndependentPlugin : InstallablePlugin<Unit> {
        override val order: Int
            get() = 50

        override fun install(target: Unit) = Unit
    }

    private class DisabledPlugin : InstallablePlugin<Unit> {
        override val enabled: Boolean
            get() = false

        override fun install(target: Unit) = Unit
    }

    private class DependsOnDisabledPlugin : InstallablePlugin<Unit> {
        override val dependsOn = setOf(DisabledPlugin::class)

        override fun install(target: Unit) = Unit
    }

    private class DependencyPlugin : InstallablePlugin<Unit> {
        override val order: Int
            get() = 200

        override fun install(target: Unit) = Unit
    }

    private class DependentPlugin : InstallablePlugin<Unit> {
        override val order: Int
            get() = 0

        override val dependsOn = setOf(DependencyPlugin::class)

        override fun install(target: Unit) = Unit
    }

    private class CircularPluginA : InstallablePlugin<Unit> {
        override val dependsOn = setOf(CircularPluginB::class)

        override fun install(target: Unit) = Unit
    }

    private class CircularPluginB : InstallablePlugin<Unit> {
        override val dependsOn = setOf(CircularPluginA::class)

        override fun install(target: Unit) = Unit
    }
}
