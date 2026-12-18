import { describe, expect, test } from 'bun:test'
import {
    decodeDatabaseValue,
    encodeDatabaseValue,
    parseDatabaseTransfer,
    serializeDatabaseTransfer,
    type DatabaseTransferDocument
} from '../backend/index.ts'

describe('数据库快照值编码', () => {
    test('JSON 文本往返后仍能还原二进制、日期、bigint 和特殊数值', () => {
        const date = new Date('2026-12-18T01:02:03.000Z')
        const encoded = [
            encodeDatabaseValue(new Uint8Array([0, 255, 17])),
            encodeDatabaseValue(date),
            encodeDatabaseValue(9_223_372_036_854_775_807n),
            encodeDatabaseValue(Number.NaN),
            encodeDatabaseValue({ nested: ['ok', { count: 2 }] })
        ]
        const document: DatabaseTransferDocument = {
            format: 'zjarlin.database-transfer',
            version: 1,
            dialect: 'sqlite',
            exportedAt: '2026-12-18T01:02:03.000Z',
            tables: [{ schema: 'main', name: 'sample', columns: ['a', 'b', 'c', 'd', 'e'], rows: [encoded] }]
        }
        const parsed = parseDatabaseTransfer(serializeDatabaseTransfer(document))
        const row = parsed.tables[0]?.rows[0]
        if (!row) {
            throw new Error('测试快照缺少数据行')
        }
        const cell = (index: number) => {
            const value = row[index]
            if (value === undefined) {
                throw new Error(`测试快照缺少第 ${index} 列`)
            }
            return value
        }
        expect([...(decodeDatabaseValue(cell(0)) as Uint8Array)]).toEqual([0, 255, 17])
        expect(decodeDatabaseValue(cell(1))).toEqual(date)
        expect(decodeDatabaseValue(cell(2))).toBe(9_223_372_036_854_775_807n)
        expect(Number.isNaN(decodeDatabaseValue(cell(3)))).toBeTrue()
        expect(decodeDatabaseValue(cell(4))).toEqual({ nested: ['ok', { count: 2 }] })
    })

    test('拒绝普通对象伪装成编码单元格', () => {
        const document: DatabaseTransferDocument = {
            format: 'zjarlin.database-transfer',
            version: 1,
            dialect: 'sqlite',
            exportedAt: '2026-12-18T01:02:03.000Z',
            tables: [{
                schema: 'main',
                name: 'sample',
                columns: ['value'],
                rows: [[{ plain: true } as never]]
            }]
        }
        expect(() => serializeDatabaseTransfer(document)).toThrow('无效单元格')
    })
})
