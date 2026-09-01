package site.addzero.platform.plugin

import kotlin.reflect.KClass

/** 具有稳定标识、启用状态和依赖顺序的通用插件元数据。 */
interface Plugin {
    /** 当前插件是否参与解析和调度。 */
    val enabled get() = true

    /** 默认使用实现类全限定名作为唯一标识。 */
    val id get() = this::class.qualifiedName.orEmpty()

    /** 插件调度优先级，数值越小优先级越高。 */
    val order get() = Int.MAX_VALUE

    /** 必须排在当前插件之前的依赖插件类型。 */
    val dependsOn: Set<KClass<out Plugin>> get() = emptySet() }

/** 可安装到指定宿主对象的插件。 */
interface InstallablePlugin<in T> : Plugin {
    /** 将插件能力安装到宿主对象。 */
    fun install(target: T)
}

/** 过滤禁用插件后，按依赖关系和调度优先级解析插件顺序。 */
fun <P : Plugin> Iterable<P>.resolveEnabledPluginOrder(): List<P> =
    filter { plugin -> plugin.enabled }
        .resolvePluginOrder()

/** 按依赖关系和调度优先级解析插件顺序。 */
fun <P : Plugin> Iterable<P>.resolvePluginOrder(): List<P> {
    val plugins = toList()
    val duplicateIds = plugins
        .groupingBy(Plugin::id)
        .eachCount()
        .filterValues { count -> count > 1 }
        .keys
        .sorted()
    if (duplicateIds.isNotEmpty()) {
        throw IllegalStateException("插件唯一标识重复: ${duplicateIds.joinToString()}")
    }

    val pluginsById = plugins.associateBy(Plugin::id)
    plugins.forEach { plugin ->
        val missingDependencies = plugin.dependsOn
            .map(::pluginClassId)
            .filterNot(pluginsById::containsKey)
            .sorted()
        if (missingDependencies.isNotEmpty()) {
            throw IllegalStateException(
                "插件 ${plugin.id} 缺少依赖: ${missingDependencies.joinToString()}",
            )
        }
    }

    val states = mutableMapOf<String, VisitState>()
    val path = mutableListOf<String>()
    val orderedPlugins = mutableListOf<P>()

    fun visit(plugin: P) {
        when (states[plugin.id]) {
            VisitState.VISITED -> return
            VisitState.VISITING -> {
                val cycleStart = path.indexOf(plugin.id).coerceAtLeast(0)
                val cycle = (path.drop(cycleStart) + plugin.id).joinToString(" -> ")
                throw IllegalStateException("插件存在循环依赖: $cycle")
            }

            null -> Unit
        }

        states[plugin.id] = VisitState.VISITING
        path += plugin.id
        plugin.dependsOn
            .map(::pluginClassId)
            .sorted()
            .forEach { dependencyId -> visit(pluginsById.getValue(dependencyId)) }
        path.removeAt(path.lastIndex)
        states[plugin.id] = VisitState.VISITED
        orderedPlugins += plugin
    }

    plugins
        .sortedWith(compareBy<P> { plugin -> plugin.order }.thenBy(Plugin::id))
        .forEach(::visit)
    return orderedPlugins
}

private fun pluginClassId(pluginClass: KClass<out Plugin>): String =
    requireNotNull(pluginClass.qualifiedName) {
        "插件依赖类型必须是具有全限定名的具名类"
    }

private enum class VisitState {
    VISITING,
    VISITED,
}
