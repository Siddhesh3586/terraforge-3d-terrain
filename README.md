# TerraForge — Procedural 3D Terrain Studio

Generate a whole 3D landscape from one seed number, then orbit it, fly over it, flood it and survey it — entirely in the browser.

**Live:** https://siddhesh3586.github.io/terraforge-3d-terrain/

## What it does
- **Procedural heightmaps** — layered value-noise (fBm, up to 6 octaves) with ridge folding (`1 − |noise|`) for sharp crests; deterministic, so the same seed always rebuilds the same mountains.
- **6 landform presets** — Sahyadri Ridge, Himalaya Wall, Deccan Plateau, Volcano Island, Coastal Dunes, Canyon Country (terraced).
- **Software 3D renderer** — 6,800+ shaded polygons, painter-sorted per frame, sun-angle lighting from face normals. No WebGL, works everywhere.
- **Flyover mode** — cinematic auto-orbit with breathing pitch/zoom; drag, pinch, scroll or arrow keys to take control.
- **Live controls** — water level (flood the valleys), mountain height, sun angle, ruggedness, solid/contour/wireframe render modes.
- **Contour survey map** — top-down hypsometric map with contour lines and graticule; tap to drop a survey pin (elevation, slope, grid reference) that also appears as a flag in 3D.
- **Elevation profile** — west→east cross-section with water line.
- **Saved worlds** — pin favourite seed+preset combos with map thumbnails (localStorage), export PNG snapshots, copy a seed link that recreates the exact terrain.

## Tech
Vanilla HTML/CSS/JS, Canvas 2D, GSAP entrance layer (fail-soft). No backend, no uploads, no external data — terrain is generated locally from the seed.

Part of the road to 100 live projects by 30 Dec 2026 — project № 77.
