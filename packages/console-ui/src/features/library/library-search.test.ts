import { describe, expect, it } from 'vitest'
import type { LibraryView } from '@generated/openapi/models'

import { createLibrarySearchIndex, searchLibraryMetadata, type LibrarySearchResources } from './library-search'

describe('Library 元数据搜索', () => {
  it('跨资源搜索并返回对应功能页签', () => {
    const libraries = [{
      id: 1,
      code: 'order-center',
      displayName: '订单中心',
      version: 1,
      status: 1,
      spec: { description: '订单能力', packagePrefix: 'com.example.order', scanPackage: 'com.example.order' },
    }] as Array<NonNullable<LibraryView>>
    const resources = {
      features: [{ id: 11, libraryId: 1, featureCode: 'trade', name: '交易' }],
      models: [{
        id: 21,
        featureId: 11,
        modelCode: 'salesOrder',
        name: '销售订单',
        className: 'SalesOrder',
        tableName: 'sales_order',
        fields: [{ orderNo: 1, fieldCode: 'customerName', label: '客户名称', kotlinType: 'kotlin.String', dbColumn: 'customer_name', required: true }],
        queries: [{ orderNo: 1, queryCode: 'recentOrders', label: '最近订单' }],
        routeConfig: { path: '/sales-orders', customOperations: [{ operationCode: 'approve', name: '审批订单', method: 'POST', path: '/approve' }] },
      }],
      dtos: [{ featureId: 11, dtoCode: 'orderSummary', name: '订单摘要', className: 'OrderSummary', kind: 'OUTPUT' }],
      conventions: [{ id: 31, featureId: 11, fileCode: 'orderService', name: '订单服务', className: 'OrderService', kind: 'SERVICE', status: 1, packageName: 'com.example.order', contributorId: 'example' }],
      constants: [{ id: 41, featureId: 11, groupCode: 'order-status', objectName: 'OrderStatus', description: '订单状态', featurePackageName: 'com.example.order', contributorId: 'example' }],
      dictionaries: [{ id: 51, ownerModelId: 21, ownerModelCode: 'salesOrder', dictionaryCode: 'payment-method', name: '支付方式', generateEnum: true, enumStorage: 'STRING', status: 1 }],
      functions: [{ id: 61, featureId: 11, featurePackageName: 'com.example.order', contributorId: 'example', functionCode: 'order.total', name: '订单总额', body: 'price * count', language: 'JEXL', status: 1 }],
      contracts: [{ id: 71, featureId: 11, featurePackageName: 'com.example.order', contributorId: 'example', contractCode: 'order-events', name: '订单事件', packageName: 'com.example.order', className: 'OrderEvents', path: '/order-events', status: 1, version: 1 }],
    } as unknown as LibrarySearchResources

    const index = createLibrarySearchIndex(libraries, resources)

    expect(searchLibraryMetadata(index, 'customer name')[0]).toMatchObject({ category: '模型', tab: 'models', featureId: 11 })
    expect(searchLibraryMetadata(index, 'recent orders')[0]).toMatchObject({ category: '查询', tab: 'queries' })
    expect(searchLibraryMetadata(index, 'POST approve')[0]).toMatchObject({ category: 'Controller', tab: 'models' })
    expect(searchLibraryMetadata(index, '支付方式')[0]).toMatchObject({ category: '字典', tab: 'dictionaries' })
    expect(searchLibraryMetadata(index, 'order events')[0]).toMatchObject({ category: 'Service', tab: 'contracts' })
  })
})
