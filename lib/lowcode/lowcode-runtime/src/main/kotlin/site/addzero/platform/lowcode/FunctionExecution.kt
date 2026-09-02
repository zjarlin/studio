package site.addzero.platform.lowcode

import groovy.lang.Binding
import groovy.lang.GroovyCodeSource
import groovy.lang.GroovyClassLoader
import groovy.lang.Script
import org.koin.core.annotation.Single

data class StoredFunctionDefinition(
    val code: String,
    val name: String,
    val parameterNames: List<String>,
    val dependencies: Set<String>,
    val body: String,
)

interface StoredFunctionCatalog {
    val functions: List<StoredFunctionDefinition>
}

interface StoredFunctionExecutor {
    fun invoke(functionCode: String, arguments: Map<String, Any?> = emptyMap()): Any?
}

@Single
class DefaultStoredFunctionExecutor(
    catalogs: List<StoredFunctionCatalog>,
) : StoredFunctionExecutor {
    private val functions = catalogs
        .flatMap(StoredFunctionCatalog::functions)
        .associateBy(StoredFunctionDefinition::code)
        .also { indexed ->
            require(indexed.size == catalogs.sumOf { catalog -> catalog.functions.size }) {
                "存储函数编码不能重复"
            }
        }
    private val scriptClassLoader = GroovyClassLoader(javaClass.classLoader)
    private val scripts = functions.mapValues { (code, function) ->
        runCatching {
            scriptClassLoader.parseClass(
                GroovyCodeSource(function.body, scriptName(code), "/groovy/script"),
            )
        }.getOrElse { cause ->
            throw IllegalArgumentException("存储函数 $code Groovy 脚本无效", cause)
        }
    }

    override fun invoke(functionCode: String, arguments: Map<String, Any?>): Any? =
        invoke(functionCode, arguments, emptyList())

    private fun invoke(functionCode: String, arguments: Map<String, Any?>, stack: List<String>): Any? {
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
            invoke(dependency, dependencyArguments, stack + functionCode)
        }
        val binding = Binding(mapOf("input" to arguments, "functions" to calls))
        val script = scripts.getValue(functionCode).getDeclaredConstructor().newInstance() as Script
        script.binding = binding
        return script.run()
    }

    private fun scriptName(functionCode: String): String =
        "StoredFunction_${functionCode.hashCode().toUInt().toString(16)}.groovy"

    private companion object {
        const val MAX_CALL_DEPTH = 32
    }
}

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
