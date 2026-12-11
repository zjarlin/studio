/**
 * 契约**表单元数据**服务：在请求期读取表单契约与字典，再交给纯投影。
 *
 * 表单目录在装配期计算，与 CRUD 目录共享同一次 `lowcode_runtime_contract` 一次读取，
 * 但两者的收录范围不同：CRUD 目录只收 `CONTRACT_CRUD_MODELS`，表单目录收全部
 * `MODEL:*` 行。`iotScadaAsset` 这类 `enabledOperations: []` 的手写资源因此可以
 * 查询表单字段，同时不会凭空得到一条 CRUD 端点。
 *
 * 字典要在请求期查：它属于运行期可维护的数据，不能固化成装配期快照。一次请求只
 * 收集可见字段上的字典码并发起一次批量查询，避免逐字段往返。
 */

import { inject, Single } from '@zjarlin/cordis-ext/backend'
import { GRM_DB, type Db } from '@zjarlin/tgm-ext/backend'
import { platformError } from '@zjarlin/platform-http-contract/shared'
import { ContractCatalogHolder } from '../contract-snapshot.ts'
import {
  formOptionOf,
  type ContractFormOption,
  type ContractFormSpec,
} from '../model/contract-form.ts'
import { dictionaryOptionsOf } from './dictionary.ts'

/** 本服务只读表单目录与字典，不暴露任何写入口。 */
type ContractFormDb = Pick<Db, 'queries'>

/** 表单元数据服务。 */
@Single()
export class ContractFormService {
  constructor(
    @inject(GRM_DB) private readonly db: ContractFormDb,
    @inject(ContractCatalogHolder) private readonly holder: ContractCatalogHolder,
  ) {}

  /** 按模型码生成 Avue 表单 option；缺模型码与未知模型分别对应 400 / 404。 */
  async formOption(modelCode: string): Promise<ContractFormOption> {
    const normalizedModelCode = modelCode.trim()
    if (normalizedModelCode === '') {
      throw platformError('validation', '缺少模型编码')
    }
    const spec = this.holder.formCatalog.get(normalizedModelCode)
    if (spec === undefined) {
      throw platformError('notFound', `契约模型 ${normalizedModelCode} 不存在`)
    }
    const dictionaries = await dictionaryOptionsOf(this.db, dictionaryCodesOf(spec))
    return formOptionOf(spec, dictionaries)
  }
}

/** 一份表单契约里所有可见字段引用的字典码（去重后交给一次批量查询）。 */
function dictionaryCodesOf(spec: ContractFormSpec): readonly string[] {
  return [...new Set(
    spec.properties
      .filter((property) => property.formVisible)
      .flatMap((property) => property.dictionaryCode === null ? [] : [property.dictionaryCode]),
  )]
}
