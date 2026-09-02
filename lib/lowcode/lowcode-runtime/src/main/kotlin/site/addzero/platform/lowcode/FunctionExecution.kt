package site.addzero.platform.lowcode

import groovy.lang.Binding
import groovy.lang.GroovyCodeSource
import groovy.lang.GroovyClassLoader
import groovy.lang.Script
import org.apache.commons.jexl3.JexlBuilder
import org.apache.commons.jexl3.JexlFeatures
import org.apache.commons.jexl3.JexlScript
import org.apache.commons.jexl3.MapContext
import org.apache.commons.jexl3.introspection.JexlPermissions
import org.koin.core.annotation.Single
import java.util.concurrent.ConcurrentHashMap

enum class StoredFunctionLanguage {
    JEXL,
    GROOVY,
}

data class StoredFunctionDefinition(
    val code: String,
    val name: String,
    val parameterNames: List<String>,
    val dependencies: Set<String>,
    val body: String,
    val language: StoredFunctionLanguage = StoredFunctionLanguage.GROOVY,
)

interface StoredFunctionCatalog {
    val functions: List<StoredFunctionDefinition>
    val priority: Int
        get() = 0
}

interface StoredFunctionExecutor {
    fun invoke(functionCode: String, arguments: Map<String, Any?> = emptyMap()): Any?
}

@Single
class DefaultStoredFunctionExecutor(
    catalogs: List<StoredFunctionCatalog>,
) : StoredFunctionExecutor {
    private val catalogs = catalogs.toList()
    private val scriptClassLoader = GroovyClassLoader(javaClass.classLoader)
    private val jexl = JexlBuilder()
        .strict(true)
        .silent(false)
        .safe(false)
        .features(storedFunctionFeatures())
        .permissions(
            JexlPermissions.SECURE.compose(
                "site.addzero.platform.lowcode { +FunctionCalls { call(); } }",
            ),
        )
        .create()
    private val scripts = ConcurrentHashMap<ScriptKey, CompiledFunction>()

    override fun invoke(functionCode: String, arguments: Map<String, Any?>): Any? =
        invoke(functionCode, arguments, emptyList(), functions())

    private fun invoke(
        functionCode: String,
        arguments: Map<String, Any?>,
        stack: List<String>,
        functions: Map<String, StoredFunctionDefinition>,
    ): Any? {
        require(functionCode !in stack) {
            "存储函数存在循环调用: ${(stack + functionCode).joinToString(" -> ")}"
        }
        require(stack.size < MAX_CALL_DEPTH) {
            "存储函数调用深度超过 $MAX_CALL_DEPTH"
        }
        val function = requireNotNull(functions[functionCode]) {
            "存储函数不存在: $functionCode"
        }
        val missing = function.parameterNames.filterNot(arguments::containsKey)
        require(missing.isEmpty()) {
            "存储函数 $functionCode 缺少参数: ${missing.joinToString()}"
        }
        val calls = FunctionCalls(function.dependencies) { dependency, dependencyArguments ->
            invoke(dependency, dependencyArguments, stack + functionCode, functions)
        }
        return compiled(function).execute(arguments, calls)
    }

    private fun functions(): Map<String, StoredFunctionDefinition> {
        val highestPriority = catalogs.maxOfOrNull(StoredFunctionCatalog::priority) ?: 0
        val definitions = catalogs.filter { catalog -> catalog.priority == highestPriority }.flatMap { catalog ->
            catalog.functions
        }
        return definitions.groupBy(StoredFunctionDefinition::code).mapValues { (code, candidates) ->
            require(candidates.size == 1) { "存储函数编码不能在同一优先级重复: $code" }
            candidates.single()
        }
    }

    private fun compiled(function: StoredFunctionDefinition): CompiledFunction = scripts.computeIfAbsent(
        ScriptKey(function.language, function.body),
    ) {
        runCatching {
            when (function.language) {
                StoredFunctionLanguage.JEXL -> JexlFunction(jexl.createScript(function.body))
                StoredFunctionLanguage.GROOVY -> GroovyFunction(
                    scriptClassLoader.parseClass(
                        GroovyCodeSource(function.body, scriptName(function.code), "/groovy/script"),
                    ),
                )
            }
        }.getOrElse { cause ->
            throw IllegalArgumentException(
                "存储函数 ${function.code} ${function.language} 脚本无效",
                cause,
            )
        }
    }

    private fun scriptName(functionCode: String): String =
        "StoredFunction_${functionCode.hashCode().toUInt().toString(16)}.groovy"

    private companion object {
        const val MAX_CALL_DEPTH = 32
    }
}

private data class ScriptKey(
    val language: StoredFunctionLanguage,
    val body: String,
)

private fun interface CompiledFunction {
    fun execute(arguments: Map<String, Any?>, calls: FunctionCalls): Any?
}

private class JexlFunction(
    private val script: JexlScript,
) : CompiledFunction {
    override fun execute(arguments: Map<String, Any?>, calls: FunctionCalls): Any? =
        script.execute(MapContext(mapOf("input" to arguments, "functions" to calls)))
}

private class GroovyFunction(
    private val scriptClass: Class<*>,
) : CompiledFunction {
    override fun execute(arguments: Map<String, Any?>, calls: FunctionCalls): Any? {
        val script = scriptClass.getDeclaredConstructor().newInstance() as Script
        script.binding = Binding(mapOf("input" to arguments, "functions" to calls))
        return script.run()
    }
}

private fun storedFunctionFeatures(): JexlFeatures = JexlFeatures.createScript()
    .newInstance(false)
    .pragma(false)
    .annotation(false)
    .lambda(false)
    .sideEffectGlobal(false)
    .importPragma(false)
    .namespacePragma(false)

class FunctionCalls internal constructor(
    private val allowed: Set<String>,
    private val invoke: (String, Map<String, Any?>) -> Any?,
) {
    fun call(functionCode: String): Any? = call(functionCode, emptyMap())

    fun call(functionCode: String, arguments: Map<String, Any?> = emptyMap()): Any? {
        require(functionCode in allowed) {
            "函数依赖未声明: $functionCode"
        }
        return invoke(functionCode, arguments)
    }
}
