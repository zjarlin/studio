package site.addzero.deployment.compiler

/**
 * 宿主参数覆盖：编译器已显式声明默认的 TeamCity env 参数；这里只渲染 `LsiDeploymentEnvironment.parameters`
 * 里由宿主显式覆盖的键。覆盖值经 kotlinStringEscaped 转义后写入 DotKTS，凭据必须继续使用 TeamCity 密码参数引用。
 */
internal fun renderParameterOverrides(environment: LsiDeploymentEnvironment): String =
    environment.parameters.toSortedMap().entries.joinToString("\n                ") { (name, value) ->
        "param(\"$name\", \"${value.kotlinStringEscaped()}\")"
    }
