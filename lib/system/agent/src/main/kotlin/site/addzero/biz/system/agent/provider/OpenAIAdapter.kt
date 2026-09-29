/*
 * OpenAI 兼容模型发现、客户端创建与 Responses 返回结构归一化。
 */
package site.addzero.biz.system.agent.provider

import ai.koog.http.client.HttpClientFactoryResolver
import ai.koog.http.client.KoogHttpClient
import ai.koog.http.client.get
import ai.koog.prompt.executor.clients.openai.OpenAIClientSettings
import ai.koog.prompt.executor.clients.openai.OpenAILLMClient
import ai.koog.prompt.executor.clients.openai.OpenAIModels
import ai.koog.prompt.llm.LLModel
import ai.koog.prompt.llm.LLMCapability
import ai.koog.prompt.llm.LLMProvider
import kotlinx.serialization.InternalSerializationApi
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.intOrNull
import kotlinx.serialization.serializer
import org.koin.core.annotation.Single
import site.addzero.biz.system.agent.definition.prompt.contextWindow

/** 通过 OpenAI 兼容接口发现当前凭据可访问的模型。 */
@Single
class OpenAIModelCatalog : AgentModelCatalog {
    override suspend fun list(connection: AgentProviderConnection): List<AgentProviderModel> {
        val client = openAIClient(connection)
        return try {
            client.models()
                .asSequence()
                .map { model -> model.id.trim() }
                .filter(String::isNotEmpty)
                .distinct()
                .sorted()
                .map { modelId ->
                    val model = resolveOpenAIModel(modelId)
                    AgentProviderModel(
                        id = model.id,
                        contextWindow = model.contextWindow(),
                        contextWindowEstimated = isEstimatedOpenAIModel(model.id),
                    )
                }
                .toList()
        } finally {
            client.close()
        }
    }
}

internal fun resolveOpenAIModel(modelId: String): LLModel {
    val normalizedId = modelId.trim()
    require(normalizedId.isNotEmpty()) { "模型不能为空" }
    return OpenAIModels.models.firstOrNull { model -> model.id == normalizedId }
        ?: LLModel(
            provider = LLMProvider.OpenAI,
            id = normalizedId,
            capabilities = listOf(
                LLMCapability.Temperature,
                LLMCapability.Completion,
                LLMCapability.OpenAIEndpoint.Completions,
                // 非内置模型默认只声明 Completion，会让工具调用直接失败；
                // 显式声明工具能力，OpenAI 兼容端点才能使用 Agent 工具。
                LLMCapability.Tools,
                LLMCapability.ToolChoice,
            ),
            contextLength = 128_000,
            maxOutputTokens = 8_192,
        )
}

internal fun isEstimatedOpenAIModel(modelId: String): Boolean =
    OpenAIModels.models.none { model -> model.id == modelId.trim() }

internal fun openAIClient(connection: AgentProviderConnection): OpenAILLMClient = CompatibleOpenAILLMClient(
    apiKey = connection.apiKey,
    settings = OpenAIClientSettings(baseUrl = normalizeBaseUrl(connection.baseUrl)),
)

private val compatibleHttpClientFactory = ResponsesCompatibleHttpClientFactory(
    delegate = HttpClientFactoryResolver.resolve(),
)

private class CompatibleOpenAILLMClient(
    apiKey: String,
    private val settings: OpenAIClientSettings,
) : OpenAILLMClient(
    apiKey = apiKey,
    settings = settings,
    httpClientFactory = compatibleHttpClientFactory,
) {
    override suspend fun models(): List<LLModel> {
        val response = httpClient.get(
            path = settings.modelsPath,
            responseType = JsonObject::class,
        )
        return parseOpenAIModelIds(response).map(::resolveOpenAIModel)
    }
}

private class ResponsesCompatibleHttpClientFactory(
    private val delegate: KoogHttpClient.Factory,
) : KoogHttpClient.Factory {
    override fun create(
        clientName: String,
        baseUrl: String,
        headers: Map<String, String>,
        queryParameters: Map<String, String>,
        requestTimeoutMillis: Long,
        connectTimeoutMillis: Long,
        socketTimeoutMillis: Long,
        json: Json,
    ): KoogHttpClient = ResponsesCompatibleHttpClient(
        delegate = delegate.create(
            clientName = clientName,
            baseUrl = baseUrl,
            headers = headers,
            queryParameters = queryParameters,
            requestTimeoutMillis = requestTimeoutMillis,
            connectTimeoutMillis = connectTimeoutMillis,
            socketTimeoutMillis = socketTimeoutMillis,
            json = json,
        ),
        json = json,
    )
}

private class ResponsesCompatibleHttpClient(
    private val delegate: KoogHttpClient,
    private val json: Json,
) : KoogHttpClient by delegate {
    @OptIn(InternalSerializationApi::class)
    override suspend fun <T : Any, R : Any> post(
        path: String,
        requestBody: T,
        requestBodyType: kotlin.reflect.KClass<T>,
        responseType: kotlin.reflect.KClass<R>,
        parameters: Map<String, String>,
        headers: Map<String, String>,
    ): R {
        if (!path.trim('/').endsWith(RESPONSES_API_PATH) || responseType == String::class) {
            return delegate.post(path, requestBody, requestBodyType, responseType, parameters, headers)
        }
        val response = delegate.post(
            path = path,
            requestBody = requestBody,
            requestBodyType = requestBodyType,
            responseType = String::class,
            parameters = parameters,
            headers = headers,
        )
        return json.decodeFromString(responseType.serializer(), normalizeResponsesApiPayload(response))
    }
}

internal fun normalizeResponsesApiPayload(payload: String): String {
    val response = normalizeResponsesElement(Json.parseToJsonElement(payload)) as? JsonObject ?: return payload
    val normalized = response.toMutableMap()
    val instructions = response["instructions"] as? JsonPrimitive
    if (instructions?.isString == true) {
        normalized["instructions"] = JsonArray(listOf(instructions))
    }
    if (response["text"] == null || response["text"] == JsonNull) {
        normalized["text"] = JsonObject(emptyMap())
    }
    (response["usage"] as? JsonObject)?.let { usage ->
        normalized["usage"] = normalizeResponsesUsage(usage)
    }
    return JsonObject(normalized).toString()
}

private fun normalizeResponsesElement(element: JsonElement): JsonElement = when (element) {
    is JsonArray -> JsonArray(element.map(::normalizeResponsesElement))
    is JsonObject -> {
        val normalized = element.mapValues { (_, value) -> normalizeResponsesElement(value) }.toMutableMap()
        if ((normalized["type"] as? JsonPrimitive)?.contentOrNull == "output_text" && normalized["annotations"] == JsonNull) {
            normalized["annotations"] = JsonArray(emptyList())
        }
        if ((normalized["status"] as? JsonPrimitive)?.contentOrNull?.isBlank() == true) {
            normalized["status"] = JsonPrimitive("completed")
        }
        if ((normalized["effort"] as? JsonPrimitive)?.contentOrNull == "xhigh") {
            normalized["effort"] = JsonPrimitive("high")
        }
        JsonObject(normalized)
    }
    else -> element
}

private fun normalizeResponsesUsage(usage: JsonObject): JsonObject {
    val normalized = usage.toMutableMap()
    val inputTokens = usage["input_tokens"] ?: usage["prompt_tokens"] ?: JsonPrimitive(0)
    val outputTokens = usage["output_tokens"] ?: usage["completion_tokens"] ?: JsonPrimitive(0)
    normalized["input_tokens"] = inputTokens
    normalized["output_tokens"] = outputTokens
    normalized["total_tokens"] = usage["total_tokens"] ?: JsonPrimitive(
        inputTokens.primitiveInt() + outputTokens.primitiveInt(),
    )
    normalized["input_tokens_details"] = normalizeTokenDetails(
        usage["input_tokens_details"] as? JsonObject,
        "cached_tokens",
    )
    normalized["output_tokens_details"] = normalizeTokenDetails(
        usage["output_tokens_details"] as? JsonObject,
        "reasoning_tokens",
    )
    return JsonObject(normalized)
}

private fun normalizeTokenDetails(details: JsonObject?, requiredField: String): JsonObject {
    val normalized = details?.toMutableMap() ?: linkedMapOf()
    normalized.putIfAbsent(requiredField, JsonPrimitive(0))
    return JsonObject(normalized)
}

private fun JsonElement.primitiveInt(): Int = (this as? JsonPrimitive)?.intOrNull ?: 0

internal fun parseOpenAIModelIds(response: JsonObject): List<String> {
    val data = response["data"] as? JsonArray
        ?: error("上游模型响应缺少 data 数组")
    return data.mapNotNull(::modelId)
}

private fun modelId(value: JsonElement): String? = when (value) {
    is JsonObject -> (value["id"] as? JsonPrimitive)?.contentOrNull
    is JsonPrimitive -> value.contentOrNull
    else -> null
}?.trim()?.takeIf(String::isNotEmpty)

private fun normalizeBaseUrl(value: String): String = value.trim()
    .trimEnd('/')
    .removeSuffix("/v1")

private const val RESPONSES_API_PATH = "v1/responses"
