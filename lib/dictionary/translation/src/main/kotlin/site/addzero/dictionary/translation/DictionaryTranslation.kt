package site.addzero.dictionary.translation

import tools.jackson.databind.JsonNode
import tools.jackson.databind.ObjectMapper
import tools.jackson.databind.node.ObjectNode
import io.ktor.http.content.OutgoingContent
import io.ktor.server.application.Application
import io.ktor.server.response.ApplicationSendPipeline
import io.ktor.util.AttributeKey
import io.ktor.util.pipeline.PipelinePhase
import site.addzero.platform.core.CommonResult
import site.addzero.platform.core.PageResult
import java.util.IdentityHashMap

data class DictionaryLookup(
    val code: String,
    val value: String,
)

interface DictionaryLabelProvider {
    suspend fun findLabels(lookups: Set<DictionaryLookup>): Map<DictionaryLookup, String>
}

interface DictionaryObjectTranslator {
    fun supports(value: Any): Boolean

    fun collect(
        value: Any,
        output: ObjectNode,
        context: DictionaryTranslationContext,
    )
}

class DictionaryTranslationContext internal constructor(
    private val translators: List<DictionaryObjectTranslator>,
) {
    private val visited = IdentityHashMap<Any, IdentityHashMap<JsonNode, Unit>>()
    private val targets = mutableListOf<DictionaryTranslationTarget>()

    fun visit(value: Any?, output: JsonNode?) {
        if (value == null || output == null || output.isNull || output.isMissingNode) {
            return
        }
        when (value) {
            is CommonResult<*> -> visit(value.data, output.get("data"))
            is PageResult<*> -> visit(value.list, output.get("list"))
            is Map<*, *> -> visitMap(value, output)
            is Iterable<*> -> visitIterable(value, output)
            is Array<*> -> visitIterable(value.asIterable(), output)
            else -> visitObject(value, output)
        }
    }

    fun add(
        output: ObjectNode,
        fieldName: String,
        dictionaryCode: String,
        value: Any?,
    ) {
        if (value == null) {
            return
        }
        targets += DictionaryTranslationTarget(
            output = output,
            fieldName = fieldName,
            lookup = DictionaryLookup(dictionaryCode, value.toString()),
        )
    }

    internal fun lookups(): Set<DictionaryLookup> =
        targets.mapTo(linkedSetOf(), DictionaryTranslationTarget::lookup)

    internal fun apply(labels: Map<DictionaryLookup, String>) {
        targets.forEach { target ->
            labels[target.lookup]?.let { label -> target.output.put(target.fieldName, label) }
        }
    }

    private fun visitMap(value: Map<*, *>, output: JsonNode) {
        if (output !is ObjectNode) {
            return
        }
        value.forEach { (key, item) ->
            if (key != null) {
                visit(item, output.get(key.toString()))
            }
        }
    }

    private fun visitIterable(value: Iterable<*>, output: JsonNode) {
        if (!output.isArray) {
            return
        }
        value.forEachIndexed { index, item -> visit(item, output.get(index)) }
    }

    private fun visitObject(value: Any, output: JsonNode) {
        if (output !is ObjectNode || wasVisited(value, output)) {
            return
        }
        translators.firstOrNull { translator -> translator.supports(value) }
            ?.collect(value, output, this)
    }

    private fun wasVisited(value: Any, output: JsonNode): Boolean {
        val outputs = visited.getOrPut(value) { IdentityHashMap() }
        return outputs.put(output, Unit) != null
    }
}

fun Application.configureDictionaryTranslation(
    objectMapper: ObjectMapper,
    provider: DictionaryLabelProvider,
    translators: List<DictionaryObjectTranslator>,
) {
    if (attributes.contains(DICTIONARY_TRANSLATION_INSTALLED_KEY)) {
        return
    }
    val engine = DictionaryTranslationEngine(objectMapper, provider, translators)
    sendPipeline.insertPhaseBefore(ApplicationSendPipeline.Transform, DICTIONARY_TRANSLATION_PHASE)
    sendPipeline.intercept(DICTIONARY_TRANSLATION_PHASE) { body ->
        if (body is OutgoingContent) {
            proceedWith(body)
            return@intercept
        }
        proceedWith(engine.translate(body))
    }
    attributes.put(DICTIONARY_TRANSLATION_INSTALLED_KEY, Unit)
}

private class DictionaryTranslationEngine(
    private val objectMapper: ObjectMapper,
    private val provider: DictionaryLabelProvider,
    private val translators: List<DictionaryObjectTranslator>,
) {
    suspend fun translate(body: Any): Any {
        if (translators.isEmpty()) {
            return body
        }
        val output = objectMapper.valueToTree<JsonNode>(body)
        val context = DictionaryTranslationContext(translators)
        context.visit(body, output)
        val lookups = context.lookups()
        if (lookups.isEmpty()) {
            return body
        }
        context.apply(provider.findLabels(lookups))
        return output
    }
}

private data class DictionaryTranslationTarget(
    val output: ObjectNode,
    val fieldName: String,
    val lookup: DictionaryLookup,
)

private val DICTIONARY_TRANSLATION_PHASE = PipelinePhase("DictionaryTranslation")
private val DICTIONARY_TRANSLATION_INSTALLED_KEY = AttributeKey<Unit>("dictionary-translation-installed")
