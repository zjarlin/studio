/**
 * 万能预览的业务编排：格式表、按名判渲染器、最近打开历史。
 *
 * 事务粒度与旧插件一致：每个 HTTP 请求一次事务（保存历史是「清理 + 写入 + 裁剪」
 * 三件事，必须在同一事务里）。
 *
 * ## 为什么历史存的是字节而不是文件引用
 *
 * 预览器的「重新打开」要在源文件已过期、或用户已没有源站读权限时仍然可用 ——
 * 存副本才能做到。代价是 30 天 / 100 条 / 256 MiB 三条上限，全部落在 `save` 里。
 */
import { di, inject, Single } from '@zjarlin/cordis-ext/backend'
import { GRM_DB, type Db } from '@zjarlin/tgm-ext/backend'
import { createHash } from 'node:crypto'
import {
    MAX_HISTORY_FILE_BYTES,
    MAX_INLINE_BYTES,
    PREVIEW_FORMATS,
    type PreviewCapabilities,
    type PreviewHistoryContent,
    type PreviewHistoryEntry,
    type PreviewHistorySave,
    type Renderer,
} from '../../shared/models.ts'
import { detectRenderer } from '../../shared/detect.ts'
import { inputError, missingRecord } from './errors.ts'
import {
    clearHistory,
    listHistory,
    pruneExpired,
    readHistory,
    removeHistory,
    saveHistory,
    type HistoryContext,
} from '../store/history-store.ts'

/** 历史内容的哈希：`sha256(name + \0 + bytes)` 的十六进制（旧插件同一算法）。 */
export function historyIdOf(name: string, bytes: Uint8Array): string {
    const hash = createHash('sha256')
    hash.update(Buffer.from(name, 'utf8'))
    hash.update(Buffer.from([0]))
    hash.update(bytes)
    return hash.digest('hex')
}

@Single()
export class PreviewService {
    constructor(@inject(GRM_DB) private readonly db: Db) { }

    capabilities(): PreviewCapabilities {
        return { formats: PREVIEW_FORMATS, maxInlineBytes: MAX_INLINE_BYTES }
    }

    detect(name: string): Renderer {
        return detectRenderer(name)
    }

    private context(): HistoryContext {
        return { db: this.db, now: () => Date.now() }
    }

    async list(tenantId: string, userId: string): Promise<PreviewHistoryEntry[]> {
        const ctx = this.context()
        return this.db.transaction(async (session) => {
            await pruneExpired(ctx, session)
            return listHistory(ctx, session, tenantId, userId)
        })
    }

    /**
     * 保存一条历史。
     *
     * `content` 是 base64（旧插件同口径：前端 `FileReader.readAsDataURL` 之后截掉前缀）。
     * 三处校验的文案逐字沿用旧插件：文件名 1..1024、mime ≤ 200、正文 ≤ 4 MiB。
     */
    async save(tenantId: string, userId: string, input: PreviewHistorySave): Promise<{ id: string }> {
        const name = typeof input?.name === 'string' ? input.name : ''
        const mime = typeof input?.mime === 'string' ? input.mime : ''
        const encoded = typeof input?.content === 'string' ? input.content : ''
        if (name.length === 0 || name.length > 1024 || mime.length > 200) {
            throw inputError('文件信息无效')
        }
        // base64 的长度上限按「解码后 4 MiB」反推（旧插件的 `(MAX + 2) / 3 * 4`）。
        if (encoded.length > (((MAX_HISTORY_FILE_BYTES + 2) / 3) * 4)) {
            throw inputError('历史文件超过 4 MiB 上限')
        }
        const bytes = Buffer.from(encoded, 'base64')
        if (bytes.byteLength > MAX_HISTORY_FILE_BYTES) {
            throw inputError('历史文件超过 4 MiB 上限')
        }
        const id = historyIdOf(name, bytes)
        const ctx = this.context()
        await this.db.transaction(async (session) => {
            await saveHistory(ctx, session, { tenantId, userId, name, mime, content: bytes }, id)
        })
        return { id }
    }

    async open(tenantId: string, userId: string, id: string): Promise<PreviewHistoryContent> {
        if (typeof id !== 'string' || id.length === 0) throw inputError('缺少预览历史 id')
        const ctx = this.context()
        const row = await this.db.transaction(async (session) =>
            readHistory(ctx, session, tenantId, userId, id),
        )
        if (row === null) throw missingRecord()
        return {
            id,
            name: row.name,
            mime: row.mime,
            content: Buffer.from(row.content).toString('base64'),
        }
    }

    async remove(tenantId: string, userId: string, id: string): Promise<void> {
        if (typeof id !== 'string' || id.length === 0) throw inputError('缺少预览历史 id')
        const ctx = this.context()
        await this.db.transaction(async (session) =>
            removeHistory(ctx, session, tenantId, userId, id),
        )
    }

    async clear(tenantId: string, userId: string): Promise<void> {
        const ctx = this.context()
        await this.db.transaction(async (session) =>
            clearHistory(ctx, session, tenantId, userId),
        )
    }
}
