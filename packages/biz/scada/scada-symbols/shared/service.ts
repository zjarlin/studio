/**
 * npm registry 查询契约：图元源码包编辑器用它把「留空版本」解析成具体版本。
 *
 * 页面只认这个抽象类；真实请求在 `shared/api.ts`，传输层从容器取。
 */
export abstract class NpmRegistryService {
  /** 返回该包在 npm 上的最新版本；网络失败 / 响应不含版本时抛错。 */
  abstract latest(name: string, signal?: AbortSignal): Promise<string>
}
