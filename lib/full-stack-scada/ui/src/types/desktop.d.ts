export interface CodeStudioSidecarEndpoint {
  id: string
  route: string
  origin: string
}

declare global {
  interface Window {
    __codeStudioSidecars?: CodeStudioSidecarEndpoint[]
  }
}
