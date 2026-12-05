import { describe, expect, test } from 'bun:test'
import type { RequestClient, RequestOptions } from '@zjarlin/http/contract'
import { HttpIotDeviceService } from '../shared/http-service.ts'

/**
 * 批量删除的请求形状。
 *
 * 评审原本写「`deleteIotDeviceList` 端点已有，前端接上即可」。核代码时发现
 * `deleteMany()` 发的是 `?ids=1,2`，而后端照 JVM 的 `List<Long>` 判据把逗号形式
 * 判为 **400**。只加勾选框不修这一行，等于把「30 次确认弹窗」换成「一次稳定失败」。
 *
 * 宿主 axios 的 `qs.stringify({ allowDots: true })` 会把数组展开成 `ids[0]=1`，
 * 同样读不到值，所以这里钉住的是**请求 URL 本身**：必须是重复键，不能是逗号串，
 * 也不能是方括号下标。
 */
describe('批量删除查询参数', () => {
  function capture(): { client: RequestClient; calls: RequestOptions[] } {
    const calls: RequestOptions[] = []
    const record = async (options: RequestOptions) => {
      calls.push(options)
      return true
    }
    const client = {
      get: record,
      post: record,
      postOriginal: record,
      put: record,
      delete: record,
      download: record,
      upload: record
    } as unknown as RequestClient
    return { client, calls }
  }

  function queryOf(call: RequestOptions): URLSearchParams {
    return new URL(call.url, 'http://localhost').searchParams
  }

  test('设备批量删除在 URL 上发重复键', async () => {
    const { client, calls } = capture()
    const service = new HttpIotDeviceService(client)
    await service.deleteIotDeviceList(['101', '202'])
    expect(calls).toHaveLength(1)
    const target = new URL(calls[0]!.url, 'http://localhost')
    expect(target.pathname).toBe('/iot/device/delete-list')
    expect(target.searchParams.getAll('ids')).toEqual(['101', '202'])
    expect(calls[0]!.params).toBeUndefined()
    expect(calls[0]!.url).not.toContain('ids[0]')
    expect(calls[0]!.url).not.toContain('101,202')
  })

  test('产品批量删除同样是重复键', async () => {
    const { client, calls } = capture()
    const service = new HttpIotDeviceService(client)
    await service.deleteIotProductList(['303'])
    expect(calls[0]!.url.split('?')[0]).toBe('/iot/product/delete-list')
    expect(queryOf(calls[0]!).getAll('ids')).toEqual(['303'])
  })

  test('数字编号转成十进制字符串，不走 Number 丢精度', async () => {
    const { client, calls } = capture()
    const service = new HttpIotDeviceService(client)
    const snowflake = 2126779607663988736n
    await service.deleteIotDeviceList([snowflake])
    expect(queryOf(calls[0]!).getAll('ids')).toEqual(['2126779607663988736'])
  })
})
