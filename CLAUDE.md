# Grassgallow - Top-Down 2D RPG

## Project Overview
A Pokemon/Zelda-style top-down 2D RPG built as a single React JSX component using HTML5 Canvas rendering. All assets drawn with JavaScript code (no sprites/images). Player is Kote, an orphan half-fae teenager discovering magic.

## Tech Stack
- React (JSX) with Vite
- HTML5 Canvas API for all rendering (no images, everything drawn with code)
- Tone.js for synthesized music and SFX (`npm install tone`)
- Single file: `src/App.jsx` (currently ~1300 lines)
- Run: `npm run dev` → `http://localhost:5173/`

## Architecture
- Game state lives in `gameRef.current` (useRef)
- 60fps game loop in useEffect with requestAnimationFrame
- Tile-based maps (32px tiles), each area is a {data:2D array, rows, cols} object
- Camera follows player with smooth lerp
- Y-sorted entity rendering for depth
- React state for overlays (inventory, pause, dialogue, death)

## Key Constants
- GW=800, GH=500 (canvas size)
- T=32 (tile size)
- HUD_H=37 (solid opaque HUD bar at top, camera offsets below it)

## Controls
- WASD/Arrows: Move
- E: Cast Spell Slot 1 / Mind interactions
- Q: Cast Spell Slot 2
- F: Melee attack
- I: Inventory (Items tab + Spells tab)
- Space: Examine/Talk to NPCs
- Shift: Dodge roll (once learned)
- M: Mute toggle
- P/Esc: Pause menu

## Game Flow
### Chapter 0: Journey to Grassgallow
Farm → Hut (interior) → Entana Forest (enemies, NPCs, fog, treant boss) → Secret Cave (hat puzzle) → Entana Maze (6 rooms + secret riddle path) → Gardens → Gargoyle dialogue

### Chapter 1: Grassgallow Academy
Courtyard (explorable, statue, students, proctor) → Marcus confrontation → Choice (Duel/Peaceful) → Walk to Exam Hall → Wicksworth Exam (10 questions) → Great Hall → Elemental Hallways → Training Grounds

## Spell System
2 equipped slots (E=slot1, Q=slot2), fully swappable via Inventory→Spells tab. Click equipped spell to remove.

| Spell | Cost | Behavior |
|---|---|---|
| Mind L1 | 3 mana | Pull light items, push light enemies. Heavy enemies="Too heavy..." |
| Air L1 | 4 mana | Long range projectile, 1 dmg, staggers. Dark outline for visibility. |
| Fire L1 | 5 mana | Short range fan (3 projectiles), 3 dmg, 30% burn (1dmg/2s 10s), burns webs |
| Water L1 | 1 mana/tick | Hold-to-channel heal, 1 mana→1 HP per ~2s, can't move while channeling |
| Earth L1 | 5 mana | Rock wall shield for 4s, blocks projectiles |

## Hall Structure (Great Hall → Hallway → Training Ground)
- Great Hall: central hub with 5 labeled archways
- Each element: Hallway (long room, 3 student NPCs with element-themed personalities, decorations) → Training Ground (proctor, spell unlock on first visit, arena challenges)
- Proctor dialogue is DYNAMIC based on visit order (getHallDlg function counts non-mind halls visited)
- Graven (Earth) always gets: "There will be no foolish wand waving, or silly incantations in this classroom."

## Training Arenas (per element)
- Air: Hit 3 moving targets with air projectile
- Water: Run across hot coals while channeling heal
- Fire: Burn through web barriers + kill spiders
- Earth: Block 10 incoming arrows with stone shield
Each has timer. Complete→reward SFX. Exit south to hallway.

## Audio System
- 4 music tracks: peaceful (farm/hut), adventure (forest), mysterious (maze/cave), academy (courtyard/halls)
- Auto-switches based on area
- 8 SFX: pickup, reward, hit, miss, spell, death, levelup, damage, wrong
- Separate Music/SFX volume sliders in pause menu
- All synthesized via Tone.js

## Important Patterns
- `pass(map,x,y,w,h)` — tile collision check (blocks on tiles 1,2,4,5)
- `safeM(map,obj,nx,ny)` — safe move with axis sliding
- `addI(player,itemId)` — add item to inventory
- `grantXP(g,amount)` — add XP with Book of Knowledge bonus
- `doFade(g,text,callback)` — fade transition with text
- `sfx(type)` — play sound effect
- `swTk(name)` — switch music track
- NPCs have "!" markers above them when interactable

## Style Notes
- Font: Palatino Linotype, serif
- UI: dark translucent panels with gold borders
- HUD: solid opaque bar (#0a0a12) with gold bottom border
- Colors defined in C object
- Element colors: mindC="#6a4aaa", airC="#88aacc", fireC="#cc6644", waterC="#4488aa", earthC="#8a7a4a"
