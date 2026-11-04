const { contextBridge } = require("electron");

function decodeBase64Url(value) {
  const normalized = value.replaceAll("-", "+").replaceAll("_", "/");
  const padded = normalized + "=".repeat((4 - (normalized.length % 4)) % 4);
  const binary = atob(padded);
  const bytes = Uint8Array.from(binary, (character) => character.charCodeAt(0));
  return new TextDecoder().decode(bytes);
}

try {
  const argument = process.argv.find((value) => value.startsWith("--code-studio-sidecars="));
  const encoded = argument ? argument.slice("--code-studio-sidecars=".length) : "";
  const endpoints = encoded ? JSON.parse(decodeBase64Url(encoded)) : [];
  contextBridge.exposeInMainWorld("__codeStudioSidecars", Object.freeze(endpoints.map((entry) => Object.freeze({
    id: entry.id, route: entry.route, origin: entry.origin,
  }))));
} catch (error) {
  contextBridge.exposeInMainWorld("__codeStudioSidecars", Object.freeze([]));
}
