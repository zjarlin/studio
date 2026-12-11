export const DEMO_NOTICE: string
export interface DemoRequestOptions {
  url: string
  params?: object
  data?: unknown
}
export interface DemoTransport {
  request(method: string, options: DemoRequestOptions): Promise<unknown>
}
export function parseRequest(options: DemoRequestOptions): {
  path: string
  params: Record<string, unknown>
  data: unknown
}
export function createDemoTransport(options: {
  storage: Pick<Storage, 'getItem' | 'setItem'>
  menus?: import('@zjarlin/navigation/catalog.mjs').MenuRecord[]
  storageKey: string
}): DemoTransport
