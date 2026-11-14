package site.addzero.biz.iot.scada

import site.addzero.platform.core.ValidationException

private val SOURCE_PACKAGE_KEYS = setOf("version", "entry", "dependencies", "files")
private val SOURCE_FILE_KEYS = setOf("path", "content")
private val SOURCE_PATH_SEGMENT = Regex("[A-Za-z0-9_.-]+")
private val SOURCE_EXTENSIONS = setOf("vue", "ts", "mts", "tsx", "jsx", "html", "js", "mjs", "css")

/** 与 canvas-kernel/template/source-package.mjs 对齐，只校验存储契约，不执行源码。 */
internal fun validateSymbolSourcePackage(value: Any?) {
    val sourcePackage = value as? Map<*, *> ?: throw ValidationException("图元源码包必须是对象")
    if ((sourcePackage.keys - "npmDependencies") != SOURCE_PACKAGE_KEYS || (sourcePackage["version"] as? Number)?.toDouble() != 1.0) {
        throw ValidationException("图元源码包字段或版本无效")
    }
    val dependencies = sourcePackage["dependencies"] as? List<*>
        ?: throw ValidationException("源码包依赖必须是数组")
    if (dependencies.any { it !in setOf("vue", "echarts") } ||
        dependencies.distinct().size != dependencies.size || "vue" !in dependencies) {
        throw ValidationException("源码包依赖只能是不重复的 vue、echarts，且必须包含 vue")
    }
    if (sourcePackage.containsKey("npmDependencies")) {
        val npm = sourcePackage["npmDependencies"] as? Map<*, *>
            ?: throw ValidationException("npmDependencies 必须为精确版本映射")
        val namePattern = Regex("(?:@[a-z0-9][a-z0-9._-]*/)?[a-z0-9][a-z0-9._-]*")
        val versionPattern = Regex("(0|[1-9][0-9]*)\\.(0|[1-9][0-9]*)\\.(0|[1-9][0-9]*)(?:-(?:0|[1-9][0-9]*|[0-9A-Za-z-]*[A-Za-z-][0-9A-Za-z-]*)(?:\\.(?:0|[1-9][0-9]*|[0-9A-Za-z-]*[A-Za-z-][0-9A-Za-z-]*))*)?")
        if (npm.size > 32 || npm.any { (name, version) ->
            name !is String || !namePattern.matches(name) || name in setOf("vue", "echarts") ||
                name.startsWith("@vue/") || version !is String || !versionPattern.matches(version)
        }) {
            throw ValidationException("npm 依赖必须声明精确版本；Vue/ECharts 使用宿主单例")
        }
    }
    val files = sourcePackage["files"] as? List<*> ?: throw ValidationException("源码包文件必须是数组")
    if (files.isEmpty() || files.size > 128) {
        throw ValidationException("源码包文件数必须为 1 至 128")
    }
    val paths = mutableSetOf<String>()
    var totalBytes = 0
    for (valueFile in files) {
        val file = valueFile as? Map<*, *> ?: throw ValidationException("源码包文件必须是对象")
        if (file.keys != SOURCE_FILE_KEYS) {
            throw ValidationException("源码包文件字段无效")
        }
        val path = file["path"] as? String ?: throw ValidationException("源码包路径必须是文本")
        if (!canonicalSourcePath(path) || path.substringAfterLast('.') !in SOURCE_EXTENSIONS || !paths.add(path)) {
            throw ValidationException("源码包文件路径无效、扩展名不支持或路径重复")
        }
        val content = file["content"] as? String ?: throw ValidationException("源码包文件内容必须是文本")
        val fileBytes = content.toByteArray(Charsets.UTF_8).size
        totalBytes += fileBytes
        if (fileBytes > 128 * 1024 || totalBytes > 768 * 1024) {
            throw ValidationException("源码包超过单文件 128 KiB 或总源码 768 KiB 限额")
        }
    }
    val entry = sourcePackage["entry"] as? String ?: throw ValidationException("源码包入口必须是文本")
    if (!canonicalSourcePath(entry) || !entry.endsWith(".vue") || entry !in paths) {
        throw ValidationException("源码包入口必须是文件集内的 Vue SFC")
    }
}

/** 路径保留原文，不允许通过规范化掩盖越界、空段或重复文件。 */
private fun canonicalSourcePath(path: String): Boolean {
    if (path.length > 240) {
        return false
    }
    return path.split('/').all { it != "." && it != ".." && SOURCE_PATH_SEGMENT.matches(it) }
}
