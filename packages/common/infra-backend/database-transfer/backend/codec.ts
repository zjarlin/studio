import { Buffer } from 'node:buffer'
import { DatabaseTransferError } from './errors.ts'
import type {
    DatabaseTransferJson,
    DatabaseTransferTaggedValue,
    DatabaseTransferValue
} from '../shared/index.ts'

const TAG = '$databaseTransferType'

/** 解码后交给方言适配器继续转换的运行时值。 */
export type DecodedDatabaseValue =
    | null
    | boolean
    | number
    | string
    | bigint
    | Date
    | Uint8Array
    | readonly DecodedDatabaseValue[]
    | { readonly [key: string]: DecodedDatabaseValue }

function invalidValue(path: string, message: string): DatabaseTransferError {
    return new DatabaseTransferError('unsupported-value', `${path} ${message}`)
}

function encodeJson(value: unknown, path: string, visiting: WeakSet<object>): DatabaseTransferJson {
    if (value === null || typeof value === 'boolean' || typeof value === 'string') {
        return value
    }
    if (typeof value === 'number') {
        if (!Number.isFinite(value)) {
            throw invalidValue(path, '包含 JSON 不支持的数值')
        }
        return value
    }
    if (typeof value !== 'object') {
        throw invalidValue(path, '不是可序列化的 JSON 值')
    }
    if (visiting.has(value)) {
        throw invalidValue(path, '包含循环引用')
    }
    visiting.add(value)
    try {
        if (Array.isArray(value)) {
            return value.map((item, index) => encodeJson(item, `${path}[${index}]`, visiting))
        }
        const encoded: Record<string, DatabaseTransferJson> = {}
        for (const [key, item] of Object.entries(value)) {
            if (item === undefined) {
                throw invalidValue(`${path}.${key}`, '不能是 undefined')
            }
            encoded[key] = encodeJson(item, `${path}.${key}`, visiting)
        }
        return encoded
    } finally {
        visiting.delete(value)
    }
}

/** 把当前驱动返回的单元格值转换成不会丢失类型的 JSON 值。 */
export function encodeDatabaseValue(value: unknown, path = 'value'): DatabaseTransferValue {
    if (value === null || typeof value === 'boolean' || typeof value === 'string') {
        return value
    }
    if (typeof value === 'number') {
        if (Number.isFinite(value)) {
            return value
        }
        return { [TAG]: 'number', value: String(value) }
    }
    if (typeof value === 'bigint') {
        return { [TAG]: 'bigint', value: value.toString() }
    }
    if (value instanceof Date) {
        if (Number.isNaN(value.getTime())) {
            throw invalidValue(path, '包含无效日期')
        }
        return { [TAG]: 'date', value: value.toISOString() }
    }
    if (value instanceof Uint8Array) {
        return { [TAG]: 'bytes', value: Buffer.from(value).toString('base64') }
    }
    if (value instanceof ArrayBuffer) {
        return {
            [TAG]: 'bytes',
            value: Buffer.from(new Uint8Array(value)).toString('base64')
        }
    }
    if (ArrayBuffer.isView(value)) {
        const view = new Uint8Array(value.buffer, value.byteOffset, value.byteLength)
        return { [TAG]: 'bytes', value: Buffer.from(view).toString('base64') }
    }
    if (typeof value === 'object') {
        return {
            [TAG]: 'json',
            value: encodeJson(value, path, new WeakSet())
        } as DatabaseTransferTaggedValue
    }
    throw invalidValue(path, `不支持类型 ${typeof value}`)
}

function decodeSpecialNumber(value: string, path: string): number {
    if (value === 'NaN') {
        return Number.NaN
    }
    if (value === 'Infinity') {
        return Number.POSITIVE_INFINITY
    }
    if (value === '-Infinity') {
        return Number.NEGATIVE_INFINITY
    }
    throw invalidValue(path, '包含未知的特殊数值')
}

function decodeTaggedValue(
    value: DatabaseTransferTaggedValue,
    path: string
): DecodedDatabaseValue {
    switch (value.$databaseTransferType) {
        case 'bigint':
            try {
                return BigInt(value.value)
            } catch (cause) {
                throw new DatabaseTransferError(
                    'unsupported-value',
                    `${path} 包含无效 bigint`,
                    { cause }
                )
            }
        case 'bytes':
            if (!/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(value.value)) {
                throw invalidValue(path, '包含无效 base64')
            }
            return new Uint8Array(Buffer.from(value.value, 'base64'))
        case 'date': {
            const date = new Date(value.value)
            if (Number.isNaN(date.getTime())) {
                throw invalidValue(path, '包含无效日期')
            }
            return date
        }
        case 'number':
            return decodeSpecialNumber(value.value, path)
        case 'json':
            return value.value as DecodedDatabaseValue
    }
}

/** 还原快照编码，供具体方言按目标列类型绑定参数。 */
export function decodeDatabaseValue(
    value: DatabaseTransferValue,
    path = 'value'
): DecodedDatabaseValue {
    if (
        value === null ||
        typeof value === 'boolean' ||
        typeof value === 'number' ||
        typeof value === 'string'
    ) {
        return value
    }
    return decodeTaggedValue(value, path)
}

/** 验证受信任快照里单元格编码的结构，不执行数据库绑定。 */
export function isDatabaseTransferValue(value: unknown): value is DatabaseTransferValue {
    if (
        value === null ||
        typeof value === 'boolean' ||
        typeof value === 'number' ||
        typeof value === 'string'
    ) {
        return true
    }
    if (!value || typeof value !== 'object' || Array.isArray(value)) {
        return false
    }
    const record = value as Record<string, unknown>
    const type = record[TAG]
    if (Object.keys(record).length !== 2 || !('value' in record)) {
        return false
    }
    if (type === 'json') {
        return record.value !== undefined
    }
    if (typeof record.value !== 'string') {
        return false
    }
    if (type === 'bigint') {
        return /^-?\d+$/.test(record.value)
    }
    if (type === 'number') {
        return ['NaN', 'Infinity', '-Infinity'].includes(record.value)
    }
    if (type === 'bytes') {
        return /^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(record.value)
    }
    if (type === 'date') {
        return !Number.isNaN(Date.parse(record.value))
    }
    return false
}
