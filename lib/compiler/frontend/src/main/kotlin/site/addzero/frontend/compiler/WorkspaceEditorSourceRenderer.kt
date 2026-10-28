package site.addzero.frontend.compiler

import site.addzero.platform.lowcode.generator.LsiLowcodeDetailWorkspace
import site.addzero.platform.lowcode.generator.LowcodeModelMeta

internal fun renderReadOnlyWorkspaceOpen(model: LowcodeModelMeta): String = """
    |const open = async (id: EntityId) => {
    |  detail.value = undefined
    |  dialogVisible.value = true
    |  loading.value = true
    |  try {
    |    detail.value = await ${model.className}Api.get${model.className}(id)
    |    await loadActiveTab()
    |  } finally {
    |    loading.value = false
    |  }
    |}
""".trimMargin()

internal fun renderWorkspaceEditorState(model: LowcodeModelMeta): String = """
    |type WorkspaceMode = 'view' | 'create' | 'update'
    |
    |const emit = defineEmits<{ success: [id?: EntityId] }>()
    |const mode = ref<WorkspaceMode>('view')
    |const formRef = ref()
    |
    |const loadDetail = async (id: EntityId) => {
    |  loading.value = true
    |  try {
    |    detail.value = await ${model.className}Api.get${model.className}(id)
    |  } finally {
    |    loading.value = false
    |  }
    |}
    |
    |const handleFormSuccess = async (savedId?: EntityId) => {
    |  // 把新记录 id 交给父级：设备归属产品只能通过装配接口写入，父级需要这个 id。
    |  emit('success', savedId)
    |  if (savedId === undefined) {
    |    dialogVisible.value = false
    |    return
    |  }
    |  await loadDetail(savedId)
    |  mode.value = '${if ("UPDATE" in model.routeConfig!!.enabledOperations) "update" else "view"}'
    |  await loadActiveTab()
    |}
    |
    |const open = async (nextMode: WorkspaceMode, id?: EntityId, defaults?: Record<string, unknown>) => {
    |  activeTab.value = '${model.routeConfig?.detailWorkspace?.tabs?.firstOrNull()?.tabCode?.escapeTypescript().orEmpty()}'
    |  mode.value = nextMode
    |  detail.value = undefined
    |  dialogVisible.value = true
    |  if (id !== undefined) {
    |    await loadDetail(id)
    |    await loadActiveTab()
    |  }
    |  await nextTick()
    |  await formRef.value?.open(nextMode === 'view' ? 'update' : nextMode, id, defaults, detail.value)
    |}
""".trimMargin()

internal fun renderWorkspaceTitleState(
    model: LowcodeModelMeta,
    workspace: LsiLowcodeDetailWorkspace,
    editable: Boolean,
): String {
    val titlePath = workspace.summary.firstOrNull()?.propertyPath?.escapeTypescript()
    val titleValue = titlePath?.let { "displayValue(readValue(detail.value, '$it'))" }
        ?: "'${model.displayName.escapeTypescript()}'"
    val title = if (editable) {
        """
            |const workspaceTitle = computed(() => {
            |  if (mode.value === 'create') return '新增${model.displayName.escapeTypescript()}'
            |  return $titleValue
            |})
        """.trimMargin()
    } else {
        "const workspaceTitle = computed(() => $titleValue)"
    }
    val subtitle = workspace.summary.getOrNull(1)?.let { item ->
        val path = item.propertyPath.escapeTypescript()
        "const workspaceSubtitle = computed(() => detail.value ? '${item.label.escapeTypescript()}：' + displayValue(readValue(detail.value, '$path')) : '')"
    } ?: "const workspaceSubtitle = computed(() => '')"
    return "$title\n$subtitle"
}
