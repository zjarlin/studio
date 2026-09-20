import { messages as shellMessages } from './zh-CN'
import { messages as exampleMessages } from '@/features/examples/messages'

const messages: Record<string, string> = { ...shellMessages, ...exampleMessages }

export const t = (key: string): string => messages[key] ?? key
