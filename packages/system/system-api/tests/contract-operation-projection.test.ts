import { describe, expect, test } from 'bun:test'
import {
  operationsOfContractConfig,
  type ContractOperationSpec,
} from '../backend/index.ts'

/**
 * 契约参数的 `typeRef` / `kotlinType` 投影。
 *
 * 冻结生成器的 `usesKtorDelegate()` 用这两个字段区分「标量类型化委托」与
 * 「DTO / 显式 Kotlin 类型参数」。投影丢掉它们时，`type: null` 的 DTO 参数会被
 * 默认成 `string` 并误走委托语义，空串行为与 JVM 分叉。
 */

function firstSpecOf(parameter: unknown): ContractOperationSpec {
  const specs = operationsOfContractConfig('CONTRACT:projectionProbe', {
    operations: [{
      operationCode: 'probe',
      name: '投影探针',
      path: '/probe',
      method: 'GET',
      transport: 'HTTP',
      authenticated: true,
      implementation: 'GENERATED',
      parameters: [parameter],
    }],
  }, 'operations')
  const spec = specs[0]
  if (spec === undefined) throw new Error('投影探针没有生成操作规格')
  return spec
}

describe('契约参数投影：typeRef / kotlinType', () => {
  test('保留 DTO 引用与递归 Kotlin 类型树', () => {
    const spec = firstSpecOf({
      name: 'input',
      location: 'QUERY',
      required: true,
      schema: {
        type: null,
        typeRef: { modelCode: 'device', dtoCode: null },
        kotlinType: {
          qualifiedName: 'kotlin.collections.List',
          nullable: true,
          arguments: [
            {
              qualifiedName: 'kotlin.Long',
              nullable: false,
              arguments: [],
            },
          ],
        },
      },
    })
    expect(spec.parameters[0]).toEqual({
      name: 'input',
      location: 'QUERY',
      required: true,
      // 契约 type 为 null 时仍按既有判据回退成 string，委托判据由 typeRef 拦住。
      type: 'string',
      format: null,
      itemsType: null,
      itemsFormat: null,
      typeRef: { modelCode: 'device', dtoCode: null },
      kotlinType: {
        qualifiedName: 'kotlin.collections.List',
        nullable: true,
        arguments: [
          {
            qualifiedName: 'kotlin.Long',
            nullable: false,
            arguments: [],
          },
        ],
      },
    })
  })

  test('缺失或坏形状的引用投影成 null，不影响其余参数', () => {
    const spec = firstSpecOf({
      name: 'plain',
      location: 'QUERY',
      required: false,
      schema: {
        type: null,
        typeRef: [],
        kotlinType: 'not-an-object',
      },
    })
    expect(spec.parameters[0]).toEqual({
      name: 'plain',
      location: 'QUERY',
      required: false,
      type: 'string',
      format: null,
      itemsType: null,
      itemsFormat: null,
      typeRef: null,
      kotlinType: null,
    })
  })

  test('空对象仍是非 null 引用，坏泛型参数被跳过', () => {
    const spec = firstSpecOf({
      name: 'edge',
      location: 'QUERY',
      required: false,
      schema: {
        type: null,
        typeRef: {},
        kotlinType: {
          qualifiedName: 'kotlin.collections.Map',
          nullable: false,
          arguments: [null, 'bad', {
            qualifiedName: 'kotlin.String',
            nullable: true,
            arguments: [],
          }],
        },
      },
    })
    const parameter = spec.parameters[0]
    expect(parameter?.typeRef).toEqual({ modelCode: null, dtoCode: null })
    expect(parameter?.kotlinType).toEqual({
      qualifiedName: 'kotlin.collections.Map',
      nullable: false,
      arguments: [
        {
          qualifiedName: 'kotlin.String',
          nullable: true,
          arguments: [],
        },
      ],
    })
  })
})
