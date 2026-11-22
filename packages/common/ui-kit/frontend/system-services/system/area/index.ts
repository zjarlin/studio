import type { SystemTransport } from '../../transport.ts'

// 获得地区树

// 获得 IP 对应的地区名

/**
 * createAreaApi：把协议绑定到调用方注入的传输实例。
 * 不读取模块级请求单例，两个宿主上下文可以各自持有独立服务。
 */
export function createAreaApi(transport: SystemTransport) {
  const request = transport

  const getAreaTree = async () => {
    return await request.get({ url: '/system/area/tree' })
  }

  const getAreaByIp = async (ip: string) => {
    return await request.get({ url: '/system/area/get-by-ip?ip=' + ip })
  }

  return {
    getAreaTree,
    getAreaByIp,
  }
}
