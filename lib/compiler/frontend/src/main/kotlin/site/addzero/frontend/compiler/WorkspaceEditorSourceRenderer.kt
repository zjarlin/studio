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
    |const emit = defineEmits<{ success: [] }>()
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
    |const startEdit = async () => {
    |  if (detail.value?.id == null) return
    |  mode.value = 'update'
    |  await nextTick()
    |  await formRef.value?.open('update', detail.value.id)
    |}
    |
    |const handleFormSuccess = async (savedId?: EntityId) => {
    |  emit('success')
    |  if (savedId === undefined) {
    |    dialogVisible.value = false
    |    return
    |  }
    |  await loadDetail(savedId)
    |  mode.value = 'view'
    |  await loadActiveTab()
    |}
    |
    |const handleFormCancel = () => {
    |  if (detail.value?.id == null) {
    |    dialogVisible.value = false
    |  } else {
    |    mode.value = 'view'
    |  }
    |}
    |
    |const open = async (nextMode: WorkspaceMode, id?: EntityId, defaults?: Record<string, unknown>) => {
    |  mode.value = nextMode
    |  detail.value = undefined
    |  dialogVisible.value = true
    |  if (id !== undefined) {
    |    await loadDetail(id)
    |    await loadActiveTab()
    |  }
    |  if (nextMode !== 'view') {
    |    await nextTick()
    |    await formRef.value?.open(nextMode, id, defaults)
    |  }
    |}
""".trimMargin()

internal fun renderWorkspaceTitleState(
    model: LowcodeModelMeta,
    workspace: LsiLowcodeDetailWorkspace,
    editable: Boolean,
): String {
    val titlePath = workspace.summary.firstOrNull()?.propertyPath?.escapeTypescript()
    val titleValue = titlePath?.let { "displayValue(readValue(detail.value, '$it'))" }
        ?: "'${model.name.escapeTypescript()}'"
    val title = if (editable) {
        """
            |const workspaceTitle = computed(() => {
            |  if (mode.value === 'create') return '新增${model.name.escapeTypescript()}'
            |  if (mode.value === 'update') return '编辑${model.name.escapeTypescript()}'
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
