/**
 * 契约操作完成装配后内核消失：请求仍应按平台语义回 404。
 *
 * 装配期只注册当时有内核的操作，但 `RouteApp` 的路由表是静态的，处理器却在每次
 * 请求时重新查注册表。若两次读取之间注册表被清空，已注册的端点仍应返回平台
 * notFound/404。这里走真实的 `RouteApp.handle()`，同时钉住错误形状、语义和状态码。
 */
import { describe, expect, test } from 'bun:test'
import { isPlatformError, type HttpContext } from '@zjarlin/platform-http-contract/shared'
import {
  contractOperationHandlerOf,
  registerContractOperation,
  registeredContractOperationKeys,
  resetContractOperationsForTests,
  type ContractOperationDb,
  type ContractOperationHandler,
  type ContractOperationSpec,
} from '@zjarlin/system-api/backend'
import { ContractOperationController } from '../backend/controller/contract-operation-controller.ts'
import { bindContractCatalog } from '../backend/contract-snapshot.ts'

const ADMIN: HttpContext = {
  principal: { userId: 1, userType: 2, tenantId: '2002', permissions: [], roles: [] },
  visitTenantId: '2002',
}

const OPERATION: ContractOperationSpec = {
  contractKey: 'CONTRACT:missingHandlerProbe',
  operationCode: 'missingHandler',
  path: '/iot/fault-alarm/missing-handler',
  method: 'GET',
  name: '内核装配后消失的探针',
  description: null,
  transport: 'HTTP',
  implementation: 'GENERATED',
  authenticated: true,
  parameters: [],
  requestBody: null,
}

const HANDLER: ContractOperationHandler = async () => ({ reached: true })

interface RegistryEntry {
  readonly contractKey: string
  readonly operationCode: string
  readonly handler: ContractOperationHandler
}

/** 注册表是进程级单例：清空前留下原快照，用例结束后逐条恢复。 */
function registrySnapshot(): readonly RegistryEntry[] {
  const entries: RegistryEntry[] = []
  for (const operationKey of registeredContractOperationKeys()) {
    const separator = operationKey.indexOf('#')
    if (separator < 0) throw new Error(`无法解析契约操作注册键 ${operationKey}`)
    const contractKey = operationKey.slice(0, separator)
    const operationCode = operationKey.slice(separator + 1)
    const handler = contractOperationHandlerOf(contractKey, operationCode)
    if (handler === undefined) throw new Error(`注册表列出的契约操作 ${operationKey} 没有内核`)
    entries.push({ contractKey, operationCode, handler })
  }
  return entries
}

function restoreRegistry(entries: readonly RegistryEntry[]): void {
  resetContractOperationsForTests()
  for (const entry of entries) {
    registerContractOperation(entry.contractKey, entry.operationCode, entry.handler)
  }
}

describe('契约操作在装配后失去内核', () => {
  test('`RouteApp.handle()` 抛出平台 notFound/404', async () => {
    const originalRegistry = registrySnapshot()
    const snapshot = {
      catalog: new Map(),
      descriptors: [],
      skipped: [],
      operations: [OPERATION],
    } as never
    const unbind = bindContractCatalog(snapshot)
    try {
      resetContractOperationsForTests()
      registerContractOperation(OPERATION.contractKey, OPERATION.operationCode, HANDLER)

      const controller = new ContractOperationController(
        { operations: [OPERATION] } as never,
        {} as ContractOperationDb as never,
      )
      const app = controller.routeApps[0]
      if (app === undefined) throw new Error('契约操作没有装配出 RouteApp')

      // 路由已经装好，模拟处理器随后从进程级注册表消失。
      resetContractOperationsForTests()
      const request = new Request('http://route.test/iot/fault-alarm/missing-handler')

      const error = await app.handle({
        request,
        path: '/iot/fault-alarm/missing-handler',
        query: new URLSearchParams(),
        context: ADMIN,
      }).then(() => undefined, (caught: unknown) => caught)

      expect(isPlatformError(error)).toBe(true)
      if (!isPlatformError(error)) return
      expect(error.kind).toBe('notFound')
      expect(error.status).toBe(404)
      expect(error.message).toBe('请求资源不存在')
    } finally {
      unbind()
      restoreRegistry(originalRegistry)
    }
  })
})
