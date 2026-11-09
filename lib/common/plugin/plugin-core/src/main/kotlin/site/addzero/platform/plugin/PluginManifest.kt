package site.addzero.platform.plugin

/**
 * 插件运行时档位。
 *
 * 默认是同进程档：插件以 JVM 模块装载进宿主，与宿主共用 DI、路由与事务。
 * 进程档只用于跨语言或强隔离，宿主负责拉起与回收，不允许一个插件独占一个 JVM。
 */
enum class PluginRuntime {
    /** 加载进宿主 JVM，与宿主共享依赖注入与路由装配。 */
    IN_PROCESS,

    /** 独立进程，由宿主管理生命周期与凭据注入。 */
    PROCESS,
}

/**
 * 插件向宿主贡献的资产种类。
 *
 * 菜单、页面、后端接口、主题与品牌都是资产：宿主只组装资产，不感知业务语义。
 */
enum class PluginAssetKind {
    /** 菜单项，key 为菜单路由路径。 */
    MENU,

    /** 可拖拽搭建的页面，key 为页面标识。 */
    PAGE,

    /** 后端接口，key 为接口路径。 */
    API,

    /** 主题变量，key 为设计系统变量名。 */
    THEME,

    /** 品牌信息（标题、Logo 等），key 为品牌槽位名。 */
    BRANDING,

    /** 页面控件，key 为控件标识。 */
    WIDGET,

    /** 详情或工作台面板，key 为面板注册名。 */
    PANEL,

    /** 动作或命令，key 为动作标识。 */
    COMMAND,
}

/**
 * 热更新策略。
 *
 * RELOAD 表示修订号变化后可在线生效；RESTART 表示必须重新装载插件模块或重启宿主进程。
 */
enum class PluginHotUpdate {
    /** 修订号变化后在线生效，不重启宿主。 */
    RELOAD,

    /** 需要重新装载插件模块或重启宿主。 */
    RESTART,
}

/**
 * 一条可组装资产。
 *
 * `kind + key` 在宿主内全局唯一，`revision` 变化代表该资产需要热更新；
 * 同一个 key 由两个插件声明属于冲突，宿主不会猜测归属。
 */
data class PluginAsset(
    val kind: PluginAssetKind,
    val key: String,
    val revision: String,
    /** 资产来源，例如后端模块坐标或前端源码路径，用于定位与审计。 */
    val source: String,
)

/**
 * 插件清单：一个功能插件的唯一交付描述。
 *
 * 清单按菜单粒度划分插件边界；故障上报与维修任务这类有机交集业务合并为一个插件，
 * 不按技术层拆除多个清单。
 */
data class PluginManifest(
    val id: String,
    val name: String,
    val version: String,
    /** 内容修订号，变化即代表需要热更新；与语义版本分开，避免发布号掩盖内容变化。 */
    val revision: String,
    val runtime: PluginRuntime = PluginRuntime.IN_PROCESS,
    val hotUpdate: PluginHotUpdate = PluginHotUpdate.RELOAD,
    /** 必须已装载的依赖插件标识。 */
    val requires: List<String> = emptyList(),
    /** 本插件提供的权限码。 */
    val provides: List<String> = emptyList(),
    val assets: List<PluginAsset> = emptyList(),
    val enabled: Boolean = true,
)

/** 资产定位结果：资产本身与其归属插件。 */
data class PluginAssetRef(
    val ownerPluginId: String,
    val asset: PluginAsset,
)

/** 热更新计划。`errors` 非空表示计划被阻断，不能应用。 */
data class PluginUpgradePlan(
    val added: List<PluginManifest> = emptyList(),
    val upgraded: List<PluginManifest> = emptyList(),
    val removed: List<PluginManifest> = emptyList(),
    val unchanged: List<String> = emptyList(),
    val errors: List<String> = emptyList(),
) {
    /** 是否被阻断；被阻断的计划禁止应用到目录。 */
    val blocked: Boolean get() = errors.isNotEmpty()
}

/** 校验 plugin 清单集合，返回中文错误列表；空列表表示通过。 */
fun validateManifests(manifests: List<PluginManifest>): List<String> {
    val errors = mutableListOf<String>()

    manifests.forEach { manifest ->
        if (manifest.id.isBlank()) {
            errors += "插件标识不能为空"
        }
        if (manifest.name.isBlank()) {
            errors += "插件 ${manifest.id} 名称不能为空"
        }
        if (manifest.version.isBlank()) {
            errors += "插件 ${manifest.id} 版本不能为空"
        }
        if (manifest.revision.isBlank()) {
            errors += "插件 ${manifest.id} 修订号不能为空"
        }
        if (manifest.runtime == PluginRuntime.PROCESS && manifest.hotUpdate == PluginHotUpdate.RELOAD) {
            errors += "插件 ${manifest.id} 是进程档，不能声明在线热更新（RELOAD）"
        }
        manifest.assets.forEach { asset ->
            if (asset.key.isBlank()) {
                errors += "插件 ${manifest.id} 的 ${asset.kind} 资产缺少标识"
            }
            if (asset.revision.isBlank()) {
                errors += "插件 ${manifest.id} 的 ${asset.kind}/${asset.key} 资产缺少修订号"
            }
            if (asset.source.isBlank()) {
                errors += "插件 ${manifest.id} 的 ${asset.kind}/${asset.key} 资产缺少来源"
            }
        }
    }

    val duplicateIds = manifests
        .groupingBy(PluginManifest::id)
        .eachCount()
        .filterValues { count -> count > 1 }
        .keys
        .sorted()
    duplicateIds.forEach { id -> errors += "插件标识重复: $id" }

    val byId = manifests.associateBy(PluginManifest::id)
    manifests.forEach { manifest ->
        val missing = manifest.requires.filterNot(byId::containsKey).sorted()
        if (missing.isNotEmpty()) {
            errors += "插件 ${manifest.id} 缺少依赖: ${missing.joinToString()}"
        }
    }
    errors += detectDependencyCycle(manifests)
    errors += detectAssetConflicts(manifests)

    return errors
}

private fun detectDependencyCycle(manifests: List<PluginManifest>): List<String> {
    val byId = manifests.associateBy(PluginManifest::id)
    val state = mutableMapOf<String, Int>()
    val path = mutableListOf<String>()

    fun visit(id: String): String? {
        when (state[id]) {
            2 -> return null
            1 -> {
                val start = path.indexOf(id).coerceAtLeast(0)
                return "插件存在循环依赖: ${(path.drop(start) + id).joinToString(" -> ")}"
            }
        }
        state[id] = 1
        path += id
        byId[id]?.requires?.sorted()?.forEach { dependency ->
            if (byId.containsKey(dependency)) {
                visit(dependency)?.let { return it }
            }
        }
        path.removeAt(path.lastIndex)
        state[id] = 2
        return null
    }

    val seen = mutableSetOf<String>()
    manifests.map(PluginManifest::id).sorted().forEach { id ->
        if (seen.add(id)) {
            visit(id)?.let { return listOf(it) }
        }
    }
    return emptyList()
}

private fun detectAssetConflicts(manifests: List<PluginManifest>): List<String> {
    val errors = mutableListOf<String>()
    val owners = mutableMapOf<Pair<PluginAssetKind, String>, MutableList<String>>()
    manifests.forEach { manifest ->
        manifest.assets.forEach { asset ->
            owners.getOrPut(asset.kind to asset.key) { mutableListOf() } += manifest.id
        }
    }
    val sortedKeys = owners.keys.sortedWith(
        compareBy({ key -> key.first.ordinal }, { key -> key.second }),
    )
    sortedKeys.forEach { key ->
        val pluginIds = owners.getValue(key)
        if (pluginIds.size > 1) {
            errors += "资产重复: ${key.first}/${key.second} 由 ${pluginIds.sorted().joinToString()} 同时声明"
        }
    }
    return errors
}

/**
 * 插件目录：装载、查询与热更新计划。
 *
 * 所有变更先整体校验再提交，校验失败时目录保持原状，避免半更新的宿主状态。
 */
class PluginCatalog(manifests: List<PluginManifest> = emptyList()) {
    private var manifestsById: Map<String, PluginManifest> = emptyMap()

    init {
        install(manifests)
    }

    /** 当前已装载清单，按插件标识排序，保证输出稳定。 */
    val manifests: List<PluginManifest>
        get() = manifestsById.values.sortedBy(PluginManifest::id)

    fun manifest(id: String): PluginManifest? = manifestsById[id]

    /** 按种类与标识定位资产，返回归属插件；未装载时返回 null。 */
    fun asset(kind: PluginAssetKind, key: String): PluginAssetRef? {
        manifestsById.values.sortedBy(PluginManifest::id).forEach { manifest ->
            manifest.assets.firstOrNull { asset -> asset.kind == kind && asset.key == key }?.let { asset ->
                return PluginAssetRef(manifest.id, asset)
            }
        }
        return null
    }

    /** 合并装载清单；与已有插件标识冲突或任何校验失败时整体失败。 */
    fun install(newManifests: List<PluginManifest>) {
        val merged = LinkedHashMap(manifestsById)
        newManifests.forEach { manifest -> merged[manifest.id] = manifest }
        commit(merged.values.toList())
    }

    /** 计算相对当前目录的热更新计划；被阻断的计划不会修改目录。 */
    fun planUpgrade(next: List<PluginManifest>): PluginUpgradePlan {
        val errors = mutableListOf<String>()
        val current = manifestsById
        val nextById = next.associateBy(PluginManifest::id)

        if (nextById.size != next.size) {
            next.groupingBy(PluginManifest::id).eachCount()
                .filterValues { count -> count > 1 }
                .keys
                .sorted()
                .forEach { id -> errors += "插件标识重复: $id" }
        }

        val added = next.filter { manifest -> current[manifest.id] == null }
        val upgraded = next.filter { manifest ->
            current[manifest.id]?.let { existing -> existing.revision != manifest.revision } == true
        }
        val removed = current.values.filter { manifest -> nextById[manifest.id] == null }
        val unchanged = next
            .filter { manifest -> current[manifest.id]?.revision == manifest.revision }
            .map(PluginManifest::id)
            .sorted()

        val remainingIds = nextById.keys
        removed.forEach { manifest ->
            val dependents = next
                .filter { candidate -> candidate.id !in removed.map(PluginManifest::id) }
                .filter { candidate -> manifest.id in candidate.requires }
                .map(PluginManifest::id)
                .sorted()
            if (dependents.isNotEmpty()) {
                errors += "插件 ${manifest.id} 仍被依赖，不能卸载: ${dependents.joinToString()}"
            }
        }
        next.forEach { manifest ->
            val missing = manifest.requires.filterNot(remainingIds::contains).sorted()
            if (missing.isNotEmpty()) {
                errors += "插件 ${manifest.id} 缺少依赖: ${missing.joinToString()}"
            }
        }
        errors += validateManifests(next)

        return PluginUpgradePlan(
            added = added.sortedBy(PluginManifest::id),
            upgraded = upgraded.sortedBy(PluginManifest::id),
            removed = removed.sortedBy(PluginManifest::id),
            unchanged = unchanged,
            errors = errors.distinct(),
        )
    }

    /** 应用热更新计划；计划被阻断或应用后校验失败时目录保持原状。 */
    fun apply(plan: PluginUpgradePlan) {
        if (plan.blocked) {
            throw IllegalStateException("插件热更新被阻断: ${plan.errors.joinToString()}")
        }
        val removedIds = plan.removed.map(PluginManifest::id).toSet()
        val merged = LinkedHashMap<String, PluginManifest>()
        manifestsById.forEach { (id, manifest) ->
            if (id !in removedIds) {
                merged[id] = manifest
            }
        }
        (plan.added + plan.upgraded).forEach { manifest -> merged[manifest.id] = manifest }
        commit(merged.values.toList())
    }

    private fun commit(next: List<PluginManifest>) {
        val errors = validateManifests(next)
        if (errors.isNotEmpty()) {
            throw IllegalStateException("插件清单校验失败: ${errors.joinToString()}")
        }
        manifestsById = next.associateBy(PluginManifest::id)
    }
}
