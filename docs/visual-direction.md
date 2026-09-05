# Korpis: restrained Termo direction

Updated 2026-09-05 from the user's follow-up: simplify the interface, tighten spacing, reduce type sizes, and use Berkeley Mono everywhere except the existing Korpis wordmark. The vault's `design-systems/termo-dark/system.md` informs the compact scale and interaction treatment; the supplied gray specimens inform the paper appearance.

- Berkeley Mono regular: 11px writing, 13px poem title, 10px controls, 9px metadata. No bold or italic UI styles.
- Keep the 22px Departure Mono wordmark. Remove the separate pixel glyph, byline, numbered headings, decorative footer, and repeated editing instructions.
- Bound the desktop workspace to 1120px inside a 32px outer frame, with two columns separated by 32px of space. No full-height divider or forced full-screen desk.
- Use 28px desktop controls and 24px line tools. Retain 40px targets for coarse pointers. Show line tools on hover or keyboard focus on devices with a precise pointer; keep them visible on touch devices and while Origins is open.
- Square corners, no shadows, no gradients, no animation. Use restrained solid structural rules, faint dashed passage separators, bracket commands, and instant hover inversion.
- Paper retains neutral gray (`#c5c5c1`) and dark ink. The persistent Dark / Paper control selects Termo's charcoal (`#1c1917`) and bone (`#f2ede4`), with quiet structural borders (`#4a443d` and `#332e2a`).

## Fonts

Berkeley Mono is resolved with CSS `local('Berkeley Mono')` / `local('BerkeleyMono-Regular')`, using the user's installed regular font. Its proprietary font files are not copied or committed. Machines without Berkeley Mono use their system monospace fallback.

[Departure Mono](https://github.com/rektdeckard/departure-mono), version 1.500, copyright 2022–2024 Helena Zhang, is bundled as `web/fonts/departure-mono.woff2` with its SIL Open Font License 1.1 in `web/fonts/OFL.txt`. It is used only for the wordmark. No external font requests are made.

The vault and reference images were left unchanged. No generation or writing-session schema changed.

## Validation

All 19 regression tests pass. Browser checks cover generation, word selection and keep, adding and editing a fragment, splitting and rearranging lines, undo, and poem export. Keyboard focus reveals the compact line tools. Desktop and 390px views have no horizontal overflow. Temporary test writing is undone before the final reload.
