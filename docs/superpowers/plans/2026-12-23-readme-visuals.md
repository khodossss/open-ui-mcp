# README visuals Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add a hero banner and a how-it-works diagram to the README.

**Architecture:** Hand-written SVG files in `docs/media/`, referenced from `README.md` with `<img>`, animated with CSS keyframes inside the SVG.

**Tech Stack:** SVG + CSS animations; ffmpeg or a browser for checking renders.

**Spec:** `docs/superpowers/specs/2026-12-23-readme-visuals-design.md`

## Global Constraints

- No Open UI media in the repo or README.
- System font stacks only; each SVG has its own background (works on light and dark GitHub themes).
- `package.json` `files` unchanged.

## Review Focus

- GitHub serves README SVGs through `<img>`: no scripts, no external fonts or images; CSS animation must work there → open each SVG standalone in a browser as `<img>`.
- Narrow viewports: SVGs scale with `width="100%"` and a `viewBox`.
- Dark theme: text contrast against each SVG's own background.
- Reduced motion: animations stop under `prefers-reduced-motion`.

---

### Task 1: hero.svg

**Files:** Create `docs/media/hero.svg`

- [ ] Draw banner 1280×400: title `open-ui-mcp`, tagline "Open UI for AI agents", stats "2,400+ interactions · 500+ apps", abstract phone screens with motion arcs.
- [ ] Render in a browser as `<img>`, check: text readable, nothing clipped.

### Task 2: comparison (dropped)

The animated terminal was replaced by a recorded A/B experiment; its result was too close to ship (see the spec's Outcome).

### Task 3: how-it-works.svg and README

**Files:** Create `docs/media/how-it-works.svg`; Modify `README.md`

- [ ] Diagram: clients → open-ui-mcp (catalog · cache · ETag) → 21ar/open-ui.
- [ ] README: hero at top, diagram at top of "How it works".
- [ ] `npm test` still passes; commit.
