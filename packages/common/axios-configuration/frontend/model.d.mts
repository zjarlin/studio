export type RequestMethod = "GET" | "POST" | "PUT" | "DELETE";

export interface KeyValueRow {
  key: string;
  value: string;
}

export interface RequestConfigInput {
  name: string;
  method: RequestMethod;
  url: string;
  headers: KeyValueRow[];
  params: KeyValueRow[];
  bodyText: string;
}

export interface RequestConfig extends RequestConfigInput {
  id: string;
  updatedAt: string;
}

export interface RequestConfigState {
  version: number;
  configs: RequestConfig[];
}

export interface RequestConfigStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

export interface RequestResult {
  status: string;
  durationMs: number | null;
  body: string;
  error: string;
}

export interface BuiltRequestOptions {
  url: string;
  mode: "api";
  headers: Record<string, string>;
  params: Record<string, string | string[]>;
  data?: unknown;
  /** 宿主 axios 包装器普遍允许附加自定义选项，保持这个请求袋可透传。 */
  [option: string]: unknown;
}

export const REQUEST_METHODS: RequestMethod[];

export class RequestConfigError extends Error {
  key: string;
  constructor(key: string);
}

export function createConfigInput(): RequestConfigInput;
export function createSeedState(): RequestConfigState;
export function validateStoredState(state: unknown): RequestConfigState;
export function saveConfig(
  state: RequestConfigState,
  input: RequestConfigInput,
  configId?: string | null,
  now?: Date,
): { state: RequestConfigState; id: string };
export function deleteConfig(
  state: RequestConfigState,
  configId: string,
): RequestConfigState;
export function readState(
  storage: RequestConfigStorage,
  key: string,
): RequestConfigState;
export function writeState(
  storage: RequestConfigStorage,
  key: string,
  state: RequestConfigState,
): void;
export function buildRequestOptions(
  input: RequestConfigInput,
): BuiltRequestOptions;
