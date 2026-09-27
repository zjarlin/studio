const fs = require("node:fs");
const path = require("node:path");
const { createHash } = require("node:crypto");

function releaseOptions(platform, environment = process.env) {
  const mode = environment.DESKTOP_BUILD_MODE || "development";
  if (!["development", "release"].includes(mode)) {
    throw new Error("DESKTOP_BUILD_MODE must be development or release");
  }
  if (mode === "development") return { mode, args: [] };
  if (platform === "darwin") {
    const groups = [
      ["APPLE_ID", "APPLE_APP_SPECIFIC_PASSWORD", "APPLE_TEAM_ID"],
      ["APPLE_API_KEY", "APPLE_API_KEY_ID", "APPLE_API_ISSUER"],
      ["APPLE_KEYCHAIN_PROFILE"],
    ];
    // Match electron-builder's credential precedence, including partial groups.
    const group = groups.find((keys, index) => (index === 0 ? keys.slice(0, 2) : keys)
      .some((key) => environment[key]));
    if (!group || !group.every((key) => environment[key])) {
      throw new Error("macOS release requires a complete Apple notarization credential set; see README.md");
    }
    return { mode, args: ["-c.forceCodeSigning=true", "-c.mac.notarize=true"] };
  }
  return { mode, args: platform === "win32" ? ["-c.forceCodeSigning=true"] : [] };
}

function verifyRelease(platform, binary, directory, run) {
  if (platform === "darwin") {
    const app = path.resolve(binary, "../../..");
    run("codesign", ["--verify", "--deep", "--strict", app]);
    run("xcrun", ["stapler", "validate", app]);
    run("spctl", ["--assess", "--type", "execute", app]);
  } else if (platform === "win32") {
    const installers = fs.readdirSync(directory).filter((name) => name.endsWith(".exe"));
    if (installers.length === 0) throw new Error("Missing Windows installer");
    for (const file of [binary, ...installers.map((name) => path.join(directory, name))]) {
      const literal = "'" + file.replaceAll("'", "''") + "'";
      run("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command",
        "$ErrorActionPreference='Stop'; $s=Get-AuthenticodeSignature -LiteralPath " + literal +
        "; if ($s.Status -ne 'Valid') { throw 'Authenticode verification failed' }"]);
    }
  }
}

async function writeChecksums(directory) {
  const names = fs.readdirSync(directory).filter((name) => /\.(dmg|exe|AppImage)$/.test(name)).sort();
  if (names.length === 0) throw new Error("No native installer produced");
  const lines = [];
  for (const name of names) {
    const hash = createHash("sha256");
    for await (const chunk of fs.createReadStream(path.join(directory, name))) hash.update(chunk);
    lines.push(hash.digest("hex") + "  " + name);
  }
  fs.writeFileSync(path.join(directory, "SHA256SUMS"), lines.join("\n") + "\n");
}

module.exports = { releaseOptions, verifyRelease, writeChecksums };
