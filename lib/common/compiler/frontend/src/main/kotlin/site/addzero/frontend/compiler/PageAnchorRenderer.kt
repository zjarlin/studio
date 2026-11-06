package site.addzero.frontend.compiler

import site.addzero.platform.lowcode.generator.LowcodeModelMeta

/** 稳定模型编码是锚点；菜单默认值随页面发布，人工覆盖由宿主管理。 */
internal fun String.withPageAnchor(model: LowcodeModelMeta): String {
    val route = requireNotNull(model.routeConfig)
    val fields = listOf(
        "page: true",
        "name: '${model.displayName.escapeAnchorString()}'",
        "path: '/${route.path.trim('/').escapeAnchorString()}'",
        "componentName: '${model.className.escapeAnchorString()}Generated'",
        "order: ${route.menu?.sort ?: 0}",
        "hidden: ${route.menu?.enabled != true}",
    ).joinToString(", ")
    val anchor = "'${model.modelCode.escapeAnchorString()}'".escapeHtml()
    val metadata = "{ $fields }".escapeHtml()
    val template = indexOf("<template>")
    require(template >= 0) { "页面缺少 template: ${model.modelCode}" }
    val element = Regex("<[A-Za-z][A-Za-z0-9-]*").find(this, template + "<template>".length)
        ?: error("页面缺少根元素: ${model.modelCode}")
    val attributes = " v-meta:id=\"$anchor\" v-meta=\"$metadata\""
    return replaceRange(element.range.last + 1, element.range.last + 1, attributes)
}

private fun String.escapeAnchorString(): String = escapeTypescript()
    .replace("\r", "\\r")
    .replace("\n", "\\n")
