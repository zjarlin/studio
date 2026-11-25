import { createApp, h, nextTick, type App } from "vue";
import ElementPlus from "element-plus";
import "element-plus/dist/index.css";
import AxiosConfigPanel from "../frontend/AxiosConfigPanel.vue";
import {
  createTranslator,
  defaultMessages,
} from "../frontend/messages.ts";
import type {
  RequestSender,
  StorageLike,
} from "../frontend/ports.ts";
import { useRequestConfiguration } from "../frontend/useRequestConfiguration.ts";

const STORAGE_KEY = "proof.request-configuration";
const t = createTranslator(defaultMessages);
const storageOperations: AxiosProofStorageOperation[] = [];
const values = new Map<string, string>();

const storage: StorageLike = {
  getItem(key) {
    const value = values.get(key) ?? null;
    storageOperations.push({ operation: "read", key });
    return value;
  },
  setItem(key, value) {
    values.set(key, value);
    storageOperations.push({ operation: "write", key, value });
  },
};

const request: RequestSender = {
  get: async () => {
    throw new Error("The browser proof must not send a request");
  },
  post: async () => {
    throw new Error("The browser proof must not send a request");
  },
  put: async () => {
    throw new Error("The browser proof must not send a request");
  },
  delete: async () => {
    throw new Error("The browser proof must not send a request");
  },
};

const proofRoot = document.querySelector<HTMLElement>("#app");
if (!proofRoot) throw new Error("Missing browser proof root element");
const root: HTMLElement = proofRoot;

let app: App | null = null;

async function mount() {
  app?.unmount();
  root.replaceChildren();
  app = createApp({
    render: () =>
      h(AxiosConfigPanel, {
        t,
        request,
        storage,
        storageKey: STORAGE_KEY,
        compact: true,
      }),
  });
  app.use(ElementPlus);
  app.mount(root);
  await nextTick();
}

window.__AXIOS_CONFIGURATION_PROOF__ = {
  componentSha256: __AXIOS_COMPONENT_SHA256__,
  mount,
  unmount() {
    app?.unmount();
    app = null;
    root.replaceChildren();
  },
  missingStorage() {
    try {
      useRequestConfiguration({
        t,
        request,
        storageKey: STORAGE_KEY,
        storage: undefined as unknown as StorageLike,
      });
      return null;
    } catch (error) {
      const failure = error as Error;
      return { name: failure.name, message: failure.message };
    }
  },
  storageOperations: () => structuredClone(storageOperations),
  storedValue: () => values.get(STORAGE_KEY) ?? null,
};
