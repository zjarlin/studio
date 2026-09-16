package site.addzero.frontend.compiler

import site.addzero.platform.lowcode.generator.LowcodeModelMeta
import site.addzero.platform.lowcode.generator.resolvedDisplayName

internal val LowcodeModelMeta.displayName: String
    get() = routeConfig?.resolvedDisplayName(name) ?: name
