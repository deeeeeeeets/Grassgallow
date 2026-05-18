# Grassgallow Changelog

All notable changes to this game are documented here.
Format loosely follows [Keep a Changelog](https://keepachangelog.com/),
versioning follows [SemVer](https://semver.org/).

---

## [0.9.0] — 2026-05-17 — "Book One Alpha"

**First tagged release.** Book 1 (Farm → Forest → Cave → Maze → Garden →
Courtyard → Exam → Five Halls → Smedryk) is content-complete and
externally playtested.

### Story / content
- **Intro cinematic** with canvas-rendered sprites, animated staff
  fly-to-ground + rise-by-Mind, atmospheric dusk background, full
  dialogue rewrite that drives a slow detective-style recognition
  beat (eyes → parents? → age? → Mira's son).
- **Five elemental arenas**, each with two-wave structure tied to a
  specific spell mechanic:
  - Air — wind-bolt target shooting
  - Fire — burn webs + kill spiders
  - Water — whack-a-mole lava floor (W1), heal wounded students (W2)
  - Earth — block cannon arrows with stone shield
  - Mind — telekinetic color-sort orbs onto pads
- **Smedryk boss fight** with three phases (fire bolts → cinder spawns →
  enrage with fire walls), HP bar, phase-keyed dialogue.
- **Lore**: Mira and Eldwin (Kote's parents) killed by the Council
  fifteen years ago; Wicksworth + Aldric both assumed Kote died;
  Smedryk is the first of "Five Heads"; the Amulet of Cinders drops
  on his defeat.

### Systems
- Save / Load with localStorage, single slot, versioned schema.
- Auto-save checkpoints: exam complete, each arena win, Smedryk death.
- Equipment system with 10 slots: Hat, Robe Top, Robe Legs, Boots,
  Main Hand, Off Hand, Gloves, Cloak, Ring, Amulet. Farmer's clothes
  default for new game; weapons live in Main Hand.
- Speedrun timer with Options toggle (top-right HH:MM:SS).
- Volume persistence across sessions (Music / SFX / Mute).
- Reset Game restarts from the intro cinematic.

### Audio
- Four music tracks (peaceful / adventure / mysterious / academy)
  + boss track that takes over during the Smedryk fight.
- Eight SFX (pickup / reward / hit / miss / spell / mind / death /
  levelup / damage / wrong / wind).
- All synthesized via Tone.js — zero external audio files.

### Visual polish
- Camera shake on damage / boss phase transitions.
- Per-area palette tint overlay (warm farm, cool forest, etc.).
- Player halo gradient under Kote.
- Hub progress banner ("Developing the foundations: N/5") + per-arch
  completion checkmarks.

### Known gaps (planned for 0.9.x → 1.0.0)
- Book 2 content unstarted.
- Itch.io publishing prep (cover image, screenshots, listing copy).
- Additional equipment drops beyond Wizard's Hat and Amulet of Cinders.
- Difficulty tiers per arena (currently single difficulty).

### Tested on
- Chrome (primary)
- One external alpha tester ran a full playthrough — "loved it."
