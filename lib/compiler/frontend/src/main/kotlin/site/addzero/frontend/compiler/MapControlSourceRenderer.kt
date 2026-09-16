package site.addzero.frontend.compiler

import site.addzero.platform.lowcode.generator.LowcodeFieldMeta

internal data class MapBinding(
    val address: LowcodeFieldMeta,
    val longitude: LowcodeFieldMeta,
    val latitude: LowcodeFieldMeta,
) {
    val fieldCodes = setOf(address.fieldCode, longitude.fieldCode, latitude.fieldCode)

    fun renderControl(activeExpression: String? = null): String {
        val requiredAttribute = if (listOf(address, longitude, latitude).any(LowcodeFieldMeta::required)) {
            "\n      required"
        } else {
            ""
        }
        val activeBinding = activeExpression?.let { " :active=\"$it\"" }.orEmpty()
        return """
        |    <AMap
        |      v-if="!formLoading"$activeBinding
        |      ref="addressMapRef"
        |      class="w-100%"$requiredAttribute
        |      :lnglat="{ address: formData.${address.fieldCode} ?? '', lng: formData.${longitude.fieldCode} ?? null, lat: formData.${latitude.fieldCode} ?? null }"
        |    />
        """.trimMargin()
    }

    fun renderState(): String =
        "const addressMapRef = ref<{ form: { address?: string; lng?: number | string | null; lat?: number | string | null } }>()"

    fun renderSync(): String = """
        |  const mapForm = addressMapRef.value?.form
        |  if (mapForm) {
        |    if (mapForm.address !== undefined) formData.value.${address.fieldCode} = mapForm.address
        |    const mapLongitude = mapForm.lng === '' || mapForm.lng == null ? undefined : Number(mapForm.lng)
        |    const mapLatitude = mapForm.lat === '' || mapForm.lat == null ? undefined : Number(mapForm.lat)
        |    if (mapLongitude === undefined || Number.isFinite(mapLongitude)) {
        |      formData.value.${longitude.fieldCode} = mapLongitude
        |    }
        |    if (mapLatitude === undefined || Number.isFinite(mapLatitude)) {
        |      formData.value.${latitude.fieldCode} = mapLatitude
        |    }
        |  }
    """.trimMargin()

    fun renderValidation(): String = buildList {
        if (address.required) {
            add("  if (!String(formData.value.${address.fieldCode} ?? '').trim()) {")
            add("    message.error('${address.label.escapeTypescript()}不能为空')")
            add("    return")
            add("  }")
        }
        listOf(longitude, latitude).filter(LowcodeFieldMeta::required).forEach { field ->
            add("  if (formData.value.${field.fieldCode} == null) {")
            add("    message.error('${field.label.escapeTypescript()}不能为空')")
            add("    return")
            add("  }")
        }
    }.joinToString("\n")
}

internal fun resolveMapBinding(fields: List<LowcodeFieldMeta>): MapBinding? {
    val mapFields = fields.filter { field -> field.normalizedFormControl() == "map" }
    if (mapFields.isEmpty()) return null
    require(mapFields.size == 1 && mapFields.single().fieldCode == MAP_ADDRESS_FIELD) {
        "map 控件必须唯一配置在 $MAP_ADDRESS_FIELD 字段"
    }
    val fieldsByCode = fields.associateBy(LowcodeFieldMeta::fieldCode)
    return MapBinding(
        address = mapFields.single(),
        longitude = requireNotNull(fieldsByCode[MAP_LONGITUDE_FIELD]) {
            "map 控件缺少 $MAP_LONGITUDE_FIELD 字段"
        },
        latitude = requireNotNull(fieldsByCode[MAP_LATITUDE_FIELD]) {
            "map 控件缺少 $MAP_LATITUDE_FIELD 字段"
        },
    )
}

private const val MAP_ADDRESS_FIELD = "address"
private const val MAP_LONGITUDE_FIELD = "longitude"
private const val MAP_LATITUDE_FIELD = "latitude"
