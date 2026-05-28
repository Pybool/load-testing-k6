// k6-runner.js
// Reads .env and runs k6 with all vars passed as --env flags
// Works on any k6 version, any OS

const { execSync } = require("child_process")
const fs            = require("fs")
const path          = require("path")

const scriptArg = process.argv[2]
if (!scriptArg) {
  console.error("Usage: node k6-runner.js <dist/path/to/script.js>")
  process.exit(1)
}

// ── Load .env ─────────────────────────────────────────────────────────────────
const envFile = path.resolve(process.cwd(), ".env")
if (!fs.existsSync(envFile)) {
  console.error(`.env not found at ${envFile}`)
  process.exit(1)
}

const envArgs = []

fs.readFileSync(envFile, "utf8")
  .split("\n")
  .forEach((line) => {
    // Strip carriage returns (Windows line endings)
    line = line.replace(/\r$/, "").trim()

    // Skip blank lines and comments
    if (!line || line.startsWith("#")) return

    const idx = line.indexOf("=")
    if (idx < 0) return

    const key   = line.substring(0, idx).trim()
    const value = line.substring(idx + 1).trim()
                      .replace(/^["']|["']$/g, "") // strip surrounding quotes

    envArgs.push(`--env ${key}=${value}`)
  })

// ── Build and run k6 command ──────────────────────────────────────────────────
const cmd = [
  "k6 run",
  envArgs.join(" "),
  scriptArg,
].join(" ")

console.log(`Loaded ${envArgs.length} vars from .env`)
console.log(`Running: ${scriptArg}\n`)

try {
  execSync(cmd, { stdio: "inherit" })
} catch (err) {
  process.exit(err.status ?? 1)
}