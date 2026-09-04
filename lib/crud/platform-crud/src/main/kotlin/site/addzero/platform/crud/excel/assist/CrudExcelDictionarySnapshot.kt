package site.addzero.platform.crud.excel.assist

import site.addzero.platform.crud.excel.model.CrudExcelDictionaryOption

internal class CrudExcelDictionarySnapshot(
    optionsByCode: Map<String, List<CrudExcelDictionaryOption>>,
) {
    private val optionsByCode = optionsByCode.mapValues { (_, options) ->
        options.filter { option -> option.value.isNotBlank() && option.label.isNotBlank() }
            .distinctBy(CrudExcelDictionaryOption::value)
    }

    fun labels(code: String): List<String> =
        optionsByCode[code].orEmpty().map(CrudExcelDictionaryOption::label).distinct()

    fun findLabel(code: String, value: String): String? =
        optionsByCode[code].orEmpty().firstOrNull { option -> option.value == value }?.label

    fun normalize(code: String, rawValue: String, columnTitle: String): String {
        val value = rawValue.trim()
        val options = optionsByCode[code].orEmpty()
        if (options.any { option -> option.value == value }) {
            return value
        }
        val matches = options.filter { option -> option.label == value }
        if (matches.size > 1) {
            throw IllegalArgumentException("Excel 列 $columnTitle 的字典标签 '$value' 对应多个值")
        }
        return matches.singleOrNull()?.value ?: value
    }

    companion object {
        val EMPTY = CrudExcelDictionarySnapshot(emptyMap())
    }
}
