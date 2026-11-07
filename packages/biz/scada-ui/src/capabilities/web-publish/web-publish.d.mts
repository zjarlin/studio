// Web 发布（白皮书 §5.7.2）的公开契约。

export const SUPPORTED_BROWSERS: string[]
export const REQUIRED_CAPABILITIES: string[]
export const RENDER_TARGETS: { code: string; label: string; minWidth: number }[]

export interface BrowserAssessment {
  supported: boolean
  pluginRequired: boolean
  specialSettingsRequired: boolean
  knownBrowser: boolean
  missing: string[]
}

export function assessBrowser(browser: { name: string; version?: string; capabilities?: string[] }): BrowserAssessment

export interface PublishSession {
  ok: boolean
  reason: string
  transport: string | null
  target: string | null
  csEquivalent?: boolean
  viewport?: { width: number; height: number }
}

export function negotiateSession(
  browser: { name: string; capabilities?: string[] },
  options?: { websocketAvailable?: boolean; viewport?: { width: number; height: number } }
): PublishSession

export function verifyEquivalence(scene: { id: string; elements: { kind: string; key: string }[] }, options?: { forceDifference?: boolean }): { equivalent: boolean; scene: string; elements: number }

export function adaptLayout(targetCode: string, viewport?: { width: number }): { target: string; responsive: boolean; columns: number; scalable: boolean; minWidth: number; withinTarget: boolean }

export function publishCapabilities(): {
  transport: string[]
  languages: string[]
  pluginRequired: boolean
  specialSettingsRequired: boolean
  browsers: string[]
  targets: string[]
  brandAgnostic: boolean
}
