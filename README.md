# 会话上下文清理 · DSH Session Context Cleaner

[English](README.en.md) · [变更记录](CHANGELOG.md) · [MIT License](LICENSE)

在 **DeepSeek Harness** 中多选不需要的完整问答，点 **清理所选**，直接更新**当前会话**的后续模型上下文。

**保持同一会话 ID；不创建副本、不跳转、不自动发送提示词。**

## 兼容性

- 已验证：DeepSeek Harness **`0.2.2-rc.5`**，Desktop / 本地 Web 普通会话。
- 安装包版本：**`2.0.2`**，已包含 `2.0.1` 的真实 Agent 服务作用域修复。
- DSH 版本要求为精确匹配；其他版本尚未验证，不建议绕过版本检查。
- 安装后无需单独启动服务器。插件没有构建步骤、安装脚本或外部后端。
- 生产依赖只有 `zod@4.6.6`，由 DSH 的包管理器安装；首次获取依赖需要访问包注册表。

## 下载与安装

1. 在本仓库右侧 **Releases** 打开最新发布。
2. 下载附件 **`local-dsh-session-context-cleaner-2.0.2.tgz`**。
3. 在 DSH 的 **插件 / Plugins → 添加插件 / Add plugin** 中，填写这个 `.tgz` 文件的**绝对路径**，安装并启用。
4. **重启 DSH**，让 Host 和 Client 都加载新一代模块。
5. 打开一个普通会话，在输入框下方工具栏找到 **清理上下文 / Clean context**。

> GitHub 自动提供的 **Source code (zip/tar.gz)** 是源码归档，**不是**插件安装包。普通使用请选择 Release 附件里的 `.tgz`，无需解压，也不需要执行 `npm install`。

### 从旧版升级

若 DSH 提示 `already-installed`，先在插件管理中移除旧的 `@local/dsh-session-context-cleaner`，再安装新版 `.tgz` 并重启。移除插件本身不会删除会话事件日志。

### 校验下载

Release 同时提供 `SHA256SUMS.txt`。下载到同一目录后，可以校验文件：

```powershell
# Windows PowerShell；与 SHA256SUMS.txt 中的值比对
Get-FileHash .\local-dsh-session-context-cleaner-2.0.2.tgz -Algorithm SHA256
```

```sh
# Linux
sha256sum -c SHA256SUMS.txt
# macOS
shasum -a 256 -c SHA256SUMS.txt
```

## 使用

1. 等待会话生成结束，点输入框下方的 **清理上下文**。
2. 搜索并勾选需要移除的完整问答。支持跨页、非连续多选，也支持全部选择。
3. 点 **核对选择**，检查将清理的轮次和保留数量。
4. 点 **清理所选**；出现 **当前会话上下文已更新** 后关闭窗口，继续在原会话提问。

会话 ID、标题、工作区、模型配置和输入草稿保持不变。选择单位是完整问答轮次，不是正文中的任意字符。

## 清理了什么

| 内容 | 结果 |
| --- | --- |
| 所选问答的用户正文与助手可见回复 | 从后续模型上下文移除，并从普通聊天正文隐藏 |
| 其余问答的可见正文 | 原样复制到按原 user/assistant 角色标注的检查点；不是由模型重新总结 |
| 其余问答的附件 | 保留原附件引用，插件不重新上传附件 |
| 旧压缩摘要、隐藏推理、工具调用与工具结果 | 从重建后的模型上下文移除，防止旧摘要带回所选内容 |
| 会话系统头 | 保留 |
| 原始追加事件日志 | 保留审计记录，不截断或改写 JSONL |

**这是上下文清理，不是物理擦除：** 轨迹视图、原始日志、全文检索和回合导航仍可能显示原事件。保留正文或附件中已经复述的内容仍会存在；外部记忆、目标、任务等插件状态不在本次清理范围内。卸载插件后，已提交的模型上下文 replacement 仍有效，但聊天隐藏功能依赖插件启用。

## 并发、保存与恢复

Host 通过 Agent 原生 `runMaintenance` 维护锁执行清理，校验预览游标，原子追加 `compaction/prune` 与上下文 replacement，并等待 `sessions.flush(session)`。读取预览不会唤醒模型。清理时不创建假回合，也不请求模型。

每次操作使用 UUID v4 标识。界面在当前浏览器会话中保存恢复所需的游标、轮次键和操作 ID，**不保存正文**。

- **会话正在生成或清理中：** 等待结束后重试；未知结果仍复用原操作 ID。
- **会话内容已变化：** 返回选择，重新读取后勾选。
- **连接中断 / 保存确认失败：** 重新打开窗口并点同一个清理按钮恢复结果，不改用新的操作 ID 盲目重发。
- **旧版通用红字 `hostFailed`：** `2.0.1` 已修复错误访问 AgentLoop 的 `tokenMeter` 依赖；本发布包含该修复。先升级，若预览过期则重新读取。
- **看不到入口或仍显示旧界面：** 重启 DSH，并确认插件已启用；不要另起开发服务器。

## 源码结构

```text
index.js                 Host 路由、Agent 工具、维护锁和持久化
context.js               同会话清理计划、检查点与投影状态
transcript.js            可见问答读取、重试归组和摘要
client.js                多选确认界面、未知结果恢复和聊天过滤
cordis.patch.yml         DSH bundle 注册
locale/                  中英文插件元数据
icon.svg                 插件原创图标
test/                    单元测试与安装版 DSH 原生回归
scripts/                 校验、原生测试、打包与校验值生成
.github/workflows/ci.yml  Windows / Linux，Node 22 / 24 常规测试
```

## 开发与验证

开发环境需要 **Node.js ≥ 22.13.0**。DSH 本身通过安装版运行时提供，不随本仓库分发。

```sh
npm ci --ignore-scripts
npm run check
npm test
npm run pack:release
```

- `npm test`：普通 Node 可运行 Host / Client 单元回归，原生 DSH 专项明确显示跳过。
- `npm run test:native`：使用本机安装版 DSH 的 Electron 运行时，验证真实 Session、V4 JSONL、TokenMeter、ConversationNodeAssembler、AgentLoop 和 Cordis 作用域；缺少运行时、版本错误或跳过专项时返回失败。
- `npm run pack:release`：生成 `dist/*.tgz`、`dist/SHA256SUMS.txt` 和 `dist/RELEASE_NOTES.md`，并检查实际 npm 包内文件清单。
- GitHub Actions 的普通 CI **不代表**原生 DSH 或浏览器视觉验收。

### 原生测试的运行时

在 DSH Agent 的工具环境中，通常已设置 `DSH_NODE_EXECUTABLE` 和 `DSH_INSTALL_DIR`，直接执行：

```sh
npm run test:native
```

独立终端中手工设置为**实际安装路径**。Windows 示例：

```powershell
$env:DSH_NODE_EXECUTABLE = 'C:\path\to\DeepSeek Harness.exe'
$env:DSH_INSTALL_DIR = 'C:\path\to\resources\app.asar\dsh\node_modules\@deepseek-ai\dsh'
npm run test:native
```

专项只创建隔离的合成 Session，JSONL 测试产物写入 `.cleaner-test-runs/`，不读取或试删用户会话。安装版需包含对应的客户端源码供装配器回归加载。真实浏览器操作另行验收；自动化浏览器若停在 Web 认证页，不视为视觉通过。

### 发布前验证记录

`2.0.1` 修复版已在 Windows 的 DSH `0.2.2-rc.5` 上完成 **30/30 原生测试**，其中真实 AgentLoop 测试先复现旧作用域错误，再验证修复后同一 Agent 清理并等待保存。当前 GitHub 发布重新执行测试，结果记录在对应 Release。

## Agent 工具

插件注册 `session_context_cleaner`，与界面共用 Host 操作：

- `preview`：读取普通会话轮次和精确游标。
- `clean`：指定同一会话、游标、轮次键与 UUID v4，在会话闲置时清理。

工具调用也保持 Session ID，不发送提示词；对正在执行工具的当前会话，应等该轮结束后再清理。

## 许可与依赖

本插件原创源码使用 [MIT License](LICENSE)。`zod` 按其自身 MIT 许可提供，由包管理器获取；DSH 包仅作为宿主/测试环境使用，不包含在发布包内。
