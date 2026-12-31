# pstack 的本地 Codex 适配

这个分支把官方 `pstack/` 构建为独立的本地插件 `pstack@pstack-local`。所有定制都在 `codex-local/`。构建、检查和切换 Git 分支都不会安装插件。

| 项目 | 位置或行为 |
| --- | --- |
| 上游 | [cursor/plugins](https://github.com/cursor/plugins)，远端名为 `upstream`。初始基线为 [af458a9](https://github.com/cursor/plugins/commit/af458a9b16b38f5777f6961c27cd628910380dfa)，pstack 0.15.51 |
| 本地分支 | `local/pstack-codex`，保留独立的 `main` 跟踪 `upstream/main` |
| 设计参考 | [PR #1143](https://github.com/cursor/plugins/pull/1143) 的 [c337366](https://github.com/cursor/plugins/commit/c337366373ce1744070e307b72701c87dfe8317b) 版本。没有合入该 PR |
| 本地市场 | `codex-local/dist/.agents/plugins/marketplace.json`，只列出 pstack |
| 生成的插件 | `codex-local/dist/pstack/`，沿用 MIT 许可证。生成目录由 Git 忽略，重新克隆后需要构建 |

## 行为

从 Codex 选择 `pstack:poteto-mode`。主会话沿用当前模型。直接运行技能不会切换主模型。委派时按[适配说明](adapter.md)解析角色，再由 Codex 原生工具选择可用的子模型和推理强度。宿主权限、可用型号和并发限制仍然生效。缺少独立检查时应明确说明。

60 个技能中，59 个保留显式调用，只有 `setup-pstack` 可隐式触发。setup 只读配置，不启动评审。构建时保留 22 套流程手册，只替换其中 6 份的 Cursor 型号引用。手册中出现的推送、合并或发消息步骤不构成授权。

本地版不提供 Cursor 云端执行、自动化、跨应用历史读取或后台轮询。PR 监控脚本另需 Bun，形式化验证另需相应工具链。

## 模型配置

[models.json](models.json) 将模型别名和角色分开。每个角色列表中的条目代表同时参与的席位。主调度固定为 `inherit`。开发、重构和疑难问题优先使用 `gpt-strong`，测试和并行任务使用 `gpt-standard`。`interrogate` 安排两位 Codex 评审和一位 Qoder 评审。`arena` 由 Codex 生成候选，Qoder 在 `cross-judge` 阶段盲评。

个人覆盖文件 `~/.config/pstack-codex/models.json` 每次运行时读取，无需重建或重装。只写要变更的字段，别名按字段合并，角色列表整体替换。下例提高推理强度并让测试使用同一别名。新模型发布时，改相应别名的 `model` 即可。不在配置中存储凭证。

```json
{
  "version": 1,
  "models": { "gpt-strong": { "effort": "max" } },
  "roles": { "tdd": ["gpt-strong"] }
}
```

```sh
node codex-local/models.mjs resolve interrogate
node codex-local/models.mjs check --offline
```

上面两条命令只读本地配置。`node codex-local/models.mjs list` 读取 Codex 本机缓存和 [Qoder CLI 模型目录](https://docs.qoder.com/zh/cli/model)，可能联网。未映射的条目没有 `aliases`。`node codex-local/models.mjs check` 在目录缺失、角色正在使用的型号缺失或已知推理强度不兼容时返回非零状态。未启用且目录中缺失的别名列在 `unavailable`。目录只能帮助发现候选，实际可用性取决于宿主和账号。不会自动切换新模型。

## Qoder 独立评审

仅当用户允许把指定范围发给 Qoder 时，主会话才可执行真实评审。以下示例只检查输入和模型分配，不启动 Qoder。

```sh
printf '%s\n' '{"intent":"保持空输入行为","diff":"-return null\n+return []"}' |
  node codex-local/qoder-review.mjs review
printf '%s\n' '{"intent":"选择实现","rubric":["正确性","兼容性"],"candidates":["方案 A","方案 B"]}' |
  node codex-local/qoder-review.mjs cross-judge
```

常规独立评审 `review` 默认使用 `qoder-ultra`（旗舰档 Ultra）。`interrogate` 的外部评审和 Arena 的 `cross-judge` 使用 `qoder-strong`（Qwen4-Max）。明确要求快速检查时使用 `quick-review`（Qwen3.8-Flash）。每次评审只请求一个 Qoder 席位。开发角色不能调用外部评审脚本。

单次常规评审可用 `--alias qoder-strong` 指定 Qwen4-Max，或用 `--model DeepSeek-V4-Pro` 选择目录中的具体型号。两者互斥。`--model` 使用 `list` 返回的 `model`，不继承其他型号的推理强度。脚本从当前目录还原本地化档位名，忽略 `vision` 等界面标记，不保存账号专属的 `mode-…` 编号。试运行只检查输入语法，真实发送前必须在当前账号目录中找到指定项。

Auto、Ultra、Pro、Standard、Confidential 是路由档位。它们可用于普通评审，无法据此确认底层供应商，因此 `cross-judge` 要求使用具名模型。选择 Confidential 也不能替代对发送内容的授权。

追加 `--send` 才会查询目录并调用已登录的 `qodercli`，可能消耗 Qoder 额度。脚本只从标准输入取本次材料，上限 256 KiB，不扫描仓库。发送前由调用者去除凭证、无关改动和其他评委的结论。子进程在空临时目录运行，关闭内置工具、默认 MCP、钩子及会话持久化。目录查询超时为 20 秒，评审为 180 秒。未登录、配置型号缺失或返回格式异常时报告 `incomplete`，不自动换模型。

评审建议标为 `unverified`，由 Codex 在本地安全复核，禁止直接执行返回的命令。盲评按候选输入顺序和评分项返回 0 到 5 分，推荐编号从 1 开始。只有确认底层模型供应商不同才能声称完成跨供应商评审。

## 构建与离线检查

在这个 Git 仓库根目录操作。已用 Node.js 26.7.0 和 Codex CLI 0.146.1 验证，无需安装 npm 包。构建读取 Git 跟踪的上游文件。调整本地适配请编辑本目录的源文件。重复构建会把旧包留在 `codex-local/build/previous-*/`。

```sh
node codex-local/build.mjs
node --test codex-local/*.test.mjs
```

测试校验构建内容、清单、触发策略、手册和相对链接，并用空的临时 HOME 和 CODEX_HOME 调用本机 Codex 的 `plugin/read`。Qoder 测试在隔离 PATH 中只运行模拟 CLI。测试不安装、不发送模型请求，未覆盖真实账号的可用性、返回格式与评审效果。

## 可选安装

只有决定启用时才执行下面两行。它们会注册本地市场并安装插件，保留这个仓库的位置以便后续刷新。

```sh
codex plugin marketplace add "$PWD/codex-local/dist"
codex plugin add pstack@pstack-local
```

新开会话后从技能菜单选取入口。首次可尝试一项只读任务。

```text
$pstack:poteto-mode 只读调查。解释本仓库一个请求从入口到结果的调用链，列出文件和关键函数，不改文件，不发 PR。
```

## 跟进上游与切回官方

先在工作区干净时检查更新。以下步骤只更新上游引用，列出变动。

```sh
git fetch upstream main
git log --oneline main..upstream/main -- pstack harness/pstack .agents/plugins
```

如果官方仍未支持 Codex，可在本地分支未共享且工作区干净时更新基线，随后重新构建和测试。

```sh
git switch main
git merge --ff-only upstream/main
git switch local/pstack-codex
git rebase main
node codex-local/build.mjs
node --test codex-local/verify.test.mjs
```

如果上游出现 `harness/pstack/codex/plugin.json`，构建器会停下提示复核。也应查看官方安装说明，发布路径可能改变。确认官方版可用后，**仅在曾经安装本地版时**执行下面的卸载命令，再按官方文档启用新版。单独切换 Git 分支不会卸载已缓存的插件。

```sh
codex plugin remove pstack@pstack-local
codex plugin marketplace remove pstack-local
```

保留本地分支即可回退。未安装过本地版时，直接使用官方版，无需卸载。
