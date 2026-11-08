package site.addzero.biz.iot.scada

/** 业务项目内的稳定资产身份；内容由对应的画面、变量或函数协议校验。 */
data class ScadaAsset(
    val id: String,
    val code: String,
    val name: String,
    val kind: String,
    val revision: String,
    val content: Map<String, Any?>,
)

data class ScadaAssetState(
    val initialized: Boolean,
    val revision: String,
    val assets: List<ScadaAsset>,
    val layout: Map<String, Any?>,
)

data class ScadaDrawingSave(
    val expectedRevision: String,
    val views: List<Map<String, Any?>>,
    val layout: Map<String, Any?>,
)

data class ScadaResourceSave(
    val id: String? = null,
    val expectedRevision: String,
    val code: String,
    val name: String,
    val kind: String,
    val content: Map<String, Any?>,
)

data class ScadaResourceDelete(val id: String, val expectedRevision: String)

data class ScadaResourceRestore(val id: String, val expectedRevision: String)

/** 回收站只返回摘要，避免一次读取多份大型资产内容。 */
data class ScadaArchivedAsset(val id: String, val code: String, val name: String, val kind: String, val revision: String)

data class ScadaArchivedAssetPage(val list: List<ScadaArchivedAsset>, val total: Long)

/**
 * 流程资产摘要：列表页只展示标识、名称、启用状态、修订和节点数。
 * 完整流程文档仍走 [ScadaAsset.content]，避免列表接口返回大对象。
 */
data class ScadaFlowSummary(
    val id: String,
    val code: String,
    val name: String,
    val revision: String,
    val nodeCount: Int,
)

/** 流程执行入参：调用方传入的初始变量，其余由节点求值产生。 */
data class ScadaFlowRunInput(val input: Map<String, Any?> = emptyMap())

enum class ScadaRuntimeActionType {
    WRITE_INPUT,
    WRITE_DEVICE,
    SET_VARIABLE,
    RUN_FLOW,
    RUN_SCRIPT,
    HTTP_REQUEST,
}

data class ScadaSecurityRequest(
    val scope: String,
    val action: String,
    val target: String,
)

/** 画面运行态提交给 JVM 宿主的受控动作；展示与导航动作仍由前端宿主处理。 */
data class ScadaRuntimeActionInput(
    val type: ScadaRuntimeActionType,
    val target: String? = null,
    /** HTTP_REQUEST 引用项目接口资产；与 target 二选一。 */
    val apiKey: String? = null,
    val value: Any? = null,
    val flowKey: String? = null,
    val scriptCode: String? = null,
    val screenCode: String? = null,
    val shapeId: String? = null,
    val security: ScadaSecurityRequest? = null,
)

data class ScadaRuntimeActionResult(
    val type: ScadaRuntimeActionType,
    val status: String = "COMPLETED",
    val output: Any? = null,
    val priority: Int? = null,
)

/**
 * 资源点表：批量维护的项目变量或函数文本；预览与提交使用同一份解析规则。
 * `deleteMissing` 为真时，点表中不再出现的现有资产会被归档；默认关闭，避免误删。
 */
data class ScadaTableInput(val text: String, val deleteMissing: Boolean = false)

data class ScadaTableSave(val expectedRevision: String, val text: String, val deleteMissing: Boolean = false)

data class ScadaTableExport(val text: String)

/** 点表计划的一行；动作取值 CREATE、UPDATE、UNCHANGED、DELETE 或 INVALID。 */
data class ScadaTableRowPlan(
    val line: Int,
    val code: String,
    val name: String,
    val action: String,
)

data class ScadaTableIssue(val line: Int, val code: String?, val message: String)

/** 计划只读；canSave 为 false 时提交会被拒绝，且不写任何资产。 */
data class ScadaTablePlan(
    val revision: String,
    val rows: List<ScadaTableRowPlan>,
    val issues: List<ScadaTableIssue>,
    val creates: Int,
    val updates: Int,
    val unchanged: Int,
    val deleted: Int,
    val invalid: Int,
    val canSave: Boolean,
)

/**
 * 工程导出包：一份可离线保存、可再导入的工程快照。
 * 引用统一写成位号/函数标识（而不是内部 ID），换项目重建时按标识重新绑定，
 * 因此导出包与内部主键、租户和项目无关，可以直接交付或迁移。
 */
data class ScadaBundle(
    val format: String,
    val version: Int,
    val revision: String,
    val exportedAt: Long,
    val assets: List<ScadaBundleAsset>,
    val layout: Map<String, Any?>,
)

data class ScadaBundleAsset(
    val code: String,
    val name: String,
    val kind: String,
    val content: Map<String, Any?>,
)

/** 导入结果：只回报可读的数量，内部身份不外泄。 */
data class ScadaBundleResult(
    val created: Int,
    val skipped: Int,
    val state: ScadaAssetState,
)

/**
 * 工程包导入计划：上传后先给用户看清会发生什么，再决定是否提交。
 * 计划是只读的，`canImport` 为 false 时提交也会被拒绝，因此界面与后端不会出现分歧。
 */
data class ScadaBundlePlan(
    val revision: String,
    val items: List<ScadaBundlePlanItem>,
    val creates: Int,
    val updates: Int,
    val skipped: Int,
    val conflicts: List<ScadaBundleConflict>,
    val canImport: Boolean,
)

/** 一行一项资产：动作取值 CREATE / UPDATE / SKIP / CONFLICT。 */
data class ScadaBundlePlanItem(
    val code: String,
    val name: String,
    val kind: String,
    val action: String,
    val reason: String? = null,
)

/** 冲突会阻止整包导入：类型不一致、标识重复、引用缺失或设备不属于当前项目。 */
data class ScadaBundleConflict(val code: String, val name: String, val reason: String)

/**
 * 资产变更历史的一条记录：谁、何时、把哪个资产改成了第几版。
 * 只读审计摘要；带内容快照的新记录可通过版本端点取回，恢复仍走普通保存。
 */
data class ScadaAssetChange(
    val id: String,
    val assetId: String,
    val code: String,
    val name: String,
    val kind: String,
    val action: String,
    val revision: String,
    val operatorId: String?,
    val changedAt: String,
    /** 该次写入的资产内容摘要（规范化 JSON 的 SHA-256 前 16 位）；两版摘要相同说明内容未变。 */
    val digest: String? = null,
    /** 该次写入的内容字节数，用于辨认改动规模；列表不返回原文。 */
    val contentBytes: Int? = null,
    /** 旧迁移没有保存原文，只有带快照的历史记录可以恢复。 */
    val restorable: Boolean = false,
)

data class ScadaAssetChangePage(val list: List<ScadaAssetChange>, val total: Long)

/** 一次变更写入时的资产内容；恢复时仍走当前资产的正常保存和修订校验。 */
data class ScadaAssetVersion(
    val changeId: String,
    val assetId: String,
    val code: String,
    val name: String,
    val kind: String,
    val revision: String,
    val content: Map<String, Any?>,
)
