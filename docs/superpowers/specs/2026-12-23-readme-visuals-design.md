# README visuals — design

## Intent

The GitHub README should show at a glance what Open UI is, and prove the claim behind the project: an agent designs interactions better with open-ui-mcp than without it.

## Goals

- A hero banner at the top of the README.
- A side-by-side recording: the same task built by an agent without Open UI and by one with open-ui-mcp.
- A diagram of how the server works.

## Non-goals and anti-goals

- No Open UI media (frames, posters, videos) in the repository or README: NOTICE promises the project contains none, upstream has no license, and the frames show third-party apps. The recording shows only components the agents wrote.
- No staged comparison: both sides are real, single runs; if the difference is weak, report it rather than re-run until it looks good.
- Nothing added to the npm package (`files` covers only `dist`, `denylist.json`, `NOTICE`).

## Approaches

| Approach | Trade-off |
|---|---|
| Animated SVG terminal | Shows the mechanics, not the value (dropped after the first version) |
| **Real A/B experiment, recorded (picked)** | Proves the value; costs two agent runs, result is not guaranteed |
| Hand-made "before / after" | Cheap, but misleading |

## Design

Experiment:

- Task (identical for both): swipe picker for the onboarding step "Choose your daily goal", five levels, given design tokens, one self-contained HTML file for a 390×844 viewport, pointer drag, arrow keys, reduced motion, root marked `data-demo="picker"`.
- Agent A: no Open UI. Agent B: the open-ui-mcp tools through a CLI bridge, plus the plugin's `SKILL.md`. Same model, no web access for either.
- Recording: Playwright plays one script on both pages: slow drag, fast flick, short drag that should cancel, drag back, arrow keys; a touch dot shows the pointer. ffmpeg composes both side by side with labels into `docs/media/compare.gif`.
- README caption: same prompt, same model, one run each; the two pages' source lives in `docs/demo/`.

Static images: `docs/media/hero.svg` (banner) and `docs/media/how-it-works.svg` (diagram), each with its own background, system fonts only.

## Outcome (2026-12-23)

- Larger model, longer prompt (three tasks): both sides polished, Open UI only slightly ahead. Not shipped.
- Claude Haiku, short prompt (goal step, tab bar, favorites button): Open UI clearly better on the goal step and the tab bar, worse on the favorites button, where the card is mostly illustration. The two wins go in the README; all three runs, the prompts and the disclosed edits (placeholder names; the tab bar re-run for English UI text) go in `docs/demo/`.

## Left to the builder

GIF size and frame rate, label wording, layout of the composition.
