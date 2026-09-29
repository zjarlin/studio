const fs = require("node:fs/promises");
const path = require("node:path");
const { randomBytes } = require("node:crypto");

async function readOptional(file) {
  try { return await fs.readFile(file); }
  catch (error) { if (error.code === "ENOENT") return undefined; throw error; }
}

// 使用 Electron 的系统凭据保护；没有可靠后端时才退回私有权限文件。
async function persistentSecret(directory, protection) {
  await fs.mkdir(directory, { recursive: true, mode: 0o700 });
  const plain = path.join(directory, "jwt-secret");
  const encrypted = path.join(directory, "jwt-secret.enc");
  const canEncrypt = protection?.isEncryptionAvailable() && protection.getSelectedStorageBackend?.() !== "basic_text";
  const encoded = await readOptional(encrypted);
  let secret;
  if (encoded) {
    if (!canEncrypt) throw new Error("System credential storage is unavailable; cannot unlock the desktop JWT key");
    secret = protection.decryptString(encoded);
  } else {
    secret = (await readOptional(plain))?.toString("utf8") ?? randomBytes(48).toString("base64url");
  }
  if (secret.length < 32) throw new Error("Invalid persistent JWT secret");
  if (canEncrypt) {
    if (!encoded) await fs.writeFile(encrypted, protection.encryptString(secret), { flag: "wx", mode: 0o600 });
    if (protection.decryptString(await fs.readFile(encrypted)) !== secret) throw new Error("JWT key encryption verification failed");
    await fs.rm(plain, { force: true });
  } else {
    try { await fs.writeFile(plain, secret, { flag: "wx", mode: 0o600 }); }
    catch (error) { if (error.code !== "EEXIST") throw error; }
    secret = await fs.readFile(plain, "utf8");
    if (process.platform !== "win32") await fs.chmod(plain, 0o600);
  }
  return secret;
}

module.exports = { persistentSecret };
