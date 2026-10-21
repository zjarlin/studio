import { computed, ref, shallowRef } from 'vue'
import type {
  MetadataColumn,
  MetadataField,
  MetadataOption,
  MetadataValue
} from './types'

export interface PageProperty {
  name: string
  label?: string | null
  description?: string | null
  type: string
  format?: string | null
  dictionaryCode?: string | null
  enumValues?: string[]
}

export interface PageQuery {
  propertyName: string
  parameterName: string
  label?: string | null
  description?: string | null
  type: string
  format?: string | null
  operator: string
  endParameterName?: string | null
  dictionaryCode?: string | null
  enumValues?: string[]
  stateValues?: string[]
}

export interface PageMetadata {
  version: number
  columns: PageProperty[]
  fields: PageProperty[]
  queryFields: PageQuery[]
}

export interface MetadataPageSource<Row> {
  metadata(): Promise<PageMetadata>
  page(params: Record<string, unknown>): Promise<{ list: Row[]; total: number }>
  options?(property: PageProperty): MetadataOption[] | undefined
}

/** 请求由宿主注入；序号隔离过期响应，查询、分页与重置集中编排。 */
export function useMetadataPage<Row>(source: MetadataPageSource<Row>) {
  const metadata = shallowRef<PageMetadata>()
  const rows = shallowRef<Row[]>([])
  const total = ref(0)
  const pageNo = ref(1)
  const pageSize = ref(10)
  const query = ref<Record<string, MetadataValue>>({})
  const loading = ref(false)
  const error = shallowRef<unknown>()
  let revision = 0

  const options = (property: PageProperty) =>
    source.options?.(property) ??
    (property.enumValues?.length
      ? property.enumValues.map((value) => ({ label: value, value }))
      : undefined)
  const columns = computed<MetadataColumn[]>(() =>
    (metadata.value?.columns ?? []).map((property) => ({
      name: property.name,
      label: property.label || property.description || property.name,
      options: options(property)
    }))
  )
  const queryFields = computed<MetadataField[]>(() => {
    const properties = [
      ...(metadata.value?.columns ?? []),
      ...(metadata.value?.fields ?? [])
    ]
    const seen = new Set<string>()
    return (metadata.value?.queryFields ?? [])
      .filter((field) => {
        if (seen.has(field.parameterName)) {
          return false
        }
        seen.add(field.parameterName)
        return true
      })
      .map((field) => {
        const property = properties.find(
          (value) => value.name === field.propertyName
        )
        const choices =
          options({
            ...property,
            name: field.propertyName,
            type: field.type,
            dictionaryCode: field.dictionaryCode ?? property?.dictionaryCode,
            enumValues: field.enumValues
          }) ??
          (field.stateValues?.length
            ? field.stateValues.map((value) => ({ label: value, value }))
            : undefined) ??
          (field.type === 'boolean'
            ? [
                { label: 'true', value: true },
                { label: 'false', value: false }
              ]
            : undefined)
        return {
          name: field.parameterName,
          label:
            field.label ||
            field.description ||
            property?.label ||
            field.parameterName,
          control: choices?.length
            ? 'select'
            : field.format === 'date'
              ? 'date'
              : field.format === 'date-time'
                ? 'datetime'
                : field.type === 'boolean'
                  ? 'boolean'
                  : (field.type === 'integer' && field.format !== 'int64') ||
                      field.type === 'number'
                    ? 'number'
                    : 'text',
          options: choices,
          endParameterName: field.endParameterName || undefined
        }
      })
  })

  const load = async (refreshMetadata = false) => {
    const current = ++revision
    loading.value = true
    error.value = undefined
    try {
      const descriptor =
        refreshMetadata || !metadata.value
          ? await source.metadata()
          : metadata.value
      if (descriptor.version !== 1) {
        throw new Error(
          `Unsupported page metadata version: ${descriptor.version}`
        )
      }
      if (current !== revision) {
        return
      }
      metadata.value = descriptor
      const allowed = new Set(
        descriptor.queryFields.flatMap((field) =>
          [field.parameterName, field.endParameterName].filter(Boolean)
        )
      )
      const values = Object.fromEntries(
        Object.entries(query.value).filter(
          ([name, value]) => allowed.has(name) && value !== '' && value != null
        )
      )
      const result = await source.page({
        ...values,
        pageNo: pageNo.value,
        pageSize: pageSize.value
      })
      if (current !== revision) {
        return
      }
      rows.value = result.list
      total.value = Number(result.total)
    } catch (cause) {
      if (current !== revision) {
        return
      }
      error.value = cause
      throw cause
    } finally {
      if (current === revision) {
        loading.value = false
      }
    }
  }
  const search = () => {
    pageNo.value = 1
    return load(true)
  }
  const reset = () => {
    query.value = {}
    return search()
  }
  return {
    metadata,
    rows,
    total,
    pageNo,
    pageSize,
    query,
    loading,
    error,
    columns,
    queryFields,
    load,
    search,
    reset
  }
}
