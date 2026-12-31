import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { once } from "node:events";
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { createInterface } from "node:readline";
import test from "node:test";

const here = import.meta.dirname;
const original = join(here, "../pstack");
const pkg = join(here, "dist/pstack");
const read = file => readFileSync(file, "utf8");
const names = readdirSync(join(original, "skills"))
  .filter(name => existsSync(join(original, "skills", name, "SKILL.md"))).sort();

test("package matches the tracked sources, permissions and both manifests", () => {
  execFileSync(process.execPath, [join(here, "build.mjs"), "--check"]);
  const { $schema, ...metadata } = JSON.parse(read(join(original, "plugin.json")));
  assert.deepEqual(JSON.parse(read(join(pkg, ".codex-plugin/plugin.json"))), { ...metadata, skills: "./skills/" });
  assert.equal(read(join(pkg, "LICENSE")), read(join(original, "LICENSE")));
  const books = "skills/poteto-mode/playbooks";
  assert.deepEqual(readdirSync(join(pkg, books)).sort(), readdirSync(join(original, books)).sort());
  for (const file of readdirSync(join(original, books))) {
    const source = read(join(original, books, file));
    const target = read(join(pkg, books, file));
    const restored = target
      .replace("uses the `eval-support` role in the Codex adapter", "runs on `claude-opus-5-5-medium-fast`")
      .replace(/the `([a-z-]+)` role in the Codex adapter/g, "your configured $1 model (default `claude-opus-5-5-xhigh-fast`)");
    assert.equal(restored, source, file);
  }
});

test("every skill preserves its trigger and can reach the adapter and relative references", () => {
  for (const name of names) {
    const path = join("skills", name, "SKILL.md");
    const originalHeader = read(join(original, path)).split("---")[1];
    const manual = /^disable-model-invocation: true$/m.test(originalHeader);
    const text = read(join(pkg, path));
    assert.match(text, /\]\(\.\.\/\.\.\/docs\/harness\/codex\.md\)/);
    assert.doesNotMatch(text.split("---")[1], /^(paths|disable-model-invocation|icon|color):/m);
    assert.equal(read(join(pkg, "skills", name, "agents/openai.yaml")),
      `policy:\n  allow_implicit_invocation: ${!manual}\n`, name);
  }
  for (const relative of readdirSync(pkg, { recursive: true }).filter(f => f.endsWith(".md"))) {
    const file = join(pkg, relative);
    if (relative.startsWith("skills/"))
      assert.doesNotMatch(read(file), /pstack-models\.mdc|claude-(opus|fable)-|gemini-4-neon/, relative);
    for (const [, ref] of read(file).matchAll(/\]\((\.\.?\/[^)#?\s]+)/g)) {
      assert.ok(existsSync(resolve(dirname(file), ref)), `${relative} → ${ref}`);
    }
  }
  for (const name of ["arena", "interrogate", "swarm"])
    assert.match(read(join(pkg, "skills", name, "SKILL.md")), new RegExp("Resolve the " + name));
  assert.match(read(join(pkg, "docs/harness/codex.md")), /qoder-review\.mjs/);
});

test("Codex reads the local marketplace without installing or starting a model", async t => {
  const home = mkdtempSync(join(tmpdir(), "pstack-check-"));
  const child = spawn("codex", ["app-server", "--stdio"], {
    cwd: home, env: { HOME: home, CODEX_HOME: home, PATH: process.env.PATH, TMPDIR: home },
    stdio: ["pipe", "pipe", "inherit"], timeout: 15000,
  });
  const closed = once(child, "close");
  t.after(async () => {
    child.stdin.end();
    child.kill();
    try { await closed; } finally { rmSync(home, { recursive: true, force: true }); }
  });
  const send = (method, params, id) => child.stdin.write(JSON.stringify({ method, params, id }) + "\n");
  const lines = createInterface({ input: child.stdout });
  send("initialize", { clientInfo: { name: "pstack-check", version: "1" },
    capabilities: { experimentalApi: true } }, 1);
  for await (const line of lines) {
    const reply = JSON.parse(line);
    if (reply.error) assert.fail(JSON.stringify(reply.error));
    if (reply.id === 1) {
      send("initialized", {});
      send("plugin/read", { marketplacePath: join(here, "dist/.agents/plugins/marketplace.json"),
        pluginName: "pstack" }, 2);
    } else if (reply.id === 2) {
      const { summary, skills, mcpServers, hooks } = reply.result.plugin;
      assert.equal(summary.id, "pstack@pstack-local");
      assert.equal(summary.installed, false);
      assert.equal(summary.enabled, false);
      assert.deepEqual(skills.map(s => s.name).sort(), names.map(n => "pstack:" + n));
      assert.deepEqual([hooks.length, mcpServers.length], [0, 0]);
      t.diagnostic(`${summary.id}: ${skills.length} skills, uninstalled and disabled`);
      return;
    }
  }
  assert.fail("Codex closed before returning plugin details");
});
