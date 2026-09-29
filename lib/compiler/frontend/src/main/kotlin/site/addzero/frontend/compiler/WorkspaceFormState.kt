package site.addzero.frontend.compiler

internal fun workspaceFormState(columns: Int, extraDraftValues: List<String>, readOnlySummary: Boolean): String {
    val draftValues = (listOf("formData.value") + extraDraftValues).joinToString()
    return """
        |const props = withDefaults(defineProps<{ readonly?: boolean; record?: object }>(), { readonly: false })
        |const { width } = useWindowSize()
        |const summaryColumns = computed(() => width.value < 760 ? 1 : width.value < 1200 ? Math.min(2, $columns) : $columns)
        |const expandedSections = ref<string[]>([])
        |const savedDraft = ref('')
        |const formReady = ref(false)
        |const captureDraft = () => JSON.stringify([$draftValues])
        |const rememberDraft = async () => {
        |  await nextTick()
        |  savedDraft.value = captureDraft()
        |}
        |const beforeLeave = async (): Promise<boolean> => {
        |  if (formLoading.value) return false
        |  if (!formReady.value || props.readonly || captureDraft() === savedDraft.value) return true
        |  try {
        |    await message.confirm('基本信息尚未保存，确认放弃修改？')
        |    return true
        |  } catch {
        |    return false
        |  }
        |}
        |const resetForm = async () => {
        |  if (await beforeLeave()) await open(formType.value, editingId.value)
        |}
        |${if (readOnlySummary) summaryReader() else ""}
    """.trimMargin()
}

private fun summaryReader(): String = """
        |const readSummary = (path: string): string => {
        |  const value = path.split('.').reduce<unknown>((value, key) => {
        |    return value && typeof value === 'object' ? (value as Record<string, unknown>)[key] : undefined
        |  }, props.record ?? formData.value)
        |  return value == null || value === '' ? '-' : String(value)
        |}
    """.trimMargin()
