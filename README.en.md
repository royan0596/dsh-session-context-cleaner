# DSH Session Context Cleaner

[简体中文](README.md) · [Changelog](CHANGELOG.md) · [MIT License](LICENSE)

Select unwanted exchanges in **DeepSeek Harness**, choose **Clean selected**, and continue in the **same conversation** with updated model context.

**No copied session, no navigation, no automatic prompt.** The session ID, title, workspace, model configuration, and input draft remain unchanged.

## Compatibility

- Verified host: **DeepSeek Harness `0.2.2-rc.5`**, Desktop / local Web ordinary sessions.
- Release: **`2.0.2`**, including the actual Agent dependency-scope fix from `2.0.1`.
- The DSH engine requirement is exact. Other host versions have not been verified.
- No plugin build step, install scripts, separate server, or external backend.
- The only production dependency is `zod@4.6.6`, fetched by the DSH package manager. Initial installation needs registry access.

## Download and install

1. Open this repository's latest **Release**.
2. Download **`local-dsh-session-context-cleaner-2.0.2.tgz`** from the release assets.
3. Open **Plugins → Add plugin** in DSH, enter the downloaded `.tgz` file's **absolute path**, and install/enable it.
4. **Restart DSH** so both Host and Client load the new module generation.
5. Open an ordinary conversation and find **Clean context** below the composer.

GitHub's automatically generated **Source code ZIP / tar.gz is not an installable npm plugin package**. Use the attached `.tgz` without unpacking it. End users do not need to run `npm install`.

If an upgrade reports `already-installed`, remove the previous `@local/dsh-session-context-cleaner` bundle in Plugins, then install the new `.tgz` and restart. Removing the bundle does not erase session event logs.

### Verify the download

The release includes `SHA256SUMS.txt`:

```powershell
Get-FileHash .\local-dsh-session-context-cleaner-2.0.2.tgz -Algorithm SHA256
```

```sh
sha256sum -c SHA256SUMS.txt       # Linux
shasum -a 256 -c SHA256SUMS.txt   # macOS
```

## Use

Wait for generation to stop. Choose **Clean context**, search/select complete exchanges, choose **Review selection**, then **Clean selected**. Cross-page, noncontiguous, and all-exchange selection are supported. After the success message, close the dialog and ask your next question in the same session.

## What changes

| Data | Result |
| --- | --- |
| Selected user text and visible assistant replies | Excluded from future model context and hidden from the ordinary chat body |
| Retained visible messages | Copied verbatim into a deterministic role-labelled checkpoint, not summarized by a model |
| Retained attachments | Original attachment references preserved |
| Old summaries, hidden reasoning, tool calls/results | Removed from the rebuilt model context to avoid restoring selected content |
| System head | Preserved |
| Append-only event log | Preserved for audit; JSONL is not truncated or rewritten |

This is **context cleanup, not physical erasure**. Raw logs, trajectory views, search, and turn navigation may still expose original events. Material repeated in retained text/attachments remains. External memory, goals, tasks, and unrelated plugin state are outside the cleanup scope. Removing the plugin leaves committed model-context replacements intact, but chat hiding requires the plugin.

## Concurrency and recovery

A native Agent maintenance lock protects validation, the atomic prune/checkpoint batch, and awaited `sessions.flush(session)`. Preview does not resume model generation. Cleanup does not invent a turn or call a model.

Each operation carries a UUID v4. The browser's recovery metadata contains only its cursor, exchange keys, and operation ID, not message bodies. After a connection interruption or a persistence-confirmation failure, reopen the dialog and retry the same action/ID. If the conversation changed, return to selection, reload history, and select again. Do not resend an uncertain operation under a new ID.

The `2.0.1` Host dependency-scope failure is fixed in this release. Restart DSH after upgrading; starting a different development server will not update the existing GUI.

## Source and development

The Host lives in `index.js`, cleanup planning in `context.js`, visible transcript grouping in `transcript.js`, and the Client UI/filter in `client.js`. `cordis.patch.yml`, locale resources, and the original icon form the DSH bundle. Tests and release tooling are included.

Requires **Node.js ≥ 22.13.0**:

```sh
npm ci --ignore-scripts
npm run check
npm test
npm run pack:release
```

Ordinary Node runs portable Host/Client unit tests and explicitly skips DSH-native cases. GitHub Actions covers Windows/Linux and Node 22/24; it does not claim native DSH or browser visual acceptance.

For native tests, set `DSH_NODE_EXECUTABLE` to the installed DSH Electron executable and `DSH_INSTALL_DIR` to its `@deepseek-ai/dsh` package directory, then run:

```sh
npm run test:native
```

The script validates host version `0.2.2-rc.5` and fails on missing prerequisites or skipped tests. The installed host supplies its own Session, V4 JSONL backend, TokenMeter, ConversationNodeAssembler, AgentLoop, and Cordis. Client assembler tests require the corresponding installed source files. Synthetic fixtures live under `.cleaner-test-runs/`; tests never read or delete user conversations. Browser acceptance is separate; an authentication gate is not a successful UI test.

`npm run pack:release` validates the actual npm file list and writes the installable `.tgz`, `SHA256SUMS.txt`, and release notes to `dist/`.

The `2.0.1` fix passed **30/30 native tests** on the supported Windows DSH installation, including an actual AgentLoop case that reproduces the old dependency error and verifies same-Agent cleanup plus awaited persistence. Release notes record the new publication's verification.

## Agent tool

`session_context_cleaner` exposes the same Host operation to an agent: `preview` returns exchange keys/cursor; `clean` takes an idle session, exact cursor/selection, and UUID v4. It preserves the session ID and sends no prompt. A running tool turn must finish before that same session can be cleaned.

## License

Original plugin sources: [MIT](LICENSE). Zod is fetched separately under its MIT license. DSH is a host/test dependency and is not redistributed in the plugin archive.
