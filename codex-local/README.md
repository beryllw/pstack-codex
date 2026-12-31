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

从 Codex 选择 `pstack:poteto-mode`。插件默认沿用当前会话的模型和推理强度。需要独立验证时按宿主能力委派，两个上游角色通过任务说明传递，无需注册全局智能体。未提供外部模型代理，也不会自动调用 Qoder 或 Cursor。

上游的 60 个技能中，59 个保留显式调用，只有 `setup-pstack` 可隐式触发。这里的 setup 只解释能力与本次会话选项，不会持久化偏好。22 套流程手册保持原文。遇到 Cursor 专有的工具、路径、角色与交付动作，按 [Codex 适配说明](adapter.md) 理解。手册中出现的推送、合并或发消息步骤不构成授权。

本地版不提供 Cursor 云端执行、自动化、跨应用历史读取、后台轮询或跨供应商评委。检查依赖缺失时应标明缺口。PR 监控脚本另需 Bun，形式化验证另需相应工具链。

## 构建与离线检查

在这个 Git 仓库根目录操作。已用 Node.js 26.7.0 和 Codex CLI 0.163.0 验证，无需安装 npm 包。构建读取 Git 跟踪的上游文件。调整本地适配请编辑本目录的源文件。重复构建会把旧包留在 `codex-local/build/previous-*/`。

```sh
node codex-local/build.mjs
node --test codex-local/verify.test.mjs
```

测试会校验构建内容、清单、触发策略、手册和相对链接，然后用空的临时 HOME 和 CODEX_HOME 调用本机 Codex 的 `plugin/read`。这个测试只读取本地市场，不登录、不安装、不向模型发请求。它验证包可被识别，未覆盖模型实际遵循手册的效果。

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
