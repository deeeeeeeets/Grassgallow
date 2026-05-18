# Grassgallow Development Guide

## USER PREFERENCES
- Ask clarifying questions, trim fluff, double-check outputs
- Lead with critical critiques and confidence scores
- Give nuances, never present uncertain info as confidently correct
- User loves philosophy and science (reflected in Wicksworth exam)
- Speak with game dev lingo, explain both technical and layman
- User prefers batching changes then building periodically
- "!" markers above interactable NPCs

## LORE & STORY
- Kote is half-human half-fae (doesn't know yet)
- Fae breadcrumbs: fairy ring glow, hat reflection, raven's words, ancient tree carvings, Wicksworth's "half-blood" whisper, Graven's fear at 5th element
- 5 branches: Mind, Air, Fire, Water, Earth
- Mind branch has no familiar (story hook — "why don't I get one?")
- Kote can use all 5 elements (unprecedented, tied to fae blood)

## ITEMS CLASSIFICATION
- Light (Mind L1 can pull): Carrots, herbs, berries, stones, potions, scrolls, keys, coins, staff
- Heavy (Mind L2 required): Heavy weapons, armor, boulders, crates, large artifacts
- Light enemies: Shadow Rat. Heavy enemies: Forest Imp, Thorn Sprite

## WICKSWORTH EXAM (10 questions, all 40 unique responses)

Q1: "What is magic?"
- A) A gift from the old gods → "The old gods! They never write."
- B) Energy in all living things → "Technically correct. The worst kind of correct."
- C) I have no idea → "HONESTY! In a wizard school!"
- D) A silly illusion to trick the immaterialist plebeians → "HA! The fireball has mass and velocity and a complete disregard for your ontology. Nature simply IS."

Q2: "A dragon blocks your path."
- A) Reason with it → "Dragons are excellent debaters. They always win."
- B) Fight it → "Brave! Stupid, but brave."
- C) Offer it cheese → "CHEESE! Gouda specifically. Never brie."
- D) Walk away → "I've written three papers on running away."

Q3: "Most dangerous school of magic?"
- A) Fire → "Things do tend to burn."
- B) Mind → "Interesting from someone who HAS Mind magic."
- C) Whatever you teach → "Flattery! Say it again though."
- D) Friendship → "Correct! Also emotionally exhausting."

Q4: "Glowing spellbook whispers your name."
- A) Open carefully → "Last student turned into a newt."
- B) Report it → "Responsible! Boring, but responsible."
- C) Whisper back → "I like you. Brilliant or foolish."
- D) Pretend you didn't see it → "The book will remember this."

Q5: "How many elements of magic?"
- A) Four → "Missing one. *taps forehead*"
- B) Five — don't forget mind → "Someone read the brochure."
- C) As many as we can test → "Observe and TEST! You magnificent empiricist!" (philosophy: empiricism)
- D) Seven, two illegal → "WHERE did you hear that? NEXT QUESTION."

Q6: "Student collapses during practice."
- A) Help immediately → "Healers' wing, third floor."
- B) Analyze what went wrong → "Cold but practical. Researcher or villain."
- C) Steal their items → "That's how I got these boots! I mean — WRONG."
- D) Take notes → "I took notes while my hat was on fire. Got published."

Q7: "Why study magic? (Written in the bath.)"
- A) Protect people → "Noble! Also frequently injured."
- B) Understand the world → "Magic makes the world MORE confusing."
- C) Beats farming → "I tried farming. The crops... didn't survive."
- D) It chose me → "Chills. No wait, that's a draft. WHO LEFT THE WINDOW OPEN?"

Q8: "Great power, terrible cost."
- A) Refuse → "Principled! Boring at parties."
- B) Accept — cost is the journey → "Every spell costs mana. Sometimes pants."
- C) Negotiate → "You'd do well with the fae."
- D) Test if the power is real first → "EXPERIMENT! The empirical mind survives!" (philosophy: scientific method)

Q9: "What makes a great wizard?"
- A) Raw power → "Also how buildings catch fire."
- B) Wisdom → "Professor Galden's answer. Utterly joyless."
- C) A good hat → "FINALLY someone understands!"
- D) Curiosity → "The universe has no obligation to make sense — but the wizard who keeps asking will corner it." (philosophy: curiosity)

Q10: "Final question. Are you ready?"
- A) Yes → "That was it. Anticlimactic? Life often is."
- B) No → "No one is! You passed anyway."
- C) Trick question? → "EVERYTHING is! Most important lesson!"
- D) Always ready! → "Gross. ...You passed. Never failed anyone. Don't tell the headmaster."

After exam: "half-blood" whisper, walks into pillar.

## DYNAMIC HALL DIALOGUES (getHallDlg function)
Each proctor's dialogue depends on how many non-Mind halls Kote has visited:
- 1st non-Mind: "Not possible. You already have an affinity."
- 2nd: "Two affinities. Rare, once a generation."
- 3rd: "Three. Hasn't happened in centuries. What are you?"
- 4th: "Four. The fae used to..." (trails off)
- 5th: "Five. All five." + fear/silence
- Graven (Earth) always: "There will be no foolish wand waving, or silly incantations in this classroom."
- Graven at 5th: "...adequate." (highest compliment he gives)
- Mind hall is always just a welcome (already known affinity)

## HALLWAY STUDENT DIALOGUES (per element)
Mind: "Shh. Meditating... napping. Don't tell Venn." / "I forgot my name for a week. Worth it." / "I can tell what you're thinking. No I can't."
Air: "WHOOSH! You're new! I talk fast!" / "I turn pages with a breeze. Cool? YES." / "Sylva says calm my energy. The energy IS me."
Fire: "My fireball is BIGGER. We'll measure AFTER class." / "Singed again. Builds character. I say it builds scars." / "Fire magic: leading cause of property damage. We're proud."
Water: "Let me heal that — oh, you're not hurt?" / "Tidewell made us watch a drop for a class. I cried. He said that was also water magic." / "Fire students kept burning my homework."
Earth: "..." / "Graven made us hold a boulder 3 hours. Four dropped out. He smiled." / "Standing here twenty minutes. It's training."

## COURTYARD DIALOGUE
Proctor reacts to Aldric's staff. Marcus challenges Kote.
Choice: Duel (fight Marcus, 12HP student) or Peaceful (TK demonstration).
Both paths → walk east to exam hall → Wicksworth exam.

## GARGOYLE DIALOGUE
"Aldric's staff? That old fool parted with it? In three hundred years he's never..."
"Welcome to Grassgallow, boy. Try not to die in the first week."

## TREE RIDDLE (secret maze room)
"I am not alive, yet I grow.
I have no mouth, yet I speak of all who came before.
Burn me and I am lost forever.
Ignore me and you repeat what should have been learned.
What am I?"
Answer: "history" (case insensitive)
Reward: Book of Knowledge (+10% XP)

## CAVE RIDDLE (carved in stone)
"Three deeds to prove a wizard's worth,
First — strike the bloom of crimson birth.
Then call the silver from the deep,
What swims below, your hand must keep.
Last — where stone was laid by mortal hands,
Show your strength. Break what stands."
Solution: F(red flower) → E(fish) → F(brick wall) → Wizard Hat

## PENDING WORK (not yet built)
1. [x] Air projectile needs dark outline for visibility
2. [x] "!" markers above ALL interactable NPCs (some may be missing)
3. [x] Hall hub exits back to courtyard (via exam hall north door)
4. [x] Separate hallway rooms between Great Hall and Training Grounds
5. [x] Hallway student NPCs with Space-to-talk dialogue (3 per element)
6. [x] Element-themed decorations in hallways and training grounds
7. [x] Water spell channeling fix (raw key hold preserved across cast frame)
8. [x] Walkable courtyard between garden and exam (no hard scene cut)
9. [x] Exam triggered by walking into exam hall and pressing Space near Wicksworth
10. [x] Books in Kote's hut — 5 readable journals/tomes on bed/table/shelf/floor (Kote's, Mira's, Eldwin's, war history, old faith)
11. [ ] Familiar system (4 elemental familiars, Mind excluded) — shelved
12. [ ] L2 spells (unlock via Master arena difficulty) — shelved
13. [ ] 3 difficulty tiers per arena (Apprentice/Adept/Master)
14. [ ] Chapter select in pause menu (Ch.0=Farm, Ch.1=Academy with boosted stats)
15. [ ] Locked chest in forest (openable after Grassgallow)
16. [x] **HUD overlaps top of player view** — fixed by shrinking canvas to `VH = GH - HUD_H` (463px) and adding `marginTop: HUD_H` so the canvas sits below the HUD bar. Camera/render coords that used `GH` for vertical now use `VH`.
17. [x] **Old Man Waldus** NPC at the farm — wholesome Space-to-talk with 4 dialogue trees (first meeting, hat-hint after wizard hat, departure after staff, 8 rotating wisdom lines).
18. [x] **Arena polish** — wave system (Air 3 waves, Fire 2 rounds, Earth 3 rounds, Water checkpoint-based), per-element progress bar, "ARENA MASTERED" gold-flash fanfare.
19. [x] **Book 1 finale** — completing all 5 arenas → `bossPending` → hub entry triggers Wicksworth reveal → Smedryk the Pyre Marshal attacks (boss with 2 phases, ranged fire bolts, cinder spawns under 50% HP) → victory → "The Pyre Marshal Falls" end screen.

## DEV TOOLS

`window.__dbg` (gated on `import.meta.env.DEV`):
- `__dbg.state()` — area, player position/HP/mana, equipped/unlocked spells, all quest flags
- `__dbg.tp(target, x?, y?)` — teleport. Named targets: `hub`, `courtyard`, `exam_hall`, `farm`, `hut`, `forest`, `hallway_<el>`, `training_<el>`, `arena_<el>`
- `__dbg.unlockAll()` — flag all chapter1 gates, unlock all 5 spells, heal. Boss-arc flags are preserved so the Smedryk cinematic still works after this.
- `__dbg.armBoss()` — flip all `arenaWon` flags + `bossPending=true`. Walk into the hub to trigger the Wicksworth reveal cinematic.
- `__dbg.equip(slot, spellId)` — equip a spell to slot 0 or 1
- `__dbg.heal()` — full HP/mana
- `__dbg.help()` — list commands

## HALL CHAIN ARCHITECTURE (current)
Each element has a 3-room linear chain:
- **Hallway** (`hallway_<el>`, mkHallway): long corridor, 3 student NPCs at tiles [3,6]/[10,11]/[4,16] (Space to talk), elemental wall sconces. South door → hub, north door → training grounds.
- **Training Grounds** (`training_<el>`, mkTrainingGround): proctor at (9,8), prominent element decorations. First entry fires proctor dialogue + spell unlock. South door → hallway, north arch → arena.
- **Arena** (`arena_<el>`, mkArenaMap): the existing challenge room. South door → training grounds.

Hub south door (cols 5-6, bottom wall) returns to exam hall. Courtyard east door → exam hall west door. Exam hall north door → hub (requires `quests.examDone`).

## COMPLETED FEATURES
- Full Ch0: Farm, forest, cave, maze, garden, gargoyle
- All 5 L1 spells defined with mechanics
- Spell slot system (2 slots, E/Q, swap via inventory)
- Melee with light/heavy weapons, dodge roll
- Wicksworth exam (all 10 questions coded)
- Duel vs Peaceful branching choice
- Dynamic hall dialogues (order-independent)
- Audio system (4 tracks, 8 SFX, separate Music/SFX sliders)
- Death screen, pause menu, inventory (Items + Spells tabs)
- Fog radiating from treant, fairy compass in maze
- Book of Knowledge (+10% XP) with HUD indicator and character visual
- Solid HUD bar with camera Y offset
- Tooltip flicker fix (absolute positioning + pointerEvents:none)
