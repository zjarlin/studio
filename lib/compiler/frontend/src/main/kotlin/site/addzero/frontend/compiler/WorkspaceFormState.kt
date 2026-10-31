package site.addzero.frontend.compiler

internal fun workspaceFormState(columns: Int, extraDraftValues: List<String>, readOnlySummary: Boolean, wideFields: Boolean): String {
    val draftValues = (listOf("formData.value") + extraDraftValues).joinToString()
    return """
        |// showTitle=false 时只保留保存/重置操作条：基本信息已由详情页签给出标题。
        |const props = withDefaults(defineProps<{ readonly?: boolean; record?: object; showTitle?: boolean }>(), { readonly: false, showTitle: true })
        |const { width } = useWindowSize()
        |// 屏幕越宽列数越多：基本资料与其余字段共用同一张栅格，宽屏不浪费横向空间。
        |const summaryColumns = computed(() => width.value < 720 ? 1 : width.value < 1100 ? Math.min(2, $columns) : $columns)
        |${if (wideFields) "// 长文本占两列：既不会挤成窄列，也不在栅格中间留空格。\nconst wideSpan = computed(() => Math.min(2, summaryColumns.value))" else ""}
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
