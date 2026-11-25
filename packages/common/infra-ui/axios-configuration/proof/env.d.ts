/// <reference types="vite/client" />

declare const __AXIOS_COMPONENT_SHA256__: string;

interface AxiosProofStorageOperation {
  operation: "read" | "write";
  key: string;
  value?: string;
}

interface AxiosProofBridge {
  componentSha256: string;
  mount(): Promise<void>;
  unmount(): void;
  missingStorage(): { name: string; message: string } | null;
  storageOperations(): AxiosProofStorageOperation[];
  storedValue(): string | null;
}

interface Window {
  __AXIOS_CONFIGURATION_PROOF__: AxiosProofBridge;
  __AXIOS_LOCAL_STORAGE_AUDIT__: Array<{
    operation: "getItem" | "setItem" | "property";
    key?: string;
  }>;
}
