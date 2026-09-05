# Korpis: specimen / Termo direction

Updated 2026-09-05 from the user's gray pixel-type specimen and technical-report references, with the vault's `design-systems/termo-dark/system.md` as the structural source.

- One regular-weight monospace font throughout; typography, rules, and position carry hierarchy.
- Paper defaults to neutral gray (`#c5c5c1`) with dark ink, following the supplied images. The persistent Dark / Paper control selects Termo Dark's warm charcoal (`#1c1917`) and bone (`#f2ede4`) alternative.
- Square corners, no shadows, no gradients, no eased interaction states. Solid rules define sections; dashed rules divide repeated material. Commands are bracketed and invert on hover.
- A small block-built K references the large pixel glyph in the specimen without turning the writing app into a type showcase.
- Larger writing text (16.5px) and titles (22px) deliberately depart from Termo's strict 16px ceiling. Controls remain 11px with at least 40px hit targets. This is an adaptation for writing, not an exact copy of the vault system.
- Muted ink and structural-rule values were strengthened where needed for this interface. Paper uses the supplied reference's neutral gray rather than Termo's warm putty.

## Font

[Departure Mono](https://github.com/rektdeckard/departure-mono), version 1.500, copyright 2022–2024 Helena Zhang. Official asset retrieved from `public/assets/DepartureMono-1.500.woff2`; bundled locally as `web/fonts/departure-mono.woff2` (22,496 bytes). SIL Open Font License 1.1 retained in `web/fonts/OFL.txt`.

The app does not load fonts from a third-party CDN. Berkeley Mono remains a local fallback; its installed proprietary font files were not copied into the repository.

The vault and supplied source images were read as design references and left unchanged. No writing-session or generation schema changed.

Validation: all 19 regression tests pass, including the bundled-font HTTP route. Browser checks covered generation/keep/add, both appearances, narrow-screen Material and Composition views without horizontal overflow, and appearance persistence on reload. Enabled text contrast is at least 4.63:1 on paper and 5.85:1 on dark; disabled controls are deliberately dimmer. Browser console checks were clear.
