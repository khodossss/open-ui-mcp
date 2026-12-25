# Skill activation eval

Does a coding agent load the `open-ui` skill when a request does not name it, and does it then use the MCP server?

Results and their limits are in [docs/research/skill-activation.md](../../docs/research/skill-activation.md). This page covers the method, the data and how to run it.

## What is measured

Four separate facts. None of them implies the next.

| Fact | Evidence in the session log |
| --- | --- |
| Discovery | the skill is in the session's skill list |
| Activation | a `Skill` call that names `open-ui`; a skill invoked by the user is recorded separately |
| MCP use | a call to an `open-ui` server tool; never counted as activation |
| Quality of the result | 12 checks in [check-swipe-delete.mjs](check-swipe-delete.mjs), full sessions only |

## Conditions

| Name | Plugin | Prompt |
| --- | --- | --- |
| `none` | not installed | the task |
| `mcp` | server only | the task |
| `skill` | server and the original skill | the task |
| `patched` | server and a changed skill (`--skill`, a name from [variants.json](variants.json)) | the task |
| `explicit` | server and the original skill | `/open-ui:open-ui` and the task |

`variants.json` holds only the sentences that differ. [variants.mjs](variants.mjs) puts them into the skill as it was in commit `e16eb29`, so the baseline stays the same when the shipped skill changes.

## Tasks

The 13 prompts in [tasks.json](tasks.json) never name Open UI or a tool. Each session works on a fresh copy of [fixture/](fixture/), a small habit tracker.

- `positive`: five UI tasks that should activate the skill.
- `extra`: three more UI tasks. They are **not a holdout**: two of them share a word with the new description ("dragging" and "drags", "feedback" and "button feedback").
- `negative`: five tasks that should not activate it.

## Sessions

- A `probe` session stops at the first file edit, or once both the skill and the server have been used. It shows what the agent consulted before it began to write.
- A `full` session runs to the end and can be scored.
- No user settings, hooks, plugins, connectors, memory or `CLAUDE.md`. `--setting-sources project,local` alone still loads the user's `CLAUDE.md`, so the runner also sets `CLAUDE_CODE_DISABLE_CLAUDE_MDS=1`.
- Tools: files, `Skill`, `ToolSearch` and the `open-ui` server.

## Reproduce the numbers and charts

Node.js 22 or newer, no dependencies, no model calls:

```sh
cd evals/skill-activation
node stats.mjs     # results/numbers.json: every number in the article
node figures.mjs   # docs/research/media/skill-activation-*.svg
```

[results/pilot-2026-12-25.json](results/pilot-2026-12-25.json) has one row for each of the 148 sessions, including the 22 left out of the analysis: batch `p1` (20 sessions that had loaded the author's `CLAUDE.md`) and batch `smoke` (2 on another model). `start` is in seconds from the first session. Prompts sent to the model, its answers, tool results and paths are not in the file. The raw logs are not published, because they contain them.

| Batches | Role |
| --- | --- |
| `base` and `desc`, `base2` and `desc2` | Matched: started within a second of each other, same tasks and repetitions, only the description differs |
| `both`, `desc3`, `body3`, `body4` | More sessions with the new description, started later or with a changed skill body |
| `mcponly` | Server without the skill |
| `full` | Full sessions on `swipe-delete` |

Batch `both` used an earlier wording of the added instruction, `desc-body-draft`.

## Run it again

This starts real sessions in a signed-in Claude Code CLI and uses your plan or API credit. The 148 pilot sessions cost about $7 at list price, estimated from token counts. `--budget` stops new sessions at an estimate in dollars.

```sh
npm ci && npm run build
cd evals/skill-activation
node warm.mjs OUT       # OUT: a directory outside any git repository
node run.mjs --out OUT --mode probe --label pair --conditions skill,patched --skill desc --tasks positive,extra,negative --reps 3 --budget 5
node run.mjs --out OUT --mode full --label full --conditions none,mcp,skill,patched,explicit --skill desc --tasks swipe-delete --reps 2 --budget 3
PLAYWRIGHT=/path/to/playwright-core/index.mjs node check-swipe-delete.mjs OUT/work/full__* > OUT/checks.json
node analyze.mjs OUT/rows.json OUT --quality OUT/checks.json
node cost.mjs OUT
```

- Run the conditions you want to compare in one command: they then alternate and share the same machine load.
- Runners working at the same time need different `OUT` directories. They also slow each other down, which can delay the MCP connection and change how often the server is used.
- `stats.mjs` reads the published file and uses the pilot's batch names. For your own rows, change both.
- The skill text comes from Git history. In a shallow clone, run `git fetch --unshallow` first.
