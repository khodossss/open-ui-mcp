# From three real apps to one screen

<!-- full video -->

<picture>
  <source media="(prefers-reduced-motion: reduce) and (max-width: 600px)" srcset="../../img/demo-narrow-cover.png">
  <source media="(prefers-reduced-motion: reduce)" srcset="../../img/demo-cover.png">
  <source media="(max-width: 600px)" srcset="../../img/demo-narrow.gif">
  <img src="../../img/demo.gif" width="100%" alt="Three references, one original design. FocusPomo: the picture grows with the value. Nike Run Club: the number bounces and settles. Stoic: the scale moves, the marker stays. Lines lead from each to its part of a new reading app screen: a growing stack of books, the minutes, and a ruler.">
</picture>

**[▶ Try the interactive demo](https://khodossss.github.io/open-ui-mcp/)**, or open [index.html](index.html) from a copy of this repository.

**The task:** "Design the daily goal picker for my reading app. Look at how real apps do it first."

## 1. Search

| Call | Found |
|---|---|
| `search "ruler"` | 9 entries: Duolingo, CRED, FocusPomo, Habitastic, Stoic, Edits |
| `search "rating slider springy number"` | 489 entries, Nike Run Club is the first |

Then `get_entry` and `get_image` for three of them. The calls with their arguments and results are in [calls.json](calls.json).

## 2. Read

| Entry | What it does well | What we took |
|---|---|---|
| **FocusPomo Stopwatch Slider** [`1256177599`](https://github.com/21ar/open-ui/blob/main/guides/references/1256177599/DESIGN.md) | A picture above the scale grows with the time you choose | A picture that grows: here, a stack of books |
| **Nike Run Club Difficult Slider** [`1180743761`](https://github.com/21ar/open-ui/blob/main/guides/references/1180743761/DESIGN.md) | The number grows a little too far and settles, and the words under it change at once | The spring of the number, the live caption |
| **Stoic Slider** [`1743457924`](https://github.com/21ar/open-ui/blob/main/guides/references/1743457924/DESIGN.md) | The scale glides under a fixed marker and stops cleanly on a minute | The ruler, the inertia, the clean stop |

The guides also list what is easy to forget. From there: keep the old value when a gesture is cancelled, offer a keyboard or buttons next to the gesture, tell a short drag from a quick flick.

## 3. Build it in the app's own style

The screen is one file without libraries: [app.html](app.html).

| What | How it behaves |
|---|---|
| **Drag** | The scale follows your finger. The ends are soft |
| **Flick** | It travels on and stops on a whole minute |
| **Tiny movement, or Escape** | Nothing changes |
| **Keyboard** | Arrows: 1 minute. Page Up and Page Down: 5. Home and End: the limits |
| **Buttons** | Plus and minus, 48 px |
| **Screen reader** | A slider that says "20 minutes. A proper sit-down" |
| **Reduced motion** | No travel and no bounce, the same result |

Colors, type and the books belong to the invented reading app and are set as tokens at the top of the file. A script checked the behavior in Chrome at 320, 390 and 430 px. We did not test on real phones or with a screen reader.

## What is real

- **The calls and their results.** open-ui-mcp 0.2.2 from npm, December 28, 2026. A script sent the calls that Claude chose.
- **The screen.** Claude wrote it from the three guides, their images and the extra help named below. In the video you see this screen, moved by a script.

## What we prepared

- **We chose the task**, and the reading app is invented.
- **The drawings of the three ideas are ours.** We do not show the recordings, because they belong to the apps. Follow the codes in the table to see them.
- **We gave extra help.** The server gives an agent a written guide, a still image and a link, not the video. For this demo Claude also looked at frames of the three recordings, which we extracted separately, and it revised the screen after checks. An ordinary session has only the guides and images.
- **The video leaves out** the reading, the thinking and the coding, and names each app once although some came up several times.

## What it does not show

This is one example, made with care to explain the idea. It does not show how often references lead to a better screen. The [comparison with and without references](../README.md) is one run on each side, and includes a task where they did not help.
