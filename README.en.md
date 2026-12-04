# dsh-context-eraser

**In-place conversation context eraser for DeepSeek Harness (DSH)**: remove a mistyped prompt, an off-track assistant reply, an entire turn, or everything from a chosen turn onward without starting a new session.

[简体中文](./README.md) | English

![preview](./docs/preview.svg)

## Why Another Context Eraser?

DeepSeek Harness stores conversations as an append-only event log. While `/compact` summarizes older history, it cannot cleanly excise a single bad prompt or derailed turn in the middle of a session.

The plugin replaces messages on the active surface without rewriting the session log.
- **V4 log compatibility**: The replacement is a `user/message` committed between turns. It holds a single zero-width space, which may be sent to the provider in place of the erased content. The older `developer/message` carrier fails V4 step validation. If an old erase caused `developer/message step must be positive`, fully restart DSH and reopen the original session; unpersisted erases do not survive a restart.
- **Balanced tool-call cuts**: Automatically expands replacement boundaries when needed so `tool-call` and `tool/result` pairs are never split.
- **Non-destructive log**: Appends canonical surface replacement events without rewriting `.jsonl.zstd` files on disk. Hidden rows stay hidden across reloads and restarts.

## Installation

Requires DeepSeek Harness `>= 0.2.2-rc.0`.

### Option 1: From the DSH GUI
Open **Settings → Plugins → Add plugin** and enter:

```text
github:RedPrics/dsh-context-eraser
```

### Option 2: From the CLI

```bash
# Install from GitHub (replace `desktop` with `web` or your active profile name)
dsh plugin --profile desktop add github:RedPrics/dsh-context-eraser

# Or link a local clone
dsh plugin --profile desktop add ./dsh-context-eraser
```

Refresh the active chat tab (`Ctrl + R` / `Cmd + R`) if the UI controls do not appear immediately.

## Usage

You can trigger context erasure from four places:

1. **Session header button (`Erase context messages`)**: Opens the turn manager modal listing all active turns in reverse order.
2. **Slash command `/erase`**: Type `/erase` in the composer and press Enter.
3. **Turn footer pills**: Quick buttons under each completed turn (`Erase turn #N`, `Erase from here`, and `Erase prompt` on unanswered turns).
4. **Assistant action strip**: Click the trash icon next to Copy / Branch to erase just that assistant reply while keeping your prompt.

### Erase Modes

| Mode | Scope | Typical Use Case |
| --- | --- | --- |
| **Erase turn (`turn`)** | Prompt + reasoning + tool calls/results + reply; keeps later turns | Excise a mistyped or derailed turn in the middle of a chat |
| **Reply only (`reply`)** | Assistant reasoning, tool steps, and reply; keeps your prompt | Prompt was fine, but the model went off track |
| **From here onward (`from-here`)** | Target turn and every turn after it | Roll the conversation back in place to a clean point |
| **Prompt only (`message`)** | Single unanswered user message | Clean up an aborted or failed prompt |

When erasing a turn or prompt, keep **"Restore prompt text into composer after erasing"** checked to place the full original prompt back into the editor for quick fixing.

## Development & Tests

Zero runtime dependencies. Run syntax checks and the test suite with Node.js `>= 22`:

```bash
npm run check
npm test
```

## License

[MIT](./LICENSE) © RedPrics
