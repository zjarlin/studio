import { cloneDeep, merge } from 'lodash-es'
import { h, reactive } from 'vue'

import { eachTree, filterTree, treeMap } from '@studio/common/infra/tree-kit/shared/index.ts'
import { useI18n } from '@zjarlin/i18n/host'
import DictTag from '../components/dict-tag/DictTag.vue'
import { getBoolDictOptions, getDictOptions, getIntDictOptions } from '../host'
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

/**
 * 声明式 CRUD schema 展开器：把一份 `CrudSchema[]` 摊平成
 * 搜索项 / 表格列 / 表单字段 / 详情字段四套配置。
 *
 * 实现在 ui-kit，而不是留在应用壳：它只依赖 ui-kit 自己的类型、`@zjarlin/tree-kit` 的树工具、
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
                const res = await searchSchemaItem.api()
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
    const tableColumns = treeMap<CrudSchema, TableColumn>(crudSchema, {
        conversion: (schema: CrudSchema): TableColumn | undefined => {
            // `isTable: false` 是「这一条不进表格」。命中分组节点时按整组处理：分组的意义就是它下面的
            // 子列，藏了组却把子列摊出来，等于用一张没有表头的表从别处接管这份声明。旧实现在这里
            // 返回空对象并保留子列，结果是一个空标题分组——同样是错的，只是错得看不出来。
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
            } as TableColumn
        }
    })

    // 只保留有 `field` 的列。分组表头的父级没有 `field`，但它的子列命中就会被 `filterTree` 带回来；
    // 子列全被过滤掉时 `filterTree` 也不会留一个空 `children` 的空壳列。
    return filterTree(tableColumns, (data) => !!data.field)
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
                const res = await formSchemaItem.api()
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
