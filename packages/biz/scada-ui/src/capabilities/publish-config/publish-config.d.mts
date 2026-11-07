// Web 发布配置与实时帧（白皮书 §5.7.2）的公开契约。

export interface PublishConfig {
  serverAddr: string
  serverPort: number
  useWebPort: boolean
  webPort: number
  dbPort: number
  dbAddr: string
  httpOnly: boolean
  useCaFile: boolean
  execCyc: number
  runMode: string
  scaleMode: string
  textScaleMode: string
  pageTitle: string
  bodyBkColor: string
  bodyScroll: boolean
  alarmPostUsed: boolean
  bollMenuUsed: boolean
  settingsFile: string
  webLicenseLimit: number
  phoneLicenseLimit: number
}

export const PUBLISH_CONFIG_DEFAULTS: Readonly<PublishConfig>
export const RUN_MODES: string[]
export const SCALE_MODES: string[]

export function normalizePublishConfig(input?: Partial<PublishConfig> & Record<string, unknown>): PublishConfig
export function renderSettingJs(config: Partial<PublishConfig>): string
export function checkLicense(counts: { web?: number; phone?: number; tag?: number; instance?: number; iodrv?: number }, config?: Partial<PublishConfig>): {
  ok: boolean
  exceeded: string[]
  remaining: { web: number | null; phone: number | null }
}

export const FRAME_TYPES: { HEARTBEAT: 66; SCREEN: 1 }
export const FRAME_LOG_PREFIX: { SEND: string; RECV: string }
export const FRAME_CLOSE: string

export function encodeFrame(type: number, payload?: Record<string, unknown>): string
export function decodeFrame(text: string): { t: number | null; close: boolean; payload: Record<string, unknown> }
export function formatFrameLog(direction: string, text: string): string
