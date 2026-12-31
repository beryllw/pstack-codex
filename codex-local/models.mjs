import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";

const read = path => JSON.parse(readFileSync(path, "utf8"));
const object = value => value && typeof value === "object" && !Array.isArray(value);
export const validName = s => typeof s === "string" && /^[a-zA-Z0-9][a-zA-Z0-9._:/+-]{0,159}$/.test(s);
export const isTier = model => /^(auto|ultra|pro|standard|confidential)$/i.test(model);
const reviewRoles = ["review", "quick-review", "cross-judge"];

export function loadConfig() {
  const base = read(join(import.meta.dirname, "models.json"));
  const file = join(homedir(), ".config/pstack-codex/models.json");
  const user = existsSync(file) ? read(file) : {};
  if (!object(user) || base.version !== 1 || (user.version ?? 1) !== 1 ||
      Object.keys(user).some(k => !["version", "models", "roles"].includes(k)) ||
      ["models", "roles"].some(k => k in user && !object(user[k])))
    throw Error("Invalid models.json (expected version 1, models and/or roles)");
  const models = { ...base.models };
  for (const [alias, patch] of Object.entries(user.models ?? {})) {
    if (!object(patch) || !validName(alias)) throw Error("Invalid model override");
    models[alias] = { ...models[alias], ...patch };
  }
  for (const [alias, spec] of Object.entries(models)) {
    if (!validName(alias) || alias === "inherit" || !["codex", "qoder"].includes(spec.provider) ||
        !validName(spec.model) || ("effort" in spec && !validName(spec.effort)) ||
        Object.keys(spec).some(k => !["provider", "model", "effort"].includes(k)))
      throw Error(`Invalid model settings for ${alias}`);
  }
  const roles = { ...base.roles, ...user.roles };
  for (const [role, choices] of Object.entries(roles)) {
    if (!Object.hasOwn(base.roles, role) || !Array.isArray(choices) || !choices.length ||
        choices.some(a => typeof a !== "string" || (a !== "inherit" && !Object.hasOwn(models, a))))
      throw Error(`Invalid role or unknown model in ${role}`);
    const external = choices.filter(a => models[a]?.provider === "qoder").length;
    const expected = reviewRoles.includes(role) || role === "interrogate" ? 1 : 0;
    const panel = role === "interrogate" || role === "arena";
    if (external !== expected || (panel ? choices.length < 2 : choices.length !== 1) ||
        (role === "orchestrator" && choices[0] !== "inherit"))
      throw Error(`Invalid assignments for ${role}. Qoder is review-only.`);
  }
  return { models, roles };
}

export function resolveRole(config, role) {
  if (!Object.hasOwn(config.roles, role)) throw Error(`Unknown role: ${role}`);
  return config.roles[role].map(alias => alias === "inherit"
    ? { alias, provider: "codex" } : { alias, ...config.models[alias] });
}

// Run from an empty directory. Never pass review content in argv, logs or errors.
export function runQoder(args, input, timeout = 20000) {
  const cwd = mkdtempSync(join(tmpdir(), "pstack-qoder-"));
  try {
    const result = spawnSync("qodercli", ["--strict-mcp-config", "--tools", "", ...args], {
      cwd, input, timeout, killSignal: "SIGKILL", encoding: "utf8", maxBuffer: 2 ** 20,
    });
    if (result.error) throw Error(`Qoder unavailable (${result.error.code})`);
    if (result.status !== 0) {
      const message = result.stderr + result.stdout;
      const reason = /not logged in|qodercli login/i.test(message) ? "login required"
        : /ENOTFOUND|EAI_AGAIN|ECONNREFUSED|ETIMEDOUT/.test(message) ? "network unavailable"
        : `exit ${result.status ?? result.signal}`;
      throw Error(`Qoder unavailable (${reason})`);
    }
    return result.stdout.trim();
  } finally {
    rmSync(cwd, { recursive: true, force: true });
  }
}

export function qoderModels() {
  const [header, ...rows] = runQoder(["--list-models"]).split(/\r?\n/).map(s => s.trim());
  if (!/^MODEL\b/i.test(header)) throw Error("Unrecognized Qoder catalog. Check qodercli --list-models");
  const entries = [];
  for (const row of rows) {
    // The name passed to --model may be localized, e.g. 旗舰（Ultra） (mode-...).
    // Keep account-specific IDs transient and strip UI markers such as "vision".
    const id = row.match(/\((mode-[\w-]+)\)/)?.[1];
    const label = row.replace(/^[▼▶❯✓●]\s*/, "").replace(/\s+\(mode-[\w-]+\)/, "");
    const tier = label.match(/^[\p{Script=Han}]+\s*[（(]([A-Za-z][\w-]*)[）)]/u);
    const model = tier?.[1] ?? label.split(/\s+/)[0];
    if (validName(model)) entries.push({ model, ...(tier && { display: tier[0] }), id });
  }
  if (!entries.length) throw Error("Empty Qoder catalog");
  return entries;
}

// A local catalog is only a hint. The active Codex host decides what can spawn.
function catalog(config) {
  const home = process.env.CODEX_HOME || join(homedir(), ".codex");
  const cache = ["models_cache.json", "models_cache.codex_work_desktop.json"]
    .map(name => join(home, name)).find(existsSync);
  const providers = {};
  const issues = [];
  const active = new Set(Object.values(config.roles).flat());
  const unavailable = [];
  if (isTier(config.models[config.roles["cross-judge"][0]].model))
    issues.push("cross-judge requires a named model with a known vendor");
  for (const provider of ["codex", "qoder"]) {
    try {
      if (provider === "codex" && !cache) throw Error("No local Codex catalog");
      const entries = provider === "codex"
        ? read(cache).models.filter(m => m.visibility === "list")
          .map(m => ({ model: m.slug, efforts: m.supported_reasoning_levels?.map(e => e.effort) }))
        : qoderModels().map(({ id, ...entry }) => entry);
      providers[provider] = entries;
      for (const [alias, spec] of Object.entries(config.models)) {
        if (spec.provider !== provider) continue;
        const found = entries.find(row => row.model === spec.model);
        if (!found && !active.has(alias)) unavailable.push(alias);
        else if (!found) issues.push(`${alias}: ${spec.model} absent from ${provider} catalog`);
        else if (spec.effort && found.efforts && !found.efforts.includes(spec.effort))
          issues.push(`${alias}: unsupported effort ${spec.effort}`);
        if (found) (found.aliases ??= []).push(alias);
      }
    } catch (e) {
      issues.push(`${provider}: ${e.message}`);
    }
  }
  return { providers, issues, unavailable };
}

if (import.meta.main) {
  try {
    const [command, arg, ...rest] = process.argv.slice(2);
    const config = loadConfig();
    let result;
    if (!rest.length && command === "resolve" && arg) result = resolveRole(config, arg);
    else if (!rest.length && command === "check" && arg === "--offline") result = config;
    else if (!arg && ["list", "check"].includes(command)) {
      result = catalog(config);
      if (command === "check" && result.issues.length) process.exitCode = 1;
    } else throw Error("Usage: models.mjs resolve ROLE | list | check [--offline]");
    console.log(JSON.stringify(result, null, 2));
  } catch (e) {
    console.error(e.message);
    process.exitCode = 1;
  }
}
