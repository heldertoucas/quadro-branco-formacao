---
title: "Mission M2c — Test Fortress for quadro-branco-formacao"
type: openspec
project: PRJ-0009
status: applied
created: "2026-12-12"
---

# Mission M2c — Test Fortress for `quadro-branco-formacao`

## Problem & Goal
`quadro-branco-formacao` (`index.html`, `futuro-digital.html`, `proj-multifile/`, `webcam-studio.html`, and `render-config.json`) delivers offline-first classroom whiteboard, gamification, timer, polling, scoreboard, and procedural slide capabilities without a build pipeline or an automated test suite. Because core logic lives in standalone HTML `<script>` blocks and vanilla JS modules, regressions in canvas/geometry math, countdown edge cases, `localStorage` persistence, dual-screen `BroadcastChannel` sync, or DOM XSS escaping can silently break classroom sessions.

The goal is to establish a zero-install, 100% offline, deterministic automated **Test Fortress** powered by Node's native `node:test`, `node:assert/strict`, and `node:vm` runners, accompanied by surgical hardening guards for real edge-case and DOM-safety defects uncovered during codebase inspection.

## Scope & Non-Goals

### In Scope
- **Zero-Install Offline Test Harness (`tests/helpers/dom-sandbox.mjs`)**: Deterministic virtual DOM, HTML parser/serializer for `DOMParser`, recording Canvas 2D context, fake timers (`setInterval`/`setTimeout`/`requestAnimationFrame`), in-memory `localStorage`, and multi-peer `BroadcastChannel` executing the real scripts extracted from `index.html`, `futuro-digital.html`, and `proj-multifile/*.js`.
- **Pillar 1 — Transform, Canvas & Geometry Math (`tests/transform-canvas-geometry.test.mjs`)**:
  - Ink canvas shape math (`line`, `rect`, `circle`/ellipse minimum radius, `arrow` trigonometric wings), `NaN`/`Infinity` coordinate guards, falsy-zero coordinate handling (`clientX === 0`), resize pixel preservation, and quadratic Bézier midpoint smoothing.
  - Zoom clamping (`Ctrl + wheel` `[0.5, 5.0]` in `index.html` and `[0.5, 2.0]` in `futuro-digital.html`), optical typography scaling curve & bounds, and history/queue undo-redo navigation invariants.
  - Procedural Canvas wave models (Models 1, 2, 3), DPR transforms, particle collision-avoidance bounding boxes, and zero-division guards in `futuro-digital.html`.
- **Pillar 2 — Timer & Pedagogical Tool Logic (`tests/timer-pedagogical-state.test.mjs`)**:
  - Countdown timer formatting, tick-by-tick lifecycle, completion alerts, stop/reset/restart, extension mode, SVG dashoffset zero-division guard, and negative/zero/`NaN`/`Infinity` duration guards.
  - Session persistence (`saveSession`, `loadSession`, `resetSession`), per-key malformed-JSON & wrong-type recovery, `localStorage` error resilience, `slideData` + URL parameter precedence, and JSON/text configuration export.
  - Scoreboard, Poll (including 0-vote bar guard and keyboard shortcuts), Dice, Name Picker, two-click Clear Guard, Teacher ↔ Projector `BroadcastChannel` sync, and offline Web Audio API `playSynth` fallback.
- **Pillar 3 — Security & DOM Safety (`tests/security-dom-safety.test.mjs`)**:
  - `safeSanitize` XSS firewall matrix (tags, event handlers, dangerous attributes, CSS `style` injection, `DOMParser` fallback path, non-string inputs).
  - End-to-end HTML/SVG/XSS escaping on QR captions, poll labels, victory screen badges, picker modal defaults, and projector reveals.
  - Safe URL handling (natural URL zero-width breaking, zero-width stripping in slide creation, safe image URL protocol validation in `futuro-digital.html`).
  - Full Portuguese (PT-PT) diacritics and typographic symbol preservation across all rendering, sanitization, persistence, and export flows.
  - Static HTML structural integrity and offline audio asset verification.
- **Surgical Hardening Fixes**: Minimal, backwards-compatible guards in `index.html`, `futuro-digital.html`, and `proj-multifile/features.js` to close uncovered XSS interpolation gaps, non-finite coordinate/duration edge cases, zero-division risks, and per-key `localStorage` JSON recovery.

### Non-Goals
- Introducing build systems, bundlers, external npm dependencies, or CDN links.
- Running live network requests, Playwright browser recordings, or external API calls.
- Altering classroom visual styling, themes, or interactive layout contracts.

## Tasks
- [x] Inspect repository codebase (`index.html`, `futuro-digital.html`, `proj-multifile/`, `webcam-studio.html`, `render-config.json`) and catalog testable invariants and edge-case defects.
- [x] Create OPSX lite specification (`openspec/changes/20261212-quadro-test-fortress.lite.md`).
- [x] Apply surgical edge-case & DOM-safety hardening guards in `index.html`, `futuro-digital.html`, and `proj-multifile/features.js`, and add a zero-install `test` script in `package.json`.
- [x] Implement zero-install headless DOM/Canvas/Timer/BroadcastChannel test harness (`tests/helpers/dom-sandbox.mjs`).
- [x] Implement Pillar 1 test suite (`tests/transform-canvas-geometry.test.mjs`).
- [x] Implement Pillar 2 test suite (`tests/timer-pedagogical-state.test.mjs`).
- [x] Implement Pillar 3 test suite (`tests/security-dom-safety.test.mjs`).
- [x] Execute full test suite locally and verify 100% green exit code; record verbatim output below and in `$HOME/.du-worker/m2/quadro/out/REPORT.md`.
- [x] Package all added/modified files into `$HOME/.du-worker/m2/quadro/out/quadro-test-fortress-files.tar.gz` and update `$HOME/.du-worker/m2/quadro/status.txt`.

## Verification & Evidence

### Command
```bash
/usr/local/nvm/versions/node/v26.14.0/bin/node --test --test-reporter=spec tests/*.test.mjs
```

### Verbatim Output (Exit Code: `0`)
```text
▶ Pillar 3: Security, DOM Safety & Portuguese Diacritics
  ▶ XSS Firewall — safeSanitize() & escapeHtml() (index.html)
    ✔ strips dangerous HTML/SVG/script/iframe/object/embed/img/style/link tags completely (39.859536ms)
    ✔ strips event handlers, href/src, and CSS injection vectors while preserving safe formatting tags (28.581211ms)
    ✔ escapes safely via textContent fallback when DOMParser throws, and handles non-strings (12.366959ms)
  ✔ XSS Firewall — safeSanitize() & escapeHtml() (index.html) (82.399486ms)
  ▶ End-to-End DOM XSS Escaping Across Pedagogical Surfaces
    ✔ neutralizes XSS in updateDisplay, QR captions, poll labels, victory badge, picker modal, and projector reveal (48.809521ms)
    ✔ neutralizes XSS in proj-multifile QR view, poll labels, and BroadcastChannel sync (23.182426ms)
  ✔ End-to-End DOM XSS Escaping Across Pedagogical Surfaces (72.492225ms)
  ▶ Safe URL Handling & Natural Link Wrapping
    ✔ inserts zero-width spaces after URL separators without corrupting short normal words (24.025424ms)
    ✔ rejects dangerous image URL protocols and permits safe URLs in futuro-digital.html (18.347751ms)
  ✔ Safe URL Handling & Natural Link Wrapping (42.936702ms)
  ▶ Portuguese (PT-PT) Diacritics Preservation
    ✔ preserves full PT-PT diacritics across sanitization, display, animation, persistence, poll, and slide export (44.846092ms)
  ✔ Portuguese (PT-PT) Diacritics Preservation (45.048883ms)
  ▶ Static HTML Structural Integrity & Offline Asset Verification
    ✔ verifies clean HTML termination, unique DOM IDs, and no literal template placeholders (2.884709ms)
    ✔ verifies all local offline audio assets in SOUNDS exist on disk and render-config.json is valid (9.031035ms)
  ✔ Static HTML Structural Integrity & Offline Asset Verification (12.160563ms)
✔ Pillar 3: Security, DOM Safety & Portuguese Diacritics (256.268073ms)
▶ Pillar 2: Timer, Pedagogical Utilities & State Persistence
  ▶ Countdown Timer Edge Cases (index.html)
    ✔ formats MM:SS accurately, counts down to 00:00, celebrates, and auto-hides after 5s (44.813745ms)
    ✔ rejects zero, negative, NaN, and Infinity timer durations safely (23.213865ms)
    ✔ stops cleanly mid-countdown, cancels pending timeouts, and restarts without interval leaks (13.676776ms)
  ✔ Countdown Timer Edge Cases (index.html) (83.289835ms)
  ▶ Multifile Timer Extensions & SVG Zero-Division Guard (proj-multifile/features.js)
    ✔ supports live time extension, hectic threshold <= 10s, and guards zero/negative/NaN durations (14.565282ms)
  ✔ Multifile Timer Extensions & SVG Zero-Division Guard (proj-multifile/features.js) (14.82614ms)
  ▶ State Persistence & Malformed-JSON Recovery
    ✔ round-trips scores, queue, history, historyIndex, and active poll across reloads (30.556433ms)
    ✔ recovers gracefully from malformed JSON, wrong types, and out-of-range historyIndex per key (22.179101ms)
    ✔ handles localStorage QuotaExceededError / SecurityError without crashing (14.347528ms)
    ✔ resets session state and clears localStorage only when modal confirmed (12.985039ms)
    ✔ recovers from malformed slideData JSON in futuro-digital.html and exports configuration cleanly (58.016789ms)
  ✔ State Persistence & Malformed-JSON Recovery (138.941941ms)
  ▶ Pedagogical Tools: Scoreboard, Poll, Dice, Picker & Clear Guard
    ✔ manages scoreboard points (>= 0 floor), single winners, ties, and zero-score guard (25.730346ms)
    ✔ manages poll votes, 0-vote bar guard, keyboard shortcuts, and tie/winner resolution (22.341237ms)
    ✔ rolls dice to valid sum [2..12] across 20 ticks and cleans up interval on dismiss (17.331869ms)
    ✔ guards picker against < 2 names and selects a valid participant after 30 spins (8.27417ms)
    ✔ enforces two-click confirmation on app.clear() within 2.5s window and immediate force clear (13.02246ms)
  ✔ Pedagogical Tools: Scoreboard, Poll, Dice, Picker & Clear Guard (87.210868ms)
  ▶ Dual-Screen Teacher ↔ Projector Sync & Offline Web Audio Fallback
    ✔ synchronizes teacher state, ping/pong, suspense reveal, and blocks slave broadcasts (30.8395ms)
    ✔ falls back to procedural Web Audio synthesis for all sound keys when audio playback fails offline (22.126271ms)
    ✔ bootstraps brand, mode, theme, timer, scoreboard, and Zen idle timeout from URL params (17.275849ms)
  ✔ Dual-Screen Teacher ↔ Projector Sync & Offline Web Audio Fallback (70.697315ms)
✔ Pillar 2: Timer, Pedagogical Utilities & State Persistence (396.076012ms)
▶ Pillar 1: Transform, Canvas & Geometry Math
  ▶ Ink Canvas Shapes & Coordinate Math (index.html)
    ✔ draws straight line with exact start and end coordinates (45.674931ms)
    ✔ normalizes reversed rectangle drag (bottom-right to top-left) to non-negative width/height (24.967336ms)
    ✔ computes ellipse center/radii accurately and guards against zero-radius collapse (21.263496ms)
    ✔ computes trigonometric arrow head wings (headlen=16, ±30 deg) accurately across quadrants (15.124812ms)
    ✔ guards against NaN, Infinity, and -Infinity coordinates in drawShape/start/draw (13.869651ms)
    ✔ preserves coordinate x=0 or y=0 on shape stop (falsy zero coordinate guard) (17.27579ms)
    ✔ preserves canvas artwork on window resize and restores brush properties (15.839004ms)
  ✔ Ink Canvas Shapes & Coordinate Math (index.html) (156.96776ms)
  ▶ Multifile Ink DPR Scaling & Quadratic Bézier Midpoints (proj-multifile/features.js)
    ✔ guards against zero-dimension canvas getImageData on initial resize and applies DPR scaling (7.675608ms)
    ✔ computes smooth quadratic Bézier midpoint control curves and broadcasts ink_stroke_v2 (13.318537ms)
  ✔ Multifile Ink DPR Scaling & Quadratic Bézier Midpoints (proj-multifile/features.js) (21.520303ms)
  ▶ Zoom Clamping & Optical Typography Scaling
    ✔ clamps Ctrl+wheel manual zoom strictly within [0.5, 5.0] in index.html (19.012567ms)
    ✔ clamps Ctrl+wheel title scale strictly within [0.5, 2.0] in futuro-digital.html (33.959771ms)
    ✔ enforces optical typography scaling monotonicity, bounds, and NaN/Infinity/negative guards (14.470185ms)
  ✔ Zoom Clamping & Optical Typography Scaling (67.811773ms)
  ▶ Undo/Redo History & Queue Stack Invariants (index.html)
    ✔ maintains history deduplication, strict index bounds, FIFO queue priority, and nav visibility (19.669555ms)
  ✔ Undo/Redo History & Queue Stack Invariants (index.html) (19.865122ms)
  ▶ Procedural Waves & Particle Collision Avoidance (futuro-digital.html)
    ✔ renders all 3 wave models with finite geometry and proper closure points (19.891772ms)
    ✔ guards against zero-dimension stage in wave rendering, particle obstacle math, and mousemove parallax (20.027208ms)
    ✔ places randomized particles strictly outside logo, headline, and team-image obstacle bounding boxes (21.112432ms)
  ✔ Procedural Waves & Particle Collision Avoidance (futuro-digital.html) (61.561833ms)
✔ Pillar 1: Transform, Canvas & Geometry Math (328.778981ms)
ℹ tests 43
ℹ suites 18
ℹ pass 43
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 1311.118414
```
