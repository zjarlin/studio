import type { Plugin } from '@deepseek-ai/cordis'
import { HOST_DICT, type HostDictPort } from '../shared/index.ts'
import { getDictMap, getDictOptions, loadDictOptions } from '@ui-kit/utils/dict'

declare module '@deepseek-ai/cordis' {
  interface Context {
    'host:dict': { readonly value: HostDictPort }
  }
}

export default {
  name: 'system-dict/options',
  inject: ['di'],
  apply(ctx) {
    ctx.di.bindInstance(HOST_DICT, { getDictMap, getDictOptions, loadDictOptions })
  }
} satisfies Plugin
