import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

const pkg = join(import.meta.dirname, "dist/pstack/codex-local");
const defaults = JSON.parse(readFileSync(join(pkg, "models.json")));
const packet = { intent: "test intent", diff: "+ private fixture" };
const judge = { intent: "rank", rubric: ["correct", "simple"], candidates: ["one", "two"] };

// The child's PATH contains only our fake qodercli. It cannot find a real CLI.
function fixture(t) {
  const home = mkdtempSync(join(tmpdir(), "pstack-models-"));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const log = join(home, "calls");
  const config = join(home, ".config/pstack-codex");
  mkdirSync(config, { recursive: true });
  const env = { HOME: home, TMPDIR: home, PATH: home, CODEX_HOME: home, LOG: log,
    CATALOG: "MODEL\n" + Object.values(defaults.models).filter(m => m.provider === "qoder").map(m => m.model).join("\n"),
    REPLY: JSON.stringify({ result: '{"findings":[]}' }) };
  writeFileSync(join(home, "qodercli"), `#!${process.execPath}
const fs = require("fs");
const args = process.argv.slice(2);
const input = fs.readFileSync(0, "utf8");
fs.appendFileSync(process.env.LOG, JSON.stringify({args, input, cwd: process.cwd()}) + "\\n");
if (process.env.FAIL) { console.error(process.env.FAIL); process.exit(1); }
if (args.includes("--hang")) setInterval(() => {}, 1000);
console.log(args.includes("--list-models") ? process.env.CATALOG : process.env.REPLY);
`, { mode: 0o755 });
  function run(file, args, input, ok = true) {
    const r = spawnSync(process.execPath, [join(pkg, file), ...args], {
      cwd: home, env, encoding: "utf8", input: JSON.stringify(input), timeout: 6000,
    });
    assert.equal(r.status, ok ? 0 : 1, r.error?.message || r.stderr || r.stdout);
    return ok ? JSON.parse(r.stdout) : r.stderr;
  }
  return { env, home, override: data => writeFileSync(join(config, "models.json"), JSON.stringify(data)),
    models: (args, ok) => run("models.mjs", args, undefined, ok),
    review: (args, input = packet, ok) => run("qoder-review.mjs", args, input, ok),
    calls: () => existsSync(log) ? readFileSync(log, "utf8").trim().split("\n").map(s => JSON.parse(s)) : [] };
}

test("roles resolve offline, with runtime alias and role overrides", t => {
  const f = fixture(t);
  assert.deepEqual(f.models(["check", "--offline"]).roles, defaults.roles);
  assert.deepEqual(f.models(["resolve", "orchestrator"]), [{ alias: "inherit", provider: "codex" }]);
  assert.deepEqual(f.models(["resolve", "interrogate"]).map(m => m.provider), ["codex", "codex", "qoder"]);
  f.override({ models: { "gpt-strong": { model: "next-astra" } }, roles: { research: ["gpt-strong"] } });
  for (const role of ["architect", "research"])
    assert.deepEqual(f.models(["resolve", role])[0], { alias: "gpt-strong", ...defaults.models["gpt-strong"], model: "next-astra" });
  assert.deepEqual(f.calls(), []);
});

test("reject unknown aliases, unsafe identifiers and external writers", t => {
  const f = fixture(t);
  for (const patch of [{ version: 2 }, { roles: { feature: ["missing"] } }, { roles: { feature: ["qoder-strong"] } },
    { roles: { "cross-judge": ["inherit"] } }, { models: { "qoder-strong": { model: "--bad" } } }]) {
    f.override(patch);
    assert.match(f.models(["check", "--offline"], false), /Invalid/);
  }
  assert.deepEqual(f.calls(), []);
});

test("catalog check flags missing models, lists new choices and never sends a prompt", t => {
  const f = fixture(t);
  const models = Object.values(defaults.models).filter(m => m.provider === "codex").map(m =>
    ({ slug: m.model, visibility: "list", supported_reasoning_levels: [{ effort: "high" }, { effort: "xhigh" }] }));
  writeFileSync(join(f.home, "models_cache.json"), JSON.stringify({ models }));
  f.env.CATALOG += "\nNewModel";
  const result = f.models(["check"]);
  assert.deepEqual(result.issues, []);
  assert.deepEqual(result.providers.qoder.at(-1), { model: "NewModel" });
  f.env.CATALOG = "MODEL\n旗舰（Ultra）\nQwen4-Max (mode-test)\nQwen3.8-Flash";
  assert.ok(f.models(["check"]).unavailable.includes("qoder-pro"));
  f.env.CATALOG = "MODEL\nOther";
  assert.match(f.models(["list"]).issues.join(" "), /absent/);
  f.models(["check"], false);
  assert.ok(f.calls().every(c => c.args.includes("--list-models") && !c.input));
});

test("localized tiers and concrete models retain their CLI names without exposing account IDs", t => {
  const f = fixture(t);
  f.env.CATALOG = `MODEL
Auto (mode-auto)
旗舰（Ultra） (mode-ultra)
高级（Pro） (mode-pro)
基础（Standard） (mode-standard)
机密（Confidential） (mode-confidential)
Qwen4-Max (mode-qwen)
Qwen3.8-Flash vision
Kimi-K3.2-Flash vision
Kimi-K3.1-Pro vision
▼ GLM-5.4 vision
GLM-5.3-Flash
Deepseek-V4.1-Flash-1214
Deepseek-V4.1-Flash-1017
DeepSeek-V4-Pro (mode-other)
DeepSeek-Flash
MiniMax-M4
MiniMax-M3.1-Flash
Ling-3.2-air
Ling-3.1-flash
Step-5`;
  const list = f.models(["list"]).providers.qoder;
  assert.equal(list.length, 20);
  assert.deepEqual(list.slice(0, 10).map(m => m.model), ["Auto", "Ultra", "Pro", "Standard", "Confidential",
    "Qwen4-Max", "Qwen3.8-Flash", "Kimi-K3.2-Flash", "Kimi-K3.1-Pro", "GLM-5.4"]);
  assert.equal(list.at(-1).model, "Step-5");
  assert.doesNotMatch(JSON.stringify(list), /mode-/);
  for (const role of ["interrogate", "cross-judge"])
    assert.deepEqual(f.models(["resolve", role]).filter(m => m.provider === "qoder").map(m => m.model), ["Qwen4-Max"]);
  for (const [flags, name, returned] of [
    [[], "旗舰（Ultra）", "Ultra"],
    [["--alias", "qoder-strong"], "Qwen4-Max", "mode-qwen"],
    [["--alias", "qoder-glm"], "GLM-5.4", "GLM-5.4"],
    [["--model", "DeepSeek-V4-Pro"], "DeepSeek-V4-Pro", "mode-other"],
  ]) {
    f.env.REPLY = JSON.stringify({ model: returned, result: { findings: [] } });
    assert.equal(f.review(["review", ...flags, "--send"]).status, "unverified");
    const { args } = f.calls().at(-1);
    assert.equal(args[args.indexOf("--model") + 1], name);
  }
});

test("missing Ultra does not silently send a review to Qwen4-Max", t => {
  const f = fixture(t);
  f.env.CATALOG = "MODEL\nQwen4-Max\nQwen3.8-Flash";
  assert.match(f.review(["review", "--send"], packet, false), /Ultra absent/);
  assert.ok(f.calls().every(c => c.args.includes("--list-models") && !c.input));
  assert.equal(f.review(["review", "--alias", "qoder-strong", "--send"]).requestedModel, "Qwen4-Max");
  assert.equal(f.calls().filter(c => c.input).length, 1);
});

test("tier overrides cannot judge across vendors. Direct selection still requires a listed reviewer", t => {
  const f = fixture(t);
  for (const flags of [["--model", "Auto"], ["--alias", "qoder-ultra"]])
    assert.match(f.review(["cross-judge", ...flags, "--send"], judge, false), /named model/);
  assert.match(f.review(["feature", "--model", "Qwen4-Max", "--send"], packet, false), /incomplete/);
  assert.match(f.review(["review", "--alias", "qoder-glm", "--model", "GLM-5.4"], packet, false), /Usage/);
  assert.deepEqual(f.calls(), []);
  assert.match(f.review(["review", "--model", "Missing", "--send"], packet, false), /absent/);
  assert.ok(f.calls().every(c => !c.input));
});

test("dry runs, malformed packets and non-review roles never launch Qoder", t => {
  const f = fixture(t);
  assert.equal(f.review(["review"]).status, "dry-run");
  assert.equal(f.review(["review", "--alias", "qoder-light"]).requestedModel, defaults.models["qoder-light"].model);
  for (const [role, alias] of [["review", "gpt-strong"], ["feature", "qoder-strong"]])
    assert.match(f.review([role, "--alias", alias, "--send"], packet, false), /incomplete/);
  assert.equal(f.review(["cross-judge"], judge).status, "dry-run");
  for (const role of ["feature", "arena", "cross-judge", "missing"])
    assert.match(f.review([role, "--send"], packet, false), /incomplete/);
  assert.match(f.review(["review", "--send"], { ...packet, diff: "x".repeat(262145) }, false), /256 KiB/);
  assert.deepEqual(f.calls(), []);
});

test("an unresponsive CLI is terminated and its scratch directory is removed", t => {
  const f = fixture(t);
  const script = 'import {runQoder} from "./models.mjs"; runQoder(["--hang"], "", 500)';
  const r = spawnSync(process.execPath, ["--input-type=module", "-e", script], {
    cwd: pkg, env: f.env, encoding: "utf8", timeout: 4000,
  });
  assert.match(r.stderr, /ETIMEDOUT/);
  assert.equal(existsSync(f.calls()[0].cwd), false);
});

test("review sends only scoped stdin from an empty directory and returns unverified leads", t => {
  const f = fixture(t);
  f.override({ models: { "qoder-strong": { model: "NewMax", effort: "high" } } });
  f.env.CATALOG = "MODEL\nNewMax";
  const findings = [{ location: "a:1", issue: "wrong result", check: "test a" }];
  f.env.REPLY = JSON.stringify({ subtype: "success", result: JSON.stringify({ findings }) });
  const result = f.review(["interrogate", "--send"], { ...packet, otherReviewer: "do not share" });
  assert.equal(result.status, "unverified");
  assert.deepEqual(result.findings, findings);
  const [probe, request] = f.calls();
  assert.equal(probe.input, "");
  assert.deepEqual(JSON.parse(request.input), packet);
  assert.equal(existsSync(request.cwd), false);
  const { args } = request;
  assert.ok(!args.join(" ").includes(packet.diff));
  for (const flag of ["--print", "--strict-mcp-config", "--no-session-persistence"]) assert.ok(args.includes(flag));
  for (const [flag, value] of [["--model", "NewMax"], ["--tools", ""], ["--reasoning-effort", "high"],
    ["--permission-mode", "dont_ask"], ["--settings", '{"disableAllHooks":true}']])
    assert.equal(args[args.indexOf(flag) + 1], value);
});

test("cross-judge checks the recommendation and rubric dimensions", t => {
  const f = fixture(t);
  const verdict = { scores: [[3, 4], [4, 5]], recommendation: 2, rationale: "covers both" };
  f.env.REPLY = JSON.stringify({ result: verdict });
  assert.equal(f.review(["cross-judge", "--send"], judge).recommendation, 2);
  for (const patch of [{ recommendation: 3 }, { scores: [[4], [5]] }]) {
    f.env.REPLY = JSON.stringify({ result: { ...verdict, ...patch } });
    assert.match(f.review(["cross-judge", "--send"], judge, false), /Invalid Qoder judgment/);
  }
});

test("missing model or login stops before transmission. Invalid output never passes", t => {
  const f = fixture(t);
  const fail = () => f.review(["review", "--send"], packet, false);
  f.env.FAIL = "Not logged in. Sensitive details";
  assert.match(fail(), /login required/);
  f.env.FAIL = "getaddrinfo ENOTFOUND example.invalid";
  assert.match(fail(), /network unavailable/);
  delete f.env.FAIL;
  const catalog = f.env.CATALOG;
  f.env.CATALOG = "MODEL\nOther";
  assert.match(fail(), /absent/);
  assert.ok(f.calls().every(c => !c.input));
  f.env.CATALOG = catalog;
  for (const reply of ["sensitive details", '{"is_error":true}', '{"result":{}}', '{"model":"wrong","result":{"findings":[]}}']) {
    f.env.REPLY = reply;
    const error = fail();
    assert.match(error, /incomplete/);
    assert.doesNotMatch(error, /sensitive details/);
  }
});
