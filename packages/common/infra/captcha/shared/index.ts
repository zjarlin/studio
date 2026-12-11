import type { Component } from 'vue'

/** 本地交互只通知完成或取消，不产生身份凭证。 */
export abstract class CaptchaService {
  abstract readonly dialog: Component<{ onVerified?: () => void; onCancel?: () => void }>
  abstract issue(): SliderChallenge
}

export interface SliderChallenge {
  readonly target: number
  readonly height: number
  check(offset: number): 'matched' | 'missed' | 'expired'
}

export * from './server-captcha.ts'
