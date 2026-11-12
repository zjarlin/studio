package site.addzero.biz.system.user.menu

/** 前端构建提供的菜单声明，只有已被宿主依赖的包参与目录。 */
data class MenuCatalog(
    val schemaVersion: Int,
    val application: String,
    val packages: List<String>,
    val menus: List<MenuDeclaration>,
)

data class MenuDeclaration(
    val metaId: String,
    val packageName: String,
    val name: String,
    val component: String,
    val path: String,
    val parentMetaId: String?,
    val icon: String,
    val sort: Int,
    val type: Int,
    val visible: Boolean,
    val status: Int,
    val keepAlive: Boolean,
    val alwaysShow: Boolean,
    val permission: String,
    val componentName: String = "",
)

/** 只有与上次生效值不同的字段成为人工覆盖，已有覆盖不被新默认值吞掉。 */
internal fun captureOverrides(
    previous: Map<String, String>,
    applied: Map<String, String>,
    current: Map<String, String>,
): Map<String, String> = previous + current.filter { (key, value) -> applied[key] != value }

internal fun validateCatalog(catalog: MenuCatalog) {
    require(catalog.schemaVersion == 1) { "不支持的菜单目录版本" }
    require(catalog.application.length <= 100) { "应用标识过长" }
    require(catalog.application.matches(Regex("[A-Za-z0-9@/_.-]+"))) { "应用标识无效" }
    require(catalog.menus.size <= 10000) { "菜单目录过大" }
    require(catalog.packages.distinct().size == catalog.packages.size) { "页面包重复" }
    val byId = catalog.menus.associateBy(MenuDeclaration::metaId)
    require(byId.size == catalog.menus.size) { "菜单稳定标识重复" }
    val components = catalog.menus.filter { it.type == 2 }.map(MenuDeclaration::component)
    require(components.distinct().size == components.size) { "菜单组件重复" }
    catalog.menus.forEach { menu ->
        require(menu.name.isNotBlank()) { "菜单名称为空" }
        // 按钮（type 3）不参与路由，没有 path；目录与页面必须有。
        if (menu.type != 3) {
            require(menu.path.isNotBlank()) { "菜单路径为空" }
        }
        require(menu.metaId.length in 1..400) { "菜单稳定标识无效" }
        require(menu.status in 0..1 && menu.type in 1..3) { "菜单类型或状态无效" }
        if (menu.type == 2) {
            require(menu.packageName in catalog.packages) { "菜单属于未依赖的页面包" }
            require(menu.metaId.startsWith("${menu.packageName}:")) { "菜单标识不属于声明的包" }
            require(menu.component.isNotBlank() && !menu.component.contains("..")) { "菜单组件无效" }
        }
        if (menu.type == 3) {
            // 按钮挂在页面（或目录）下，路径由父级决定，自己没有路由。
            require(menu.parentMetaId != null) { "按钮没有所属菜单" }
            require(menu.component.isBlank()) { "按钮不应声明组件" }
            require(menu.path.isEmpty()) { "按钮不应声明路径" }
        }
        if (menu.parentMetaId != null) {
            // 目录可以递归嵌套（虚拟父菜单），页面与按钮挂在哪一层都合法；只要求父级存在且不成环。
            require(byId.containsKey(menu.parentMetaId)) { "菜单父级不存在：${menu.parentMetaId}" }
            if (menu.type != 3) {
                require(!menu.path.startsWith('/')) { "子菜单路径必须相对目录" }
            }
        } else {
            require(menu.type != 3) { "按钮必须有父级" }
            require(menu.path.startsWith('/')) { "顶层菜单路径必须为绝对路径" }
        }
    }
    // 成环检测：父链最长不超过节点数，走到底还回不到 null 就是环。
    catalog.menus.forEach { menu ->
        var cursor = menu.parentMetaId
        var hops = 0
        while (cursor != null) {
            val current: String = cursor
            require(++hops <= catalog.menus.size) { "菜单父级成环：${menu.metaId}" }
            cursor = byId.getValue(current).parentMetaId
        }
    }
}
