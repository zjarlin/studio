/*
 * 页面表单自然语言回填契约，复用结构化输出执行器，不绑定具体页面。
 */
package site.addzero.biz.system.agent.formfill

/** 表单字段可选项，供模型把自然语言原值映射到稳定标识。 */
data class PageFormFieldOption(
    val label: String? = null,
    val value: Any? = null,
    val aliases: List<String> = emptyList(),
)

/** 页面提交的可回填字段描述。 */
data class PageFormField(
    val field: String,
    val label: String? = null,
    val type: String? = null,
    val required: Boolean = false,
    val readonly: Boolean = false,
    val disabled: Boolean = false,
    val options: List<PageFormFieldOption> = emptyList(),
    val description: String? = null,
)

/** 单次页面表单回填请求。 */
data class PageFormFillRequest(
    val formKey: String,
    val formName: String,
    val modelConfigId: Long? = null,
    val userInput: String,
    val currentValues: Map<String, Any?> = emptyMap(),
    val fields: List<PageFormField> = emptyList(),
)

/** 已校验的回填结果及诊断信息。 */
data class PageFormFillResponse(
    val values: Map<String, Any?>,
    val filledFields: List<String>,
    val warnings: List<String>,
    val provider: String,
    val model: String,
)

/** 页面魔法棒统一调用的结构化表单回填服务。 */
fun interface PageFormFillService {
    suspend fun fill(request: PageFormFillRequest): PageFormFillResponse
}
