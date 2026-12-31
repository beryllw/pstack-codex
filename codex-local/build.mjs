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
for (const file of ["models.json", "models.mjs", "qoder-review.mjs"])
  put(`pstack/codex-local/${file}`, readFileSync(join(here, file)));

const notice = "Codex: read [the Codex adapter](../../docs/harness/codex.md) before using this skill. " +
  "Apply its permissions, tool and model mappings to all steps, including delegated work.";
const setup = `# Codex session setup

The lead inherits the current Codex session. Run the adapter's models.mjs check --offline
to explain role assignments and the optional user override. Explain when independent Qoder
review requires consent. Do not contact Qoder during setup. Confirm session overrides only.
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
    body = body.replace(section, "## Subagents\n\nResolve each playbook role through the Codex adapter. Verify each delegate's diff and evidence. For a code change, include independent review of the final diff per the adapter when authorized.\n\n");
  }
  if (name === "arena" || name === "swarm") {
    body = body.replace(/^3\. Pick .*pstack-models\.mdc.*$/m, name === "arena"
      ? "3. Resolve the arena role in the Codex adapter. Use the authorized native candidates. Report any missing seats and require at least two for a comparison."
      : "3. Resolve the swarm role in the Codex adapter. For a requested model race, confirm each available model and declare the assignments first.")
      .replace(/^Spawn all N workers .*?\n\nWhen a worker must .*$/m, "Launch native Codex workers within capacity using the step 3 assignment and the requested base revision.")
      .replace("Spawn all N subagents in one message with `run_in_background: true`", "Launch the native candidates within capacity")
      .replace(/^After all Phase B candidates complete, .*pstack-models\.mdc.*$/m,
        "Use the Codex adapter's cross-judge role with the rubric and blinded candidates in a stable order. Record the index-to-path mapping locally. Disclose a missing independent judgment and continue to Phase D.");
  }
  if (name === "interrogate") {
    body = body.replace(/^Run Phase A steps 3 and 4 .*$/m,
      "Resolve the interrogate panel via the Codex adapter. Give native reviewers isolated copies of the scoped changes, the intent and the brief below. Separately use the adapter's Qoder review protocol for the external seat. Reproduce its leads locally before counting them. Skip no checks silently.");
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
  if (path.startsWith("pstack/skills/poteto-mode/playbooks/") && path.endsWith(".md"))
    data = data.toString()
      .replace(/your configured ([a-z-]+) model \(default `claude-opus-5-5-xhigh-fast`\)/g, "the `$1` role in the Codex adapter")
      .replace("runs on `claude-opus-5-5-medium-fast`", "uses the `eval-support` role in the Codex adapter");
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
