export interface SimulatorPoint { identifier: string; address: string; value: unknown; writable: boolean; name: string; description: string; dataType?: string; writeAddress?: string }
export interface SerialConfiguration { mode: string; port: string; clientPort: string; baudRate: number; dataBits: number; stopBits: number; parity: string; virtualPortKey?: string }
export const serialDefaults = (): SerialConfiguration => ({ mode: 'virtual', port: '', clientPort: '', baudRate: 9600, dataBits: 8, stopBits: 1, parity: 'none' })
export interface SimulatorConfiguration { transport?: string; serial?: SerialConfiguration; protocol: string; host: string; port: number; unitId: number; points: SimulatorPoint[]; actions: unknown[]; events: unknown[]; mqtt?: { publishIntervalMillis: number; qos: number; retained: boolean } }
export interface SimulatorProtocol { transports: string[]; serverLibrary: string; clientDriverIds: string[]; code: string; name: string; addressExample: string; valueExample: unknown; dataTypes: string[]; addressHint: string; templates: { name: string; points: SimulatorPoint[] }[] }
export interface SimulatorStatus { id?: string; state: string; connectionString?: string; values: Record<string, unknown> }
export interface SimulatorReading { key: string; value?: unknown; quality: string; error?: string }
