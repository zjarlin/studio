// 底座版本信息。前端值在构建期由 vite.config.ts 从 package.json 与 git 注入；
// 后端值经 /api/about 返回，两处不一致即说明前端静态资源或后端镜像没有一起更新。
declare const __STD_BUILD_VERSION__: string
declare const __STD_BUILD_COMMIT__: string
declare const __STD_BUILD_TIME__: string

export interface AboutInfo {
  version: string
  commit: string
  buildTime: string
}

export const frontendAbout: AboutInfo = {
  version: typeof __STD_BUILD_VERSION__ === 'string' ? __STD_BUILD_VERSION__ : 'dev',
  commit: typeof __STD_BUILD_COMMIT__ === 'string' ? __STD_BUILD_COMMIT__ : '',
  buildTime: typeof __STD_BUILD_TIME__ === 'string' ? __STD_BUILD_TIME__ : '',
}

export function aboutText(info: AboutInfo | null): string {
  if (!info) return '读取中…'
  const parts = [info.version]
  if (info.commit) parts.push(info.commit)
  if (info.buildTime) parts.push(info.buildTime)
  return parts.filter(Boolean).join(' · ')
}

export function sameBuild(a: AboutInfo | null, b: AboutInfo | null): boolean {
  if (!a || !b) return true
  return a.version === b.version && a.commit === b.commit
}


export async function fetchBackendAbout(): Promise<AboutInfo> {
  const response = await fetch('/api/about')
  if (!response.ok) throw Error(String(response.status))
  return await response.json() as AboutInfo
}
