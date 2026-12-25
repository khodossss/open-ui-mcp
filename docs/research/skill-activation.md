# My agent skill was installed, listed, and ignored about half the time

*Pilot of 25 December 2026. Claude Code 2.1.332, `claude-sonnet-5-5`. [Method, data and scripts](../../evals/skill-activation/README.md).*

open-ui-mcp has two parts: an MCP server that lets a coding agent look up recorded UI interactions from real apps, and a skill that tells the agent when to look and how to use what it finds.

A skill only helps if the agent opens it. I ran Claude Code on short UI requests that never mention the project, and counted. With the description I had shipped, the agent loaded the skill in 8 of 15 sessions. For "Add swipe-to-delete to this list", close to the ideal use case, it was 0 of 3.

I rewrote one field, the skill's `description`. In sessions started alongside the first ones, on the same tasks, the agent loaded the skill in 15 of 15. I did not measure an improvement in the resulting UI.

## Four things to keep apart

Claude Code puts skill names and descriptions into the model's context. The body of `SKILL.md` [loads only when the skill is used](https://code.claude.com/docs/en/skills). MCP tools are [deferred by default](https://code.claude.com/docs/en/mcp): the model sees their names and fetches the definitions with a tool search before it can call them.

So there are separate events between "installed" and "useful":

1. **Discovery:** the skill is listed.
2. **Activation:** the model loads the skill.
3. **MCP use:** the model finds the tools and calls the server.
4. **Quality:** the finished code is better than it would have been.

None of them implies the next. I recorded them separately, and never counted an MCP call as evidence that the skill had loaded.

## Setup

- One fixture, a small habit tracker in plain HTML, CSS and JavaScript.
- Thirteen prompts: eight UI tasks where the skill should load, and five tasks where it should not, such as "Add unit tests for the date helpers."
- 116 short "probe" sessions, stopped at the first file edit, or once both the skill and the server had been used. They show what the agent consults before it starts writing.
- 10 full sessions on one task, scored with 12 automated checks.

## What I changed

The old description opened with what the skill is:

> Design and build UI interactions from real recorded references in Open UI (21ar/open-ui) — 2,400+ interactions from 500+ apps with DESIGN.md guides and frames. Use when designing or implementing an interaction, animation, gesture, transition, onboarding, carousel, picker, sheet, button press, loading or empty state, or any "how should this respond to input" question, and whenever the user mentions Open UI.

The new one opens with when to use it and ends with when not to:

> Use before adding, building, changing or polishing how a UI moves or responds to input, even when the request is short and names no reference - gestures, swipes, drags, transitions, tabs, sheets, pickers, carousels, onboarding, button feedback, loading and empty states. Finds recorded examples of the same interaction in real apps (Open UI, 2,400+ interactions) to adapt to the project. Also use when the user mentions Open UI. Skip for copy, colour-only, data, logic and test changes.

## Activation

The main comparison uses matched batches. Each pair started within a second, with the same tasks and the same number of repetitions, and only the description differed.

![Activation in matched batches: 8 of 15 against 15 of 15 on five UI tasks, 2 of 6 against 5 of 6 on three extra UI tasks, 0 of 10 against 0 of 10 on five other tasks](media/skill-activation-matched.svg)

| Tasks | Old description | New description | Fisher's exact test |
| --- | --- | --- | --- |
| Five UI tasks | 8/15 | 15/15 | p = 0.006 |
| Three extra UI tasks | 2/6 | 5/6 | p = 0.24 |
| Five tasks that do not need the skill | 0/10 | 0/10 | |

The second row is inconclusive on its own. Even the first p-value is optimistic: fifteen sessions are five prompts run three times each, not fifteen independent observations.

I also ran more sessions with the new description, some of them later and some with a changed skill body. The old description has no counterpart to these, so I show them for completeness and not as the result. Counting every probe session with the new description, it loaded the skill in 31/31, 21/24 and 0/20 sessions on the three groups of tasks.

![One dot per session, grouped by task and by batch type](media/skill-activation-by-task.svg)

Read by task, six of the eight UI prompts went up in the matched batches, and two were already at 100%. None went down.

The old failures were uneven. The old text did not contain "swipe" or "tabs", and the swipe-to-delete and tabs tasks activated in 1 of 6 sessions. The other three of the five main tasks, whose key nouns it did contain, activated in 7 of 9. That fits the idea that literal wording matters, but does not prove it: the tabs prompt also says "transition", which the old text had, and I changed the opening, the keywords and the exclusions at once.

## The extra tasks are not a holdout

I first labelled the three extra tasks "holdout", meaning that the new description does not mention them. That was wrong:

- "Let people reorder habits by **dragging**." The description lists "drags".
- "Show some **feedback** when a habit is saved." The description lists "button feedback".
- "Checking off a habit feels dead. Give it some life." No shared wording, but the old description already scored 2/2 here.

The only task without shared wording had no room to improve. So this pilot shows that the new description works on requests that resemble it, and says almost nothing about other requests.

The five tasks that should not activate the skill have a similar weakness. Four of them match the "Skip for..." list, and the old description never misfired on them either. Zero of 20 is compatible with a true false-activation rate of up to about 14% (one-sided 95% bound, assuming independent sessions).

## From activation to MCP use

![Sequence from discovery to MCP use, matched batches: listed 21 and 21 of 21, skill loaded 10 and 20, tools found 7 and 17, server called 7 and 17](media/skill-activation-sequence.svg)

On the eight UI tasks in the matched batches, the agent called the server in 7 of 21 sessions with the old description and in 17 of 21 with the new one.

Loading the skill did not guarantee that. Across all probe sessions, seven loaded the skill and never called the server. Six of them did not search for the tools at all. The seventh searched and was told the server was still connecting.

I then added an instruction to the skill body: look up a reference before the first edit, and search again if the server is still connecting. With the new description alone, 27 of 31 sessions that loaded the skill also used the server. With the instruction it was 21 of 21, ten of them with an earlier wording that lacked the retry. That difference could be chance (p = 0.14).

## The MCP connection delay

The server was still connecting at the start of 112 of the 124 sessions that had it. Whether that mattered depended on when the agent searched for the tools, and on how busy my machine was.

- When a search met a server that was not ready, it waited for up to about five seconds. If the server was still not ready, the agent was told so. This happened in 13 sessions. In 9 of them the agent never used the server.
- All 13 belong to four batches that I had started at the same moment: 13 of the 17 sessions there that searched for tools. In the other batches it was 0 of 54. Machine load is the likely cause, but I did not test it.
- Agents that loaded the skill searched later. The median first search came 5.3 seconds into the session with the skill, and 1.9 seconds in with the server alone. That gave the server more time to connect.

This changes how to read one result. In ten sessions with the server and no skill, one used MCP. That looks like proof that a server without a skill gets ignored, but six of the ten were told that the server was still connecting, and five of those never tried again. The number mixes the effect of the skill with startup timing, so I draw no conclusion from it.

Activation itself does not depend on the server, because the skill is listed locally. The matched batches also shared the same load: one session on each side met the delay.

## No quality gain was measured

All full sessions ran the swipe-to-delete task, two per condition.

| Condition | Skill loaded | MCP used | Checks passed, of 12 | Mean cost |
| --- | --- | --- | --- | --- |
| No plugin | 0/2 | 0/2 | 8, 10 | $0.07 |
| Server only | 0/2 | 0/2 | 9, 10 | $0.07 |
| Old description | 0/2 | 0/2 | 11, 11 | $0.08 |
| New description | 2/2 | 1/2 | 11, 11 | $0.11 |
| Skill invoked by the user | 2/2 | 2/2 | 11, 11 | $0.12 |

It would be easy to present this as "8 to 10 without the skill, 11 with it". But the old-description sessions scored 11 without loading the skill or calling the server, so the content of the skill cannot explain that score. With two sessions per condition, it may be noise.

Sessions that loaded the skill cost roughly one and a half times as much as those that had it installed and did not load it. Whether that buys better UI is an open question. The checks cover behaviour such as gesture cancellation and keyboard access, not how the interaction looks or feels.

## Excluded sessions

I ran 148 sessions and analysed 126. Two of the others were smoke tests on another model. The other 20 were contaminated: my personal `CLAUDE.md` had been loaded, because the flag that limits settings sources does not cover it.

In that batch the old description activated on 3 of 5 UI tasks. Adding them back moves its result from 8/15 to 11/20, about the same rate. The excluded rows are in the published data.

## Limits

- One model, one client version, one small project. Codex and other agents that read skills were not tested.
- Few distinct prompts, repeated.
- Only Claude Code's 20 built-in skills competed for attention. It [drops some descriptions](https://code.claude.com/docs/en/skills) when the listing overflows its budget, so a crowded setup may behave differently.
- The server was a local build. A published install starts through `npx`, with different timing.
- The full sessions used the new description without the added instruction. The two together were never run to the end of a task.

## What I would do next time

- Write the holdout prompts first, then check them for words shared with the description.
- Run both descriptions in one interleaved batch, with equal repetitions, and avoid starting several batches at once.
- Record discovery, activation, MCP use and quality as separate columns, and log what the tool search answered.
- Read one full session log before running the rest.

If you maintain a skill, I would like to know whether you see the same pattern, especially on another model or with many skills installed. Prompts that would make a fair holdout are welcome as [issues](https://github.com/khodossss/open-ui-mcp/issues).

*open-ui-mcp is my own project. It is not affiliated with Open UI, the collection it reads from.*
