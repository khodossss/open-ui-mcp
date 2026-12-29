# With and without references

**These are three early examples, not a measurement.** One run per side cannot show how often references help. In two tasks the page with references came out better in our own view, in one it came out worse.

<picture>
  <source media="(max-width: 600px) and (prefers-color-scheme:dark)" srcset="../img/with-without-narrow-dark.png">
  <source media="(max-width: 600px)" srcset="../img/with-without-narrow-light.png">
  <source media="(prefers-color-scheme: dark)" srcset="../img/with-without-wide-dark.png">
  <img src="../img/with-without-wide-light.png" width="100%" alt="Two tasks, each without and with references. Daily goal: without references the card slides out from under its own number during a swipe, with references the number stays in place above a slider with marks. Tab bar: without references a flat bar, with references a floating bar with a highlighted tab.">
</picture>

The same short task and the same model (Claude Haiku), one run per side. The right-hand agent had the open-ui-mcp tools, a paragraph in its prompt that told it to use them, and the plugin's [`open-ui` skill](../../plugin/skills/open-ui/SKILL.md) to follow. Its tools ran through a small command-line bridge to the same server. Neither agent had web access, and neither checked its page in a browser. Each folder holds both pages as the agents wrote them, plus the recording.

The recording plays one script on both pages: a slow drag, a fast flick, a short drag that should cancel and a drag back for the goal step; four tab taps for the tab bar; three taps for the favorites button. A white dot marks the pointer.

| Task | Result | Open UI entries the agent used |
|---|---|---|
| [Daily goal step](goal/) | **With Open UI is better.** Without it, the digits overlap mid-swipe and the progress bar slides out of its card; with it, a clean tick slider | CRED Tyre Slider, Duolingo Math Slider |
| [Tab bar](tabs/) | **With Open UI is better.** A floating bar with a sliding pill against a flat bar that only recolours the active tab | Neuecast Bottom Tabs, Family Bottom Navigation |
| [Favorites button](like/) | **Without Open UI is better.** A cleaner shoe illustration and size chips; with it, a springier heart but a weaker card. Open UI covers interactions, not illustration | Threads like button, Shoe Finder |

## Prompts

Goal step:

> Make an onboarding screen where the user picks a daily goal: Casual 5 min, Regular 10 min, Serious 15 min, Intense 20 min, Insane 30 min. Regular is selected at start; a Continue button at the bottom. One self-contained HTML file. Phone size 390×844, dark theme, accent #7C5CFF. The level changes by dragging/swiping horizontally on the element with `data-demo="control"`.

Tab bar:

> Make a mobile app screen with a bottom tab bar: Home, Search, Library, Profile, each with an icon and a label; the content above changes with the tab. All UI text in English. One self-contained HTML file. Phone size 390×844, dark theme, accent #7C5CFF, icons as inline SVG. The bar carries `data-demo="tabbar"`, the tab buttons `data-tab="0"`…`data-tab="3"` in order.

Favorites button:

> Make a product card for a sneaker shop with an "add to favorites" button that toggles on tap. Product image as a CSS/SVG illustration, name, price. One self-contained HTML file. Phone size 390×844, dark theme, accent #7C5CFF. The favorites button carries `data-demo="control"`.

The right-hand agent's prompt added a paragraph naming the Open UI tools and the skill, and asked it not to copy another app's branding, text or artwork.

## Edits and re-runs

- The first tab-bar run did not specify a language, and the left-hand page came out in Russian. Both sides were re-run with "All UI text in English" added. That first run is kept in [tabs-first-run/](tabs-first-run/); there, too, the right-hand bar was the stronger one.
- The only change to the agents' pages: placeholder profile names were replaced with neutral ones.
- Earlier runs on a larger model, with a longer prompt, gave both sides polished results and only a small edge to Open UI. The gap shows most with a smaller model and a short prompt.
