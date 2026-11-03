import type { FormRule } from '@form-create/element-ui'
import type { MetadataField } from './types'

type MetadataRule = FormRule & {
  field: string
  title: string
  props?: Record<string, unknown>
}

const SELECT_CONTROLS = new Set(['select', 'boolean'])

const optionsFor = (field: MetadataField) =>
  field.options ??
  (field.control === 'boolean'
    ? [
        { label: 'true', value: true },
        { label: 'false', value: false }
      ]
    : undefined)

const fieldRule = (field: MetadataField, fieldName: string, title: string): MetadataRule => {
  if (field.options || SELECT_CONTROLS.has(field.control ?? '')) {
    return {
      type: 'select',
      field: fieldName,
      title,
      options: optionsFor(field) ?? [],
      props: { clearable: true, placeholder: '全部' }
    }
  }
  if (field.control === 'number') {
    return {
      type: 'inputNumber',
      field: fieldName,
      title,
      props: { controlsPosition: 'right' }
    }
  }
  if (field.control === 'date' || field.control === 'datetime') {
    return {
      type: 'datePicker',
      field: fieldName,
      title,
      props: {
        type: field.control,
        valueFormat: field.control === 'date' ? 'YYYY-MM-DD' : 'YYYY-MM-DD HH:mm:ss',
        clearable: true
      }
    }
  }
  return {
    type: 'input',
    field: fieldName,
    title,
    props: { clearable: true }
  }
}

/** 元数据查询字段只映射为 form-create rule；取数、分页和权限仍由宿主编排。 */
export function metadataQueryRules(fields: MetadataField[]): MetadataRule[] {
  return fields.flatMap((field) => {
    const rules = [fieldRule(field, field.name, field.label)]
    if (field.endParameterName) {
      rules.push(fieldRule(field, field.endParameterName, `${field.label}（结束）`))
    }
    return rules
  })
}

export function metadataQueryOption(
  searchLabel: string,
  resetLabel: string,
  loading = false
): Record<string, unknown> {
  return {
    form: { inline: true, labelWidth: 'auto' },
    submitBtn: { innerText: searchLabel, type: 'primary', loading },
    resetBtn: { show: true, innerText: resetLabel }
  }
}
