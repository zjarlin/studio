import { h, reactive } from 'vue'
import type { AxiosPromise } from 'axios'
import { merge, cloneDeep } from 'lodash-es'

import { DictTag } from '../components/DictTag'
import { getBoolDictOptions, getDictOptions, getIntDictOptions, useI18n } from '../host'
import type {
  ComponentOptions,
  ComponentProps,
  CrudSchema,
  CrudSchemas,
  DescriptionsSchema,
  FormSchema,
  Recordable,
  TableColumn
} from '../types'
import { eachTree, filter, treeMap } from '../utils/tree'

/**
 * 声明式 CRUD schema 展开器：把一份 `CrudSchema[]` 摊平成
 * 搜索项 / 表格列 / 表单字段 / 详情字段四套配置。
 *
 * 实现在 ui-kit，而不是留在应用壳：它只依赖 ui-kit 自己的类型、tree 工具、
 * 字典端口与 DictTag，任何用这套 schema 的应用都能直接复用。
 * 词条走宿主注入的 i18n 端口，包内不读壳的 vue-i18n 实例。
 */
export type AllSchemas = CrudSchemas

export const useCrudSchemas = (
  crudSchema: CrudSchema[]
): {
  allSchemas: AllSchemas
} => {
  const { t } = useI18n()

  const allSchemas = reactive<AllSchemas>({
    searchSchema: [],
    tableColumns: [],
    formSchema: [],
    detailSchema: []
  })

  allSchemas.searchSchema = filterSearchSchema(crudSchema, allSchemas, t)
  allSchemas.tableColumns = filterTableSchema(crudSchema)
  allSchemas.formSchema = filterFormSchema(crudSchema, allSchemas, t)
  allSchemas.detailSchema = filterDescriptionsSchema(crudSchema)

  return { allSchemas }
}

type Translate = (key: string) => string

/** 给 options 补上词条：字典项与接口返回的下拉项都走同一条规则。 */
const filterOptions = (options: Recordable, t: Translate, labelField?: string) => {
  return options?.map((v: Recordable) => {
    if (labelField) {
      v['labelField'] = t(v.labelField)
    } else {
      v['label'] = t(v.label)
    }
    return v
  })
}

/** 按 field 找到已生成的那一项，把接口返回的 options 填进去。 */
const applyRemoteOptions = (
  list: FormSchema[],
  field: string,
  res: unknown,
  t: Translate,
  labelField?: string
) => {
  const index = list.findIndex((item) => item.field === field)
  if (index === -1) return
  const target = list[index]
  if (!target?.componentProps) return
  target.componentProps.options = filterOptions(res as Recordable, t, labelField)
}

// 过滤 Search 结构
const filterSearchSchema = (
  crudSchema: CrudSchema[],
  allSchemas: AllSchemas,
  t: Translate
): FormSchema[] => {
  const searchSchema: FormSchema[] = []
  const searchRequestTask: Array<() => Promise<void>> = []

  eachTree(crudSchema, (schemaItem: CrudSchema) => {
    if (!(schemaItem?.isSearch || schemaItem.search?.show)) return

    let component = schemaItem?.search?.component || 'Input'
    let componentProps: ComponentProps = {}
    if (schemaItem.dictType) {
      const options: ComponentOptions[] = [{ label: '全部', value: '' }]
      getDictOptions(schemaItem.dictType).forEach((dict) => {
        options.push(dict)
      })
      componentProps = { options }
      if (!schemaItem.search?.component) component = 'Select'
    }

    const searchSchemaItem = merge(
      {
        component,
        ...schemaItem.search,
        field: schemaItem.field,
        label: schemaItem.search?.label || schemaItem.label
      },
      { componentProps }
    )

    if (searchSchemaItem.api) {
      searchRequestTask.push(async () => {
        const res = await (searchSchemaItem.api as () => AxiosPromise)()
        if (res) {
          applyRemoteOptions(
            allSchemas.searchSchema,
            searchSchemaItem.field,
            res,
            t,
            searchSchemaItem.componentProps.optionsAlias?.labelField
          )
        }
      })
    }

    // 删除不必要的字段
    delete searchSchemaItem.show
    searchSchema.push(searchSchemaItem)
  })

  for (const task of searchRequestTask) {
    task()
  }
  return searchSchema
}

// 过滤 table 结构
const filterTableSchema = (crudSchema: CrudSchema[]): TableColumn[] => {
  const tableColumns = treeMap<CrudSchema>(crudSchema, {
    conversion: (schema: CrudSchema) => {
      if (schema?.isTable === false || schema?.table?.show === false) return undefined
      // 有字典但没有自定义 formatter 时，用 DictTag 渲染原始值。
      if (!schema.formatter && schema.dictType) {
        schema.formatter = (_: Recordable, __: TableColumn, cellValue: any) => {
          return h(DictTag, { type: schema.dictType!, value: cellValue })
        }
      }
      return {
        ...schema.table,
        ...schema
      }
    }
  })

  // 第一次过滤会有 undefined，所以需要二次过滤
  return filter<TableColumn>(tableColumns as TableColumn[], (data) => {
    if (data.children === void 0) {
      delete data.children
    }
    return !!data.field
  })
}

// 过滤 form 结构
const filterFormSchema = (
  crudSchema: CrudSchema[],
  allSchemas: AllSchemas,
  t: Translate
): FormSchema[] => {
  const formSchema: FormSchema[] = []
  const formRequestTask: Array<() => Promise<void>> = []

  eachTree(crudSchema, (schemaItem: CrudSchema) => {
    if (schemaItem?.isForm === false || schemaItem?.form?.show === false) return

    let component = schemaItem?.form?.component || 'Input'
    let defaultValue: any = ''
    if (schemaItem.form?.value) {
      defaultValue = schemaItem.form?.value
    } else if (component === 'InputNumber') {
      defaultValue = 0
    }

    let componentProps: ComponentProps = {}
    if (schemaItem.dictType) {
      const options: ComponentOptions[] = []
      if (schemaItem.dictClass === 'number') {
        getIntDictOptions(schemaItem.dictType).forEach((dict) => options.push(dict))
      } else if (schemaItem.dictClass === 'boolean') {
        getBoolDictOptions(schemaItem.dictType).forEach((dict) => options.push(dict))
      } else {
        getDictOptions(schemaItem.dictType).forEach((dict) => options.push(dict))
      }
      componentProps = { options }
      if (!schemaItem.form?.component) component = 'Select'
    }

    const formSchemaItem = merge(
      {
        component,
        value: defaultValue,
        ...schemaItem.form,
        field: schemaItem.field,
        label: schemaItem.form?.label || schemaItem.label
      },
      { componentProps }
    )

    if (formSchemaItem.api) {
      formRequestTask.push(async () => {
        const res = await (formSchemaItem.api as () => AxiosPromise)()
        if (res) {
          applyRemoteOptions(
            allSchemas.formSchema,
            formSchemaItem.field,
            res,
            t,
            formSchemaItem.componentProps.optionsAlias?.labelField
          )
        }
      })
    }

    // 删除不必要的字段
    delete formSchemaItem.show
    formSchema.push(formSchemaItem)
  })

  for (const task of formRequestTask) {
    task()
  }
  return formSchema
}

// 过滤 descriptions 结构
const filterDescriptionsSchema = (crudSchema: CrudSchema[]): DescriptionsSchema[] => {
  const descriptionsSchema: DescriptionsSchema[] = []

  eachTree(crudSchema, (schemaItem: CrudSchema) => {
    if (schemaItem?.isDetail === false || schemaItem.detail?.show === false) return

    const descriptionsSchemaItem = {
      ...schemaItem.detail,
      field: schemaItem.field,
      label: schemaItem.detail?.label || schemaItem.label
    }
    if (schemaItem.dictType) {
      descriptionsSchemaItem.dictType = schemaItem.dictType
    }
    if (schemaItem.detail?.dateFormat || schemaItem.formatter == 'formatDate') {
      descriptionsSchemaItem.dateFormat =
        schemaItem.detail?.dateFormat ?? 'YYYY-MM-DD HH:mm:ss'
    }

    // 删除不必要的字段
    delete descriptionsSchemaItem.show

    descriptionsSchema.push(descriptionsSchemaItem)
  })

  return descriptionsSchema
}

/** 把指定 field 的列提到最前面。 */
export const sortTableColumns = (tableColumns: TableColumn[], field: string) => {
  const fieldIndex = tableColumns.findIndex((item) => item.field === field)
  if (fieldIndex <= 0) return
  const fieldColumn = cloneDeep(tableColumns[fieldIndex])
  tableColumns.splice(fieldIndex, 1)
  tableColumns.unshift(fieldColumn)
}
