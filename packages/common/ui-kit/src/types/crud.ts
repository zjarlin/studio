import type { AxiosPromise } from 'axios'
import type { DescriptionsSchema, FormSchema, Recordable, TableColumn } from './schema'

/**
 * 声明式 CRUD schema 的类型定义。
 *
 * 页面包（biz/system）只消费这里的类型；`useCrudSchemas` 的实现留在应用壳，
 * 因为它要渲染宿主自己的 DictTag 组件。
 */
export type CrudSchema = Omit<TableColumn, 'children'> & {
  /** 是否出现在查询条件里 */
  isSearch?: boolean
  search?: CrudSearchParams
  /** 是否出现在列表里 */
  isTable?: boolean
  table?: CrudTableParams
  /** 是否出现在表单里 */
  isForm?: boolean
  form?: CrudFormParams
  /** 是否出现在详情里 */
  isDetail?: boolean
  detail?: CrudDescriptionsParams
  children?: CrudSchema[]
  /** 字典类型 */
  dictType?: string
  /** 字典数据类型 */
  dictClass?: 'string' | 'number' | 'boolean'
}

export type CrudSearchParams = {
  show?: boolean
  api?: () => Promise<unknown>
  field?: string
} & Omit<FormSchema, 'field'>

export type CrudTableParams = {
  show?: boolean
  width?: number | string
  fixed?: 'left' | 'right'
} & Omit<FormSchema, 'field'>

export type CrudFormParams = {
  show?: boolean
  api?: () => AxiosPromise
} & Omit<FormSchema, 'field'>

export type CrudDescriptionsParams = {
  show?: boolean
} & Omit<DescriptionsSchema, 'field'>

export interface CrudSchemas {
  searchSchema: FormSchema[]
  tableColumns: TableColumn[]
  formSchema: FormSchema[]
  detailSchema: DescriptionsSchema[]
}

/** 便于表单/表格实现在不引入宿主类型时声明回调签名。 */
export type CrudRow = Recordable
