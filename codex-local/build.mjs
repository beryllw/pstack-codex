// Build a local Codex marketplace without changing either upstream plugin tree.
import { execFileSync } from "node:child_process";
import { existsSync, lstatSync, mkdirSync, readFileSync, readdirSync, renameSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";

const here = import.meta.dirname;
const root = dirname(here);
const source = join(root, "pstack");
const dest = join(here, "dist");
if (existsSync(join(root, "harness/pstack/codex/plugin.json")))
  throw new Error("An upstream Codex package now exists. Review it before continuing this local port.");
const git = (...args) => execFileSync("git", args, { cwd: root, encoding: "utf8" });
const manifest = JSON.parse(readFileSync(join(source, "plugin.json"), "utf8"));
const { $schema, ...compat } = manifest;
const json = value => JSON.stringify(value, null, 2) + "\n";
const files = new Map();
function put(path, data, mode = 0o644) {
  if (files.has(path)) throw new Error(`Generated file collides with upstream: ${path}`);
  files.set(path, { bytes: Buffer.from(data), mode });
}

put(".agents/plugins/marketplace.json", json({
  name: "pstack-local",
  interface: { displayName: "pstack · Local Codex" },
  plugins: [{
    name: manifest.name,
    source: { source: "local", path: "./pstack" },
    policy: { installation: "AVAILABLE", authentication: "ON_INSTALL" },
    category: "Developer Tools",
  }],
}));
put("pstack/.codex-plugin/plugin.json", json({ ...compat, skills: "./skills/" }));
put("pstack/docs/harness/codex.md", readFileSync(join(here, "adapter.md")));

const notice = "Codex: read [the Codex adapter](../../docs/harness/codex.md) before using this skill. " +
  "Apply its permissions, tool and model mappings to all steps, including delegated work.";
const setup = `# Codex session setup

Explain that pstack inherits the current Codex model and effort. List the available
native delegation and verification capabilities relevant to this project. If the
user wants different roles, confirm supported choices for this conversation only.
Do not write any configuration. Suggest selecting poteto-mode with a concrete goal.`;

function skill(name, text) {
  const parts = text.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n([\s\S]*)$/);
  if (!parts || !/^[a-z0-9-]{1,64}$/.test(name) || !parts[1].split(/\r?\n/).includes("name: " + name))
    throw new Error(`Check upstream skill metadata: ${name}`);
  let [, header, body] = parts;
  const flag = header.match(/^disable-model-invocation:[ \t]*(.*)$/m)?.[1].trim() ?? "false";
  if (!["true", "false"].includes(flag)) throw new Error(`Unknown invocation policy: ${name}`);
  put(`pstack/skills/${name}/agents/openai.yaml`, `policy:\n  allow_implicit_invocation: ${flag === "false"}\n`);
  const scope = header.match(/^paths: (.+)$/m)?.[1];
  if (scope) body = `Apply only to files matching ${scope}.\n\n${body}`;
  header = header.replace(/^(?:disable-model-invocation|icon|color|paths):.*(?:\r?\n|$)/gm, "").trim();
  if (name === "setup-pstack") {
    header = "name: setup-pstack\ndescription: Explain pstack setup and available roles in this Codex session.";
    body = setup;
  }
  if (name === "poteto-mode") {
    const section = /## Autonomy\n[\s\S]*?(?=## Writing the reply)/;
    if (!section.test(body)) throw new Error("Review the upstream poteto-mode sections before rebuilding.");
    body = body.replace(section, "## Subagents\n\nFollow the Codex adapter for roles, effort and authorization. Verify each delegate's diff and evidence.\n\n");
  }
  if (name === "arena" || name === "swarm") {
    body = body.replace(/^3\. Pick .*pstack-models\.mdc.*$/m, name === "arena"
      ? "3. Use the requested panel or up to three native delegates within capacity. Inherit session settings by default. Interrogate uses the same selection rule for reviewers."
      : "3. Use native workers with inherited settings. For a requested model race, confirm each available model and declare the assignments first.")
      .replace(/^After all Phase B candidates complete, .*pstack-models\.mdc.*$/m,
        "After Phase B, use a read-only judge from a different provider only when available and authorized. Have them score the candidates by path against the rubric. Otherwise disclose the missing cross-judge and continue to Phase D.");
  }
  if (name === "poteto-help") {
    body = body.replace(/## Find out what they need[\s\S]*?(?=## Pick a skill)/,
      "## Get set up\n\nSelect `$pstack:poteto-mode` with a concrete goal. Setup is optional. " +
      "Consult [the adapter](../../docs/harness/codex.md) for host capabilities and cost controls.\n\n")
      .replace("and mention once that a Custom Mode keeps it on", "and explain that invocation is per task")
      .replace(/## Fix a run that went wrong[\s\S]*?(?=## Make pstack my own)/,
        "## Fix a run that went wrong\n\nCheck scope, host capabilities, the selected skill and missing evidence.\n\n");
  }
  return `---\n${header}\n---\n\n${notice}\n\n${body.trim()}\n`;
}

// Only tracked resources belong in the package. Exclude dormant Cursor automations.
const paths = git("ls-files", "-z", "--", "pstack/skills", "pstack/agents", "pstack/docs",
  "pstack/assets", "pstack/plugin.json", "pstack/LICENSE", "pstack/README.md").split("\0").filter(Boolean);
for (const path of paths) {
  const filename = join(root, path);
  const stat = lstatSync(filename);
  if (!stat.isFile()) throw new Error(`Expected a regular file: ${path}`);
  let data = readFileSync(filename);
  const name = path.match(/^pstack\/skills\/([^/]+)\/SKILL\.md$/)?.[1];
  if (name) data = skill(name, data.toString());
  if (path === "pstack/agents/poteto-agent.md")
    data = "# Codex delegate\n\nRead [the host mapping](../docs/harness/codex.md), [worker scope](../skills/poteto-mode/worker.md) and [poteto-mode](../skills/poteto-mode/SKILL.md). Follow the parent's brief and return evidence for its review.\n";
  if (path === "pstack/README.md" || (path.startsWith("pstack/docs/guide/") && path.endsWith(".md"))) {
    data = data.toString().replace(/\]\((?:\.\.?\/)+automations\/benny\/([^)]*)\)/g,
      (_, file) => `](https://github.com/cursor/plugins/${file ? "blob" : "tree"}/main/pstack/automations/benny/${file})`);
    if (path === "pstack/README.md") data = "> Codex users: see [the local adapter](docs/harness/codex.md) for setup and invocation.\n\n" + data;
  }
  put(path, data, stat.mode & 0o111 ? 0o755 : 0o644);
}

const label = `pstack ${manifest.version} · ${paths.filter(p => p.endsWith("/SKILL.md")).length} skills`;
if (process.argv.includes("--check")) {
  const actual = readdirSync(dest, { recursive: true }).filter(p => !lstatSync(join(dest, p)).isDirectory());
  if (actual.length !== files.size) throw new Error("Unexpected package file count. Rebuild dist.");
  for (const path of actual) {
    const file = join(dest, path);
    const entry = files.get(path);
    const stat = lstatSync(file);
    if (!entry || !stat.isFile() || !readFileSync(file).equals(entry.bytes) ||
        (stat.mode & 0o111) !== (entry.mode & 0o111)) throw new Error(`Package drift: ${path}`);
  }
  console.log(`Checked ${label} · ${files.size} files`);
} else {
  const stage = join(here, `build/pkg-${process.pid}`);
  mkdirSync(dirname(stage), { recursive: true });
  mkdirSync(stage);
  for (const [path, { bytes, mode }] of files) {
    const file = join(stage, path);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, bytes, { mode });
  }
  if (existsSync(dest)) {
    const old = join(here, `build/previous-${Date.now()}`);
    renameSync(dest, old);
    console.log(`Previous build retained at ${old}`);
  }
  renameSync(stage, dest);
  console.log(`Built ${label} in ${dest}`);
}
