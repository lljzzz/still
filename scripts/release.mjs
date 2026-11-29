// Builds a signed release and, with --publish, puts it on GitHub.
//
//   node scripts/release.mjs             build into ./release, don't publish
//   node scripts/release.mjs --publish   build, then create the GitHub release
//   add --no-build to reuse the last build (e.g. publish exactly what you tested)
//
// Bump the version in package.json, src-tauri/Cargo.toml and
// src-tauri/tauri.conf.json, add a CHANGELOG.md section for it, commit and
// push first. The signing key is read from %USERPROFILE%\.tauri\still-updater.key
// (or TAURI_SIGNING_PRIVATE_KEY). Installed copies of Still only accept
// updates signed with it, so keep a backup somewhere safe.
//
// What gets published: Still.exe (runs without installing), the installer,
// SHA256SUMS.txt and latest.json, which installed copies read to find updates.
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const repo = "lljzzz/still";
const publish = process.argv.includes("--publish");
const build = !process.argv.includes("--no-build");
const version = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8")).version;
const tag = `v${version}`;
const run = (cmd, args, opts = {}) =>
  execFileSync(cmd, args, { cwd: root, stdio: "inherit", shell: process.platform === "win32", ...opts });

const conf = JSON.parse(fs.readFileSync(path.join(root, "src-tauri/tauri.conf.json"), "utf8"));
const cargo = fs.readFileSync(path.join(root, "src-tauri/Cargo.toml"), "utf8");
if (conf.version !== version || !cargo.includes(`version = "${version}"`))
  throw new Error(`package.json says ${version}; make tauri.conf.json and Cargo.toml match.`);
const changelog = fs.readFileSync(path.join(root, "CHANGELOG.md"), "utf8");
const section = changelog
  .replace(/\r\n/g, "\n")
  .split(/^## /m)
  .find((s) => s.split("\n")[0].trim() === version);
if (!section) throw new Error(`Add a "## ${version}" section to CHANGELOG.md first.`);
const notes = section.slice(section.indexOf("\n")).trim();

const keyFile = path.join(os.homedir(), ".tauri", "still-updater.key");
const env = { ...process.env };
if (!env.TAURI_SIGNING_PRIVATE_KEY) {
  if (!fs.existsSync(keyFile)) throw new Error(`No signing key at ${keyFile}.`);
  env.TAURI_SIGNING_PRIVATE_KEY = fs.readFileSync(keyFile, "utf8");
}
env.TAURI_SIGNING_PRIVATE_KEY_PASSWORD ??= "";

// Rust programs carry the paths of the source files they were built from,
// including your user folder and so your Windows user name. Write it as "~".
env.CARGO_ENCODED_RUSTFLAGS = [env.CARGO_ENCODED_RUSTFLAGS, `--remap-path-prefix=${os.homedir()}=~`]
  .filter(Boolean)
  .join("\x1f");

if (build) run("npx", ["tauri", "build"], { env });

const bundle = path.join(root, "src-tauri/target/release/bundle/nsis");
const setupBuilt = path.join(bundle, `Still_${version}_x64-setup.exe`);
const signature = fs.readFileSync(`${setupBuilt}.sig`, "utf8").trim();
const out = path.join(root, "release");
fs.rmSync(out, { recursive: true, force: true });
fs.mkdirSync(out);
const setup = `Still-${version}-Setup.exe`;
fs.copyFileSync(setupBuilt, path.join(out, setup));
fs.copyFileSync(path.join(root, "src-tauri/target/release/still.exe"), path.join(out, "Still.exe"));
const sums = ["Still.exe", setup]
  .map((f) => `${createHash("sha256").update(fs.readFileSync(path.join(out, f))).digest("hex")} *${f}`)
  .join("\n");
fs.writeFileSync(path.join(out, "SHA256SUMS.txt"), `${sums}\n`);
fs.writeFileSync(
  path.join(out, "latest.json"),
  JSON.stringify(
    {
      version,
      notes,
      pub_date: new Date().toISOString(),
      platforms: {
        "windows-x86_64": {
          signature,
          url: `https://github.com/${repo}/releases/download/${tag}/${setup}`,
        },
      },
    },
    null,
    2,
  ) + "\n",
);
fs.writeFileSync(
  path.join(out, "notes.md"),
  `**Download \`${setup}\`** to install Still. Installed copies update themselves from now on. ` +
    `\`Still.exe\` runs without installing, but can only tell you when there's a new version. ` +
    `Needs Windows 10 or 11 with the WebView2 runtime. The builds aren't code-signed yet, so ` +
    `SmartScreen may warn you the first time: "More info", then "Run anyway".\n\n` +
    `### What's new\n\n${notes}\n\n` +
    `Full history: [CHANGELOG.md](https://github.com/${repo}/blob/main/CHANGELOG.md)\n`,
);
console.log(`\nRelease files for ${tag} are in ./release`);

if (publish) {
  // gh is a real executable, so skip the shell (it would split the title).
  execFileSync("gh", [
    "release", "create", tag,
    "--repo", repo,
    "--title", `Still ${tag}`,
    "--notes-file", path.join(out, "notes.md"),
    ...["Still.exe", setup, "SHA256SUMS.txt", "latest.json"].map((f) => path.join(out, f)),
  ], { cwd: root, stdio: "inherit" });
  console.log(`Published https://github.com/${repo}/releases/tag/${tag}`);
}
