import { useState, useEffect, useRef, useCallback } from "react";
import * as Tone from "tone";

// Bump on each tagged release. Shown in the title-screen corner so any screenshot / save / bug
// report can be tied back to a specific build. SemVer: bump PATCH for fixes, MINOR for features,
// MAJOR when 1.0 ships (currently in alpha — 0.9.x is "feature-complete, pre-public-release").
const GAME_VERSION="v0.9.0";

// === AUDIO ===
let audioReady=false,currentTrack=null;
// Volume settings — persisted to localStorage so they survive page reloads. We load on module init
// (try/catch so a bad payload can't crash the bundle) and write back on every change via setMusicVol/etc.
const VOL_KEY="grassgallow_vol_v1";
const vol=(()=>{const d={master:0.4,music:0.5,sfx:0.7,muted:false};
  try{const raw=localStorage.getItem(VOL_KEY);if(raw){const p=JSON.parse(raw);return{...d,...p};}}catch(e){}
  return d;})();
function persistVol(){try{localStorage.setItem(VOL_KEY,JSON.stringify(vol));}catch(e){}}
let masterGain=null,musicGain=null,sfxGain=null,melodySynth=null,bassSynth=null,padSynth=null,sfxSynth=null,rewardSynth=null;
let seqM=null,seqB=null,seqP=null;
const TRACKS={
  peaceful:{bpm:72,mel:["C4","E4","G4","A4","G4","E4","C4","D4","E4","G4","A4","C5","A4","G4","E4","D4"],
    bass:["C2",null,"G2",null,"A2",null,"E2",null,"F2",null,"G2",null,"C2",null,"G2",null],
    pad:["C3","C3","F3","F3","G3","G3","C3","C3"],mv:-18,bv:-22,pv:-28},
  adventure:{bpm:96,mel:["D4","F4","A4","D5","C5","A4","F4","G4","A4","C5","D5","F5","D5","C5","A4","G4"],
    bass:["D2",null,"A2",null,"F2",null,"C3",null,"G2",null,"D2",null,"A2",null,"F2",null],
    pad:["D3","D3","F3","F3","A3","A3","G3","G3"],mv:-16,bv:-20,pv:-26},
  mysterious:{bpm:56,mel:["E4",null,"B3",null,"C4",null,null,"D#4",null,"A3",null,null,"E4",null,"F4",null],
    bass:["E2",null,null,null,"A1",null,null,null,"B1",null,null,null,"E2",null,null,null],
    pad:["E3","E3","A2","A2","B2","B2","E3","E3"],mv:-20,bv:-24,pv:-22},
  // Academy — eerie/ethereal, Hedwig-coded. A natural minor with F# accents (Dorian color),
  // wide rests for breathing space, sparse low bass, long held pad chords for that "floating
  // through stone corridors at dusk" feel.
  academy:{bpm:64,mel:["E5",null,"A5","C6","B5",null,"A5",null,"G5",null,"F#5","E5","D5",null,"B4",null],
    bass:["A2",null,null,null,"E2",null,null,null,"F2",null,null,null,"G2",null,null,null],
    pad:["A3","A3","E3","E3","F3","F3","C4","C4"],mv:-19,bv:-23,pv:-24},
  // Boss — intense, driving, D minor at 132 BPM. Constant pulsing bass + chromatic dissonant
  // melody (Bb against A, C# leading tone) for that "this fight is bad and you might lose" energy.
  boss:{bpm:132,mel:["D5","F5","A5","F5","C#6","A5","F5","D5","Bb5","G5","E5","C#5","D5","F5","A5","D6"],
    bass:["D2","D2","D2","A2","Bb2","Bb2","Bb2","F2","G2","G2","G2","D3","A2","A2","A2","D2"],
    pad:["D3","D3","Bb2","Bb2","G2","G2","A2","A2"],mv:-14,bv:-17,pv:-23},
};
async function initAudio(){if(audioReady)return;
  // Tone.start() resumes the suspended AudioContext. MUST be called inside a user gesture, which the
  // BEGIN/CONTINUE/Pause-menu click handlers satisfy. If the context is later auto-suspended (e.g. tab
  // backgrounded for a long time), the resumeAudio() helper below brings it back.
  await Tone.start();
  // Respect persisted mute state on init — if the user reloaded while muted, stay muted.
  masterGain=new Tone.Gain(vol.muted?0:vol.master).toDestination();
  musicGain=new Tone.Gain(vol.music).connect(masterGain);
  sfxGain=new Tone.Gain(vol.sfx).connect(masterGain);
  melodySynth=new Tone.PolySynth(Tone.Synth,{oscillator:{type:"triangle"},envelope:{attack:0.1,decay:0.3,sustain:0.2,release:0.8},volume:-18}).connect(musicGain);
  bassSynth=new Tone.Synth({oscillator:{type:"sine"},envelope:{attack:0.05,decay:0.4,sustain:0.3,release:1},volume:-22}).connect(musicGain);
  padSynth=new Tone.PolySynth(Tone.Synth,{oscillator:{type:"sine"},envelope:{attack:0.5,decay:0.5,sustain:0.6,release:2},volume:-28}).connect(musicGain);
  sfxSynth=new Tone.Synth({oscillator:{type:"square"},envelope:{attack:0.01,decay:0.1,sustain:0,release:0.1},volume:-12}).connect(sfxGain);
  rewardSynth=new Tone.PolySynth(Tone.Synth,{oscillator:{type:"triangle"},envelope:{attack:0.02,decay:0.2,sustain:0.1,release:0.6},volume:-10}).connect(sfxGain);
  audioReady=true;}
// Resume helper — browsers can auto-suspend an AudioContext if the tab is hidden too long or
// if no user gesture has occurred recently. Call from key handlers so any input "wakes" audio.
function resumeAudio(){
  if(!audioReady)return;
  try{const ctx=Tone.getContext().rawContext;if(ctx&&ctx.state==="suspended")ctx.resume();}catch(e){}
}
function switchTrack(name){
  if(!audioReady||currentTrack===name)return;
  try{
    currentTrack=name;
    if(seqM){seqM.stop();seqM.dispose();seqM=null;}if(seqB){seqB.stop();seqB.dispose();seqB=null;}if(seqP){seqP.stop();seqP.dispose();seqP=null;}
    if(!name||!TRACKS[name]){Tone.getTransport().stop();return;}
    const t=TRACKS[name];
    // Just update BPM in place; don't stop/restart the transport. Stopping it between tracks was
    // causing SFX and subsequent track switches to break silently (the transport got stuck in a bad
    // state). Sequences loop independently of transport position, so a clean BPM change is enough.
    Tone.getTransport().bpm.value=t.bpm;
    melodySynth.volume.value=vol.muted?-Infinity:t.mv;bassSynth.volume.value=vol.muted?-Infinity:t.bv;padSynth.volume.value=vol.muted?-Infinity:t.pv;
    seqM=new Tone.Sequence((time,n)=>{if(n&&!vol.muted)melodySynth.triggerAttackRelease(n,"8n",time);},t.mel,"4n").start(0);
    seqB=new Tone.Sequence((time,n)=>{if(n&&!vol.muted)bassSynth.triggerAttackRelease(n,"4n",time);},t.bass,"4n").start(0);
    seqP=new Tone.Sequence((time,n)=>{if(n&&!vol.muted)padSynth.triggerAttackRelease(n,"1n",time);},t.pad,"2n").start(0);
    seqM.loop=true;seqB.loop=true;seqP.loop=true;
    if(Tone.getTransport().state!=="started")Tone.getTransport().start();
  }catch(err){console.warn("[grassgallow] switchTrack error",err);}
}
function playSFX(type){if(!audioReady||vol.muted)return;const now=Tone.now();try{
  if(type==="pickup"){sfxSynth.triggerAttackRelease("C5",0.06,now);sfxSynth.triggerAttackRelease("E5",0.06,now+0.07);}
  else if(type==="reward"){rewardSynth.triggerAttackRelease("C5",0.15,now);rewardSynth.triggerAttackRelease("E5",0.15,now+0.1);rewardSynth.triggerAttackRelease("G5",0.15,now+0.2);rewardSynth.triggerAttackRelease("C6",0.2,now+0.3);}
  else if(type==="hit"){sfxSynth.triggerAttackRelease("A2",0.08,now);}
  else if(type==="miss"){sfxSynth.triggerAttackRelease("D3",0.12,now);}
  else if(type==="spell"){sfxSynth.triggerAttackRelease("E5",0.05,now);sfxSynth.triggerAttackRelease("G5",0.05,now+0.05);}
  // Mind spell — ascending ethereal arpeggio that resolves on a high octave. Feels like a tug of thought.
  else if(type==="mind"){sfxSynth.triggerAttackRelease("B4",0.08,now);sfxSynth.triggerAttackRelease("D5",0.08,now+0.06);sfxSynth.triggerAttackRelease("F#5",0.08,now+0.12);sfxSynth.triggerAttackRelease("B5",0.14,now+0.2);}
  else if(type==="death"){sfxSynth.triggerAttackRelease("E3",0.2,now);sfxSynth.triggerAttackRelease("C3",0.2,now+0.15);}
  else if(type==="levelup"){rewardSynth.triggerAttackRelease("G4",0.1,now);rewardSynth.triggerAttackRelease("C5",0.1,now+0.1);rewardSynth.triggerAttackRelease("E5",0.1,now+0.2);rewardSynth.triggerAttackRelease("G5",0.15,now+0.3);}
  else if(type==="damage"){sfxSynth.triggerAttackRelease("C3",0.1,now);}
  else if(type==="wrongpath"){sfxSynth.triggerAttackRelease("D2",0.3,now);}
  else if(type==="wind"){
    // Low whoosh — descending sweep from F3 → D3 → A2 → F2 over ~0.6s. Used for the intro staff-fly beat.
    sfxSynth.triggerAttackRelease("F3",0.25,now);
    sfxSynth.triggerAttackRelease("D3",0.25,now+0.12);
    sfxSynth.triggerAttackRelease("A2",0.3,now+0.25);
    sfxSynth.triggerAttackRelease("F2",0.35,now+0.4);
  }
  // === Ambient SFX — fired periodically from the game loop based on area. Low-volume, atmospheric.
  else if(type==="ambient_bird"){
    // Two quick high chirps — birdsong texture for farm/forest/garden
    sfxSynth.triggerAttackRelease("E6",0.04,now);
    sfxSynth.triggerAttackRelease("G6",0.04,now+0.06);
    sfxSynth.triggerAttackRelease("E6",0.04,now+0.14);
  }
  else if(type==="ambient_drip"){
    // Single low water drop — cave texture
    sfxSynth.triggerAttackRelease("D4",0.06,now);
    sfxSynth.triggerAttackRelease("A3",0.12,now+0.08);
  }
  else if(type==="ambient_chant"){
    // Low sustained chord — distant choral/magical hum for academy/hub
    rewardSynth.triggerAttackRelease("C3",0.8,now,0.15);
    rewardSynth.triggerAttackRelease("G3",0.8,now,0.12);
    rewardSynth.triggerAttackRelease("E3",1.0,now+0.1,0.1);
  }
  else if(type==="ambient_rustle"){
    // Brief whisper of leaves — maze/forest texture
    sfxSynth.triggerAttackRelease("B5",0.05,now);
    sfxSynth.triggerAttackRelease("D6",0.04,now+0.08);
  }
  else if(type==="ambient_candle"){
    // Soft candle flicker pop — exam hall, library areas
    sfxSynth.triggerAttackRelease("F#5",0.04,now,0.5);
  }
}catch(e){}}
function setMusicVol(v){vol.music=v;if(musicGain)musicGain.gain.value=v;persistVol();}
function setSfxVol(v){vol.sfx=v;if(sfxGain)sfxGain.gain.value=v;persistVol();}
function toggleMute(){
  vol.muted=!vol.muted;
  if(masterGain)masterGain.gain.value=vol.muted?0:vol.master;
  // Critical: when UN-muting, also kick the AudioContext in case it auto-suspended. Without this,
  // pressing M to unmute leaves the gain at the right value but the underlying context is paused.
  if(!vol.muted&&audioReady){try{const ctx=Tone.getContext().rawContext;if(ctx&&ctx.state==="suspended")ctx.resume();}catch(e){}}
  persistVol();
  return vol.muted;
}

// === CONSTANTS ===
const GW=800,GH=500,TILE=32,PSpeed=2.4,SP=28,MR=44,MCD=22;
const HUD_H=37,VH=GH-HUD_H; // viewport height (canvas area below the HUD bar)
const C={g1:"#2d5a1e",g2:"#336b24",g3:"#3a7a2a",path:"#8b7355",pE:"#7a6348",water:"#2a5a8a",wL:"#3a7aaa",
  tree:"#1a4a12",trunk:"#5a3a20",tL:"#3a8a2a",wall:"#6a5a4a",wD:"#4a3a2a",roof:"#8b4513",dirt:"#7a6a4a",
  pSkin:"#d4b896",pRobe:"#4a6fa5",pHair:"#5a3a1a",wRobe:"#483d8b",wSkin:"#c4a882",
  gold:"#ffd700",mana:"#4a90d9",hp:"#c0392b",xp:"#f1c40f",
  uiBg:"rgba(8,8,18,0.92)",uiB:"rgba(255,215,0,0.3)",
  eRat:"#4a3a4a",eImp:"#5a3a2a",eThorn:"#2a5a2a",eEye:"#ff4444",eArcher:"#5a4a3a",eBandit:"#6a3a2a",eTreant:"#3a4a2a",eSpider:"#3a2a3a",eStudent:"#4a5a8a",
  spell:"#88ccff",fae:"#aaffcc",stone:"#ffd700",sGlow:"rgba(255,215,0,0.25)",carrot:"#e87830",cGreen:"#3a8a2a",miss:"#ff6666",
  cvBg:"#1a1a1a",cvF:"#3a3a3a",cvW:"#2a2a2a",cvS:"#2a4a7a",brick:"#8a5a3a",rFlower:"#cc2222",
  fish:"#88aacc",hat:"#5533aa",hGlow:"rgba(85,51,170,0.3)",tab:"#aaa",
  hFloor:"#6a5a42",hWall:"#5a4a38",bed:"#8b6a4a",sheet:"#aabbcc",shelf:"#7a6a50",
  mush:"#ddcc88",mCap:"#cc8844",arrow:"#8b7355",npcSkin:"#c4a882",npcCloak:"#6a4a3a",ravenBlk:"#222233",
  firefly:"#ccff88",fog:"rgba(8,8,18,0.92)",chest:"#8b6914",chestLock:"#aaa",
  hedge:"#1a5a1a",hedgeLight:"#2a7a2a",gargoyle:"#6a6a6a",garden:"#2a6a1a",gardenFlower:"#cc66aa",gardenPath:"#c4b090",
  book:"#5a3a8a",bookGlow:"rgba(90,58,138,0.3)",
  // Hall colors
  mindPurple:"#6a4aaa",mindLight:"#8a6acc",airWhite:"#ccdde8",airLight:"#e0eef8",
  fireRed:"#aa3a1a",fireLight:"#dd6644",waterBlue:"#2a6a9a",waterLight:"#4a9acc",
  earthBrown:"#6a5a2a",earthLight:"#8a7a4a",
  courtyard:"#8a8a7a",courtyardPath:"#c4b898",
};

// Items, weapons, enemies (same as before, condensed)
const ITEMS={carrot:{name:"Carrot",type:"consumable",desc:"Restores 3 HP.",icon:"🥕",effect:p=>{p.hp=Math.min(p.maxHp,p.hp+3);return"+3 HP";}},
  health_herb:{name:"Health Herb",type:"consumable",desc:"Restores 5 HP.",icon:"🌿",effect:p=>{p.hp=Math.min(p.maxHp,p.hp+5);return"+5 HP";}},
  mana_berry:{name:"Mana Berry",type:"consumable",desc:"Restores 5 Mana.",icon:"🫐",effect:p=>{p.mana=Math.min(p.maxMana,p.mana+5);return"+5 Mana";}},
  staff_ticket:{name:"Aldric's Staff",type:"quest",desc:"Entrance ticket to Grassgallow.",icon:"🪄"},
  wizard_hat:{name:"Wizard's Hat",type:"quest",desc:"+5 max Mana, +3 max HP.",icon:"🎩",onPickup:p=>{p.maxMana+=5;p.mana+=5;p.maxHp+=3;p.hp+=3;p.hasWizardHat=true;if(p.equipment)p.equipment.hat="wizard_hat";}},
  treant_heart:{name:"Treant Heart",type:"quest",desc:"A pulsing green core from the corrupted treant.",icon:"💚"},
  book_of_knowledge:{name:"Book of Knowledge",type:"quest",desc:"+10% bonus EXP.",icon:"📖",onPickup:p=>{p.hasBook=true;}},
};
const WEAPONS={staff:{name:"Aldric's Staff",type:"light",damage:3,missChance:0.10,cooldown:MCD},iron_club:{name:"Iron Club",type:"heavy",damage:6,missChance:0.20,cooldown:32}};

// === EQUIPMENT ===
// Slot-based gear. Player has 10 slots (hat/robeTop/robeLegs/boots/ring/amulet/offHand/mainHand/cloak/gloves).
// Robe top/legs/boots default to "farmer's clothes" — the only gear Kote owns at game start. Other
// slots fill as he acquires loot. Each equipment item declares its target slot and a passive effect
// keyword the spell-cost / stat logic reads at runtime.
const EQUIPMENT={
  farmers_top:{name:"Farmer's Tunic",slot:"robeTop",icon:"👕",desc:"Worn cloth. Your everyday tunic."},
  farmers_legs:{name:"Farmer's Trousers",slot:"robeLegs",icon:"👖",desc:"Patched, faded — they've seen seasons."},
  farmers_boots:{name:"Farmer's Boots",slot:"boots",icon:"🥾",desc:"Sturdy enough for the fields."},
  wizard_hat:{name:"Wizard's Hat",slot:"hat",icon:"🎩",desc:"+5 max Mana, +3 max HP."},
  amulet_firestone:{name:"Amulet of Cinders",slot:"amulet",icon:"🔥",desc:"Fire spells cost 20% less mana. Taken from Smedryk the Pyre Marshal."},
  // Weapons live in mainHand. The combat code still reads p.weapon (WEAPONS object reference) for
  // damage / miss / cooldown, but the equipment slot mirrors the key so the Equipment tab can render it.
  staff:{name:"Aldric's Staff",slot:"mainHand",icon:"🪄",desc:"3 DMG · 10% miss · Light. Aldric's parting gift — your way through the academy gates."},
  iron_club:{name:"Iron Club",slot:"mainHand",icon:"🏏",desc:"6 DMG · 20% miss · Heavy. A solid bludgeon — slower but it lands harder."},
};
const EQUIP_SLOTS=["hat","robeTop","robeLegs","boots","mainHand","offHand","gloves","cloak","ring","amulet"];
const EQUIP_SLOT_LABELS={hat:"Hat",robeTop:"Robe Top",robeLegs:"Robe Legs",boots:"Boots",mainHand:"Main Hand",offHand:"Off Hand",gloves:"Gloves",cloak:"Cloak",ring:"Ring",amulet:"Amulet"};
// Default equipment for a new game — farmer's clothes only.
const DEFAULT_EQUIPMENT={hat:null,robeTop:"farmers_top",robeLegs:"farmers_legs",boots:"farmers_boots",mainHand:"staff",offHand:null,gloves:null,cloak:null,ring:null,amulet:null};

// === SAVE / LOAD ===
// localStorage-backed single-slot save. Versioned so future schema changes don't crash loads.
// We snapshot only the persistent state (player, area context, quests). Everything transient
// (enemies, projectiles, particles, map data, arena run state, cinematic stage) is recomputed
// on load from the saved `area`. Loading during the boss fight isn't supported — we save BEFORE
// the cinematic fires and AFTER it resolves.
const SAVE_KEY="grassgallow_save_v1";
function hasSave(){try{return!!localStorage.getItem(SAVE_KEY);}catch(e){return false;}}
// Separate flag from the save itself — true once the player has watched the full intro at least once.
// Set when the intro completes naturally; NOT cleared by clearSave (clearing only removes save data,
// not "have I seen the cinematic"). Survives across NEW GAME so replayers don't sit through the same
// 14-line scene every time. Replayed via title → "Replay Intro" only if we add such a button later.
const INTRO_SEEN_KEY="grassgallow_intro_seen";
function hasSeenIntro(){try{return localStorage.getItem(INTRO_SEEN_KEY)==="1";}catch(e){return false;}}
function markIntroSeen(){try{localStorage.setItem(INTRO_SEEN_KEY,"1");}catch(e){}}
// Speedrun-friendly run timer + Options.
const SHOW_TIMER_KEY="grassgallow_show_timer_v1";
function getShowTimer(){try{return localStorage.getItem(SHOW_TIMER_KEY)==="1";}catch(e){return false;}}
function setShowTimerStored(on){try{localStorage.setItem(SHOW_TIMER_KEY,on?"1":"0");}catch(e){}}
// Module-level cache to avoid hitting localStorage every render frame.
let showTimerCached=getShowTimer();
function toggleShowTimer(){showTimerCached=!showTimerCached;setShowTimerStored(showTimerCached);return showTimerCached;}
function formatRunTime(ms){
  const s=Math.max(0,Math.floor(ms/1000));
  const h=Math.floor(s/3600),m=Math.floor((s%3600)/60),sec=s%60;
  return `${String(h).padStart(2,"0")}:${String(m).padStart(2,"0")}:${String(sec).padStart(2,"0")}`;
}
function readSave(){try{const raw=localStorage.getItem(SAVE_KEY);return raw?JSON.parse(raw):null;}catch(e){return null;}}
function clearSave(){try{localStorage.removeItem(SAVE_KEY);}catch(e){}}
function saveGame(g){
  if(!g||!g.player)return false;
  const p=g.player;
  // Find the WEAPONS key for the equipped weapon (so we can re-resolve on load even if WEAPONS object changes shape).
  const weaponKey=Object.entries(WEAPONS).find(([k,v])=>v===p.weapon)?.[0]||"staff";
  const data={
    version:1,savedAt:Date.now(),
    area:g.area,inHall:g.inHall,inCave:!!g.inCave,inHut:!!g.inHut,
    inMaze:!!g.inMaze,inRiddleRoom:!!g.inRiddleRoom,inGarden:!!g.inGarden,
    mazeRoom:g.mazeRoom||0,mazeSecret:g.mazeSecret||0,
    caveBoulderOpen:!!g.caveBoulderOpen,caveState:g.caveState||{step:0,complete:false,hatTaken:false},
    fairyRingTriggered:!!g.fairyRingTriggered,
    cinematicStage:null,bossBarrier:false, // never save mid-cinematic — always load clean
    runActiveMs:g.runActiveMs||0, // speedrun timer — preserve across save/load
    player:{
      x:p.x,y:p.y,facing:p.facing,
      hp:p.hp,maxHp:p.maxHp,mana:p.mana,maxMana:p.maxMana,
      xp:p.xp,xpToNext:p.xpToNext,level:p.level,
      weaponKey,consumables:p.consumables||[],questItems:p.questItems||[],
      hasWizardHat:!!p.hasWizardHat,hasBook:!!p.hasBook,
      canDodge:!!p.canDodge,
      unlockedSpells:p.unlockedSpells||["mind_l1"],equippedSpells:p.equippedSpells||["mind_l1",null],
      equipment:p.equipment?{...p.equipment}:{...DEFAULT_EQUIPMENT},
    },
    quests:g.quests||{},
  };
  try{localStorage.setItem(SAVE_KEY,JSON.stringify(data));return true;}catch(e){return false;}
}
// Format a save timestamp for the UI (e.g. "2 minutes ago", "Yesterday 4:32 PM")
function formatSaveTime(ts){
  if(!ts)return"";
  const ago=Date.now()-ts;
  if(ago<60_000)return"just now";
  if(ago<3_600_000)return`${Math.floor(ago/60_000)} min ago`;
  if(ago<86_400_000)return`${Math.floor(ago/3_600_000)} hr ago`;
  return new Date(ts).toLocaleDateString();
}
const EDEFS={shadow_rat:{w:24,h:20,hp:3,speed:1.1,damage:1,xp:12,color:C.eRat,weight:"light"},
  forest_imp:{w:26,h:28,hp:4,speed:0.75,damage:2,xp:18,color:C.eImp,weight:"heavy"},
  thorn_sprite:{w:22,h:30,hp:5,speed:0.5,damage:2,xp:25,color:C.eThorn,weight:"heavy"},
  archer:{w:24,h:28,hp:4,speed:0.6,damage:1,xp:20,color:C.eArcher,weight:"heavy",ranged:true,shootCD:80},
  bandit:{w:26,h:28,hp:5,speed:0.8,damage:2,xp:20,color:C.eBandit,weight:"heavy"},
  treant:{w:40,h:44,hp:25,speed:0.3,damage:4,xp:80,color:C.eTreant,weight:"heavy",boss:true,slamCD:120,slamR:80},
  spider:{w:24,h:22,hp:3,speed:1.4,damage:1,xp:14,color:C.eSpider,weight:"light"},
  student_duelist:{w:26,h:30,hp:24,speed:0.9,damage:2,xp:40,color:C.eStudent,weight:"heavy"},
  // Smedryk the Pyre Marshal — first of the Five Heads. High HP, two phases (fire bolts → charge + summons), damages on contact.
  smedryk:{w:38,h:46,hp:150,speed:0.45,damage:4,xp:300,color:"#6a1a0a",weight:"heavy",boss:true,slamCD:90,slamR:60,shootCD:75,ranged:true},
  cinder_spawn:{w:18,h:18,hp:2,speed:1.3,damage:2,xp:0,color:"#cc3a0a",weight:"light"},
};

// === SPELL SYSTEM ===
const SPELLS={
  mind_l1:{name:"Mind Pull",branch:"mind",level:1,desc:"Pull light items toward you. Push light enemies back. Heavy targets resist.",manaCost:3,icon:"🧠"},
  air_l1:{name:"Wind Bolt",branch:"air",level:1,desc:"Long-range projectile. 1 damage, staggers enemies.",manaCost:4,icon:"💨"},
  fire_l1:{name:"Fireball",branch:"fire",level:1,desc:"Short-range fan of 3 bolts. 3 damage each, 30% chance to burn.",manaCost:5,icon:"🔥"},
  water_l1:{name:"Healing Stream",branch:"water",level:1,desc:"Hold to channel. +1 HP per ~2s. Can't move while channeling.",manaCost:1,icon:"💧"},
  earth_l1:{name:"Stone Skin",branch:"earth",level:1,desc:"Summon a stone shield in front of you. Blocks projectiles for 4 seconds.",manaCost:5,icon:"🪨"},
};

// === WICKSWORTH EXAM ===
const EXAM_QS=[
  {q:"First things first. What is magic?",opts:["A gift from the old gods","Energy that flows through all living things","I honestly have no idea","A silly illusion to trick the immaterialist plebeians"],
    resp:["The old gods! Haven't heard from them in ages. Bit rude, honestly. They never write.",
      "Textbook answer. Technically correct. The worst kind of correct.",
      "HONESTY! In a wizard school! You'll go far — or be expelled immediately. Either way, memorable.",
      "HA! An illusion, he says. Tell that to the fireball. The fireball is VERY material. It has mass, velocity, and a complete disregard for your ontology. Nature doesn't care what you believe — it simply IS."]},
  {q:"A dragon blocks your path. What do you do?",opts:["Reason with it","Fight it","Offer it cheese","Walk the other way"],
    resp:["Diplomacy! Bold. Dragons are excellent debaters. They always win because, well, fire.",
      "Brave! Stupid, but brave. I'll prepare your memorial statue. What pose do you prefer?",
      "CHEESE! You'd be astonished how often that works. Gouda specifically. Never brie. They find it patronizing.",
      "Self-preservation! An underrated school of magic. I've written three papers on running away. All unpublished. I ran away from the publisher."]},
  {q:"What is the most dangerous school of magic?",opts:["Fire — it burns things","Mind — it controls people","Whatever you teach, Professor","Friendship"],
    resp:["Fire! Yes, things do tend to burn. Professor Emberly would be thrilled you said that. She's... enthusiastic.",
      "Mind magic. Interesting choice from someone who HAS Mind magic. Noted. I'm watching you now.",
      "Flattery! Ineffective on me. I am immune to compliments. ...say it again though.",
      "Correct! Friendship has toppled more empires than any fireball. Also it's emotionally exhausting. Next question."]},
  {q:"You find an ancient spellbook in the library. It's glowing and whispering your name. You...",opts:["Open it carefully","Report it to a professor","Whisper back","Pretend you didn't see it"],
    resp:["Carefully! Key word. Last student who opened one carelessly turned into a newt. He got better. Mostly.",
      "Responsible! Boring, but responsible. Ten points to your future house. I haven't assigned houses yet. Ignore that.",
      "You'd WHISPER BACK? I like you. That's either brilliant intuition or spectacular foolishness. I genuinely cannot tell.",
      "Denial! A powerful magical technique. The book will remember this, though. They always do."]},
  {q:"How many elements of magic exist?",opts:["Four — fire, water, air, earth","Five — don't forget mind","As many as we can observe and test","Seven, but two are illegal"],
    resp:["Four! Classic answer. Missing one though. *taps forehead* The best one, in my humble and correct opinion.",
      "Five! Someone's been paying attention. Or you read the brochure. Did we make brochures?",
      "Observe and TEST! A natural philosopher! I once proposed rigorous repeatability trials. The Arcane Council laughed. Then my hypothesis set their curtains on fire. Repeatable, I might add.",
      "SEVEN? Two ILLEGAL? ...where did you hear that? I need to speak with you after class. No, forget I said anything. NEXT QUESTION."]},
  {q:"A fellow student collapses during practice. You...",opts:["Help them immediately","Analyze what spell went wrong","Steal their magical items","Take notes"],
    resp:["Compassion! Wonderful. The healers' wing is on the third floor. Injuries love stairs apparently.",
      "Analytical! Cold but practical. You'd make an excellent researcher. Or villain. Fine line really.",
      "Ha! Opportunistic! That's how I got these boots! ...I mean — that's WRONG. Terribly wrong. Don't do that. *glances down at boots* ...gorgeous though, aren't they?",
      "NOTES! Ruthless academic efficiency. I once took notes while my own hat was on fire. Got published. Hat didn't make it."]},
  {q:"This is question seven. My personal favorite. I wrote it in the bath. Why do you want to study magic?",opts:["To protect people","To understand the world","It beats farming","I didn't choose it — it chose me"],
    resp:["Noble! Protectors are essential. Also frequently injured. See previous question about the healers' wing.",
      "A scholar's answer. The world is deeply confusing. Magic makes it MORE confusing, but in a fun way.",
      "HA! Farming. I tried farming once. The crops didn't survive. Unrelated to the lightning. Mostly unrelated.",
      "Ooh. That one gave me chills. Actual chills. — no wait, that's a draft. WHO LEFT THE WINDOW OPEN?"]},
  {q:"You're offered great power, but at a terrible cost. You...",opts:["Refuse — power isn't worth it","Accept — the cost is part of the journey","Negotiate a better deal","Design an experiment to determine if the power is real first"],
    resp:["Principled! Admirable. Boring at parties, but admirable.",
      "A realist! Every spell has a cost. Usually mana. Sometimes dignity. Occasionally pants.",
      "A NEGOTIATOR! You'd do well with the fae. They love a good contract. Read the fine print. Always.",
      "An EXPERIMENT! Verify before committing! You magnificent skeptic. The empirical mind survives. Write that down."]},
  {q:"What makes a great wizard?",opts:["Raw power","Wisdom and restraint","A good hat","Curiosity — always asking why"],
    resp:["Power! Direct. Terrifying. Effective. Also how buildings catch fire but we don't talk about that.",
      "Wisdom and restraint! The answer Professor Galden would give. She's wise. Restrained. Utterly joyless. Don't tell her I said that.",
      "A GOOD HAT! Finally someone understands. I've been saying this for DECADES. The hat makes the wizard. Look at mine. Magnificent.",
      "Curiosity! YES. The universe is under no obligation to make sense — but the wizard who keeps ASKING will eventually corner it into an answer."]},
  {q:"Final question. This one actually matters. Are you ready?",opts:["Yes","No","...is this a trick question?","Always ready!"],
    resp:["Good. The question was whether you were ready. You passed. That was it. Anticlimactic? Yes. Life often is.",
      "No one is! Excellent awareness. You passed anyway. Surprise! The exam was about temperament, not answers.",
      "EVERYTHING is a trick question! You've learned the most important lesson at Grassgallow already. Class dismissed!",
      "Gross. ...You passed. I've never failed anyone. Don't tell the headmaster."]},
];

// === DIALOGUES ===
// Intro dialogue. Each line index drives a specific scene beat in the Intro component (sprite pose,
// staff position, audio cue). KEEP THE ORDER STABLE — Intro's stage logic switches on idx.
//
// Lore: Aldric does NOT know who Kote is. He was drawn here by a rising magical current in the
// region — followed it like a compass needle, no idea what he'd find. He, like Wicksworth, assumed
// Mira and Eldwin's child died with them fifteen years ago. The recognition is slow — first the
// eyes catch him, then he interrogates Kote piece by piece (parents, age) until he can no longer
// deny it. The staff stays frozen mid-air through the whole reveal.
//
//   0-1  : establishing — narrator sets scene, Aldric arrives at the gate
//   2-3  : Aldric explains he was following a "building pressure" — no agenda, just curiosity
//   4    : Kote answers, harmlessly
//   5    : gust of wind — staff is torn from Aldric's hand and FALLS to the ground
//   6    : Kote crouches to help (kind reflex — not a magical reach)
//   7    : ✦ staff RISES off the ground in response (mind SFX + purple glow)
//   8    : ✦ MIND L1 unlock banner (immediately on lift — magic just happened)
//   9    : Aldric notices the eyes
//   10   : Aldric: magic answers magic — your gift woke when it felt mine
//   11   : Aldric asks about parents
//   12   : Kote: orphan, never knew them (TRIMMED)
//   13   : Aldric asks Kote's age
//   14   : Kote answers
//   15   : Aldric pieces it together
//   16   : Aldric: "I assumed you died with them"
//   17-19: take the staff, cave hint, parents tease
//   20   : Aldric's farewell — can't escort Kote, has urgent business of his own (foreshadows Council news)
//   21   : controls hint
const INTRO=[
  {speaker:"narrator",text:"The sun sets over a small farm at the edge of the Western Reaches."},
  {speaker:"narrator",text:"An old man in pilgrim's robes appears at the gate, leaning on a crystal-topped staff. He has walked a very long way."},
  {speaker:"wizard",text:"Forgive an old wanderer, boy. I've been days on the road — followin' somethin' I can't quite name. A current in the air. A building pressure."},
  {speaker:"wizard",text:"It led me here. To this farm. Are you the only one who lives here?"},
  {speaker:"kote",text:"Mostly. Just me and Waldus. Why?"},
  {speaker:"narrator",text:"A sudden gust of wind. Aldric's staff is torn from his hand and clatters to the ground."},
  {speaker:"narrator",text:"Kote crouches — reaches a hand toward the fallen staff to help."},
  {speaker:"narrator",text:"✦ The staff rises ✦"},
  {speaker:"narrator",text:"✦ MIND Level 1 Unlocked ✦"},
  {speaker:"wizard",text:"...by every old god. Those eyes of yours. I've only seen that shade once before."},
  {speaker:"wizard",text:"Magic answers magic, boy. Yours felt mine, and woke within you. After all these years."},
  {speaker:"wizard",text:"Tell me — who are your parents?"},
  {speaker:"kote",text:"I... I don't know. I'm an orphan. Waldus raised me."},
  {speaker:"wizard",text:"And your age? How many winters?"},
  {speaker:"kote",text:"Fifteen, last harvest."},
  {speaker:"wizard",text:"...fifteen. ...by all the old gods. Mira. Eldwin. It's you."},
  {speaker:"wizard",text:"I knew your parents, boy. I went to their burial. I have spent fifteen years certain you died with them. You weren't supposed to exist."},
  {speaker:"wizard",text:"Take the staff. It's your way through the gates of Grassgallow Academy — east, beyond the Entana Forest."},
  {speaker:"wizard",text:"In the forest, off the main trail, there's a cave. Something inside was your father's. He'd want you to have it."},
  {speaker:"wizard",text:"There are things about your parents you should have been told. They will tell you there."},
  {speaker:"wizard",text:"I would walk you there myself, boy. But there is much I must now do — and quickly. Word of you must reach the right ears before the wrong ones catch the scent."},
  {speaker:"narrator",text:"[E] Mind · [F] Melee · [I] Inventory · [SHIFT] Dodge · [P] Pause"},
];
const PROCTOR_GREET=[
  {speaker:"narrator",text:"Beyond the gargoyle's arch, a sunlit courtyard opens. Students in colored robes mill about. A tall proctor turns sharply."},
  {speaker:"proctor",text:"Stop right there. How did you enter through the gardens? Those gates haven't opened in years."},
  {speaker:"kote",text:"A wizard named Aldric sent me. He gave me this staff as an entrance ticket."},
  {speaker:"proctor",text:"Aldric? Aldric of the Western Reaches? ...if Aldric sent you, there must be reason. He doesn't make idle gestures."},
];
const MARCUS_CONFRONT=[
  {speaker:"narrator",text:"A student pushes forward from the crowd — arms crossed, smirking."},
  {speaker:"student",text:"Oh please. Some farmboy wanders in with a stick and we're supposed to be impressed? How do we even know he has magic?"},
  {speaker:"proctor",text:"Marcus. Stand down."},
  {speaker:"student",text:"I'm just saying — if he's really a wizard, prove it. A friendly duel. Unless he's afraid?"},
];
const DUEL_INTRO=[{speaker:"narrator",text:"The crowd forms a circle. Marcus cracks his knuckles, fire flickering at his fingertips."},
  {speaker:"student",text:"Don't worry, farmboy. I'll go easy on you."},{speaker:"narrator",text:"Defeat Marcus! He'll surrender when weakened."}];
const DUEL_WIN=[{speaker:"narrator",text:"Marcus staggers back, clutching his side. The fire in his hands gutters out."},
  {speaker:"student",text:"Fine. FINE. You can fight. Doesn't mean you belong here."},{speaker:"proctor",text:"That's enough, Marcus. ...impressive work. Come — the exam hall awaits."}];
const PEACEFUL_DLG=[{speaker:"narrator",text:"Kote raises his hand. Around the courtyard, objects begin to move — stones lift, leaves spiral, a bench rises a foot off the ground."},
  {speaker:"narrator",text:"The students watch in silence. Even Marcus looks unsettled."},
  {speaker:"student",text:"...parlor tricks."},{speaker:"proctor",text:"That was no trick, Marcus. Come — the exam hall awaits."}];
// In-game greeting that fires when Kote walks near Wicksworth in the exam hall. The intro stays in the
// gameplay overlay (no cut-away) so the player keeps the world in view; only the actual exam questions
// take over the screen.
const WICKSWORTH_APPROACH=[{speaker:"wicksworth",text:"AH! New student! Welcome, welcome! I am Professor Wicksworth — Chair of Theoretical Nonsense, Dean of Applied Confusion, and part-time hat enthusiast."},
  {speaker:"wicksworth",text:"Take your seat. The entrance exam is TEN questions. Some answers are... INTERESTING. Let us begin!"}];
// Brief cut-away framing right before Q1 — just the room, no re-introduction (already greeted in-game).
const EXAM_INTRO=[{speaker:"narrator",text:"The exam hall stretches before you — vaulted ceilings, floating candles, rows of ancient desks."},
  {speaker:"narrator",text:"You take your seat. Quill in hand, you begin."}];
const EXAM_END=[{speaker:"wicksworth",text:"Congratulations to our newest class! Your answers have been recorded, analyzed, and will be completely ignored. Welcome to the Academy."},
  {speaker:"narrator",text:"Wicksworth stands, knocks his chair over, and pretends it was intentional."},
  {speaker:"narrator",text:"He leans close to Kote and whispers:"},
  {speaker:"wicksworth",text:"Interesting answers. Very interesting. I'll be keeping an eye on you, half-blood."},
  {speaker:"narrator",text:"He walks directly into a pillar. Recovers. Exits with full dignity."},
  {speaker:"narrator",text:"...did he just call you 'half-blood'?"}];
const HALL_INTRO=[{speaker:"narrator",text:"The corridor opens into a grand rotunda. Five towering archways lead to the Five Great Halls — one for each branch of magic."},
  {speaker:"narrator",text:"Each arch pulses with its element's energy. Your Mind affinity draws you toward the purple archway... but the others call too."}];
// Hall entry dialogues
// Dynamic hall dialogues based on visit order
function getHallDlg(element,hallsVisited){
  const proctors={mind:"venn",air:"sylva",fire:"emberly",water:"tidewell",earth:"graven"};
  const pr=proctors[element];
  // unlocksSpell triggers the spell unlock IMMEDIATELY when this dialogue line is reached (see
  // gameDlg's onLineChange handler) — not at the end of the dialogue. The reward SFX + notification
  // fire in real time with the element's response, so the player feels the magic land in the moment.
  const elementReactions={
    mind:[{speaker:"narrator",text:"The purple crystals pulse as Kote enters.",unlocksSpell:"mind_l1"}],
    air:[{speaker:"narrator",text:"The wind stirs — banners flutter toward Kote as if greeting an old friend.",unlocksSpell:"air_l1"}],
    fire:[{speaker:"narrator",text:"The braziers flare. Every flame in the room bends toward Kote.",unlocksSpell:"fire_l1"}],
    water:[{speaker:"narrator",text:"The fountains shift direction, flowing toward Kote.",unlocksSpell:"water_l1"}],
    earth:[{speaker:"narrator",text:"The stone floor trembles. Cracks spiral outward from Kote's feet.",unlocksSpell:"earth_l1"}],
  };
  // Mind hall is always a welcome (you already have mind)
  if(element==="mind")return[{speaker:pr,text:"Kote. We've been expecting you. Mind students are rare. You're in the right place."},{speaker:"narrator",text:"✦ Welcome to the Hall of Mind ✦"}];
  // Count non-mind halls visited before this one
  const count=Object.entries(hallsVisited).filter(([k,v])=>v&&k!=="mind").length;
  // Special-case the FIRST non-mind hall by element so each proctor opens with a different framing — Sylva is the most diagnostic ("it's unlikely but let's see").
  const firstVisitOpening={
    air:[
      {speaker:"sylva",text:"You must be the new one. Wicksworth flagged you. You're a Mind student — yes? That's already a rare branch."},
      {speaker:"sylva",text:"I'll be honest with you: I don't expect this to work. Mind students don't wield air. The branches don't share. I've taught for twenty years and I've seen exactly zero exceptions."},
      {speaker:"sylva",text:"But Wicksworth insisted. So — step to the center. Hold out a hand. Let's get the disappointment over with so we can both go back to our day."},
      ...elementReactions["air"],
      {speaker:"sylva",text:"...oh. Oh, my. That's — that's not nothing. That's a yes from the air. I should write someone about this. I should write several someones."},
    ],
    fire:[
      {speaker:"emberly",text:"Mind student, walked into Fire. Bold. Half the cohort never even visits the other halls — too scared of singeing their robes."},
      {speaker:"emberly",text:"Two affinities is supposed to be impossible. But you've already done one impossible thing today by knocking on my door. Light a flame, child. Show me."},
      ...elementReactions["fire"],
      {speaker:"emberly",text:"HA! There it is! Property damage incoming, I can feel it already."},
    ],
    water:[
      {speaker:"tidewell",text:"Patience, child. Stand still. The water will tell us what you are."},
      {speaker:"tidewell",text:"You should not have two branches. The schools agree on this. The water does not always agree with the schools."},
      ...elementReactions["water"],
      {speaker:"tidewell",text:"There. It chose you back. Curious — most curious."},
    ],
    earth:[
      {speaker:"graven",text:"Silence. Let me make one thing perfectly clear. There will be no foolish wand waving, or silly incantations in this classroom."},
      {speaker:"graven",text:"You are a Mind student. You should not be here. The stone will reject you and we can both return to more useful work."},
      ...elementReactions["earth"],
      {speaker:"graven",text:"...the stone did not reject you."},
      {speaker:"graven",text:"Understand me, boy. No matter how talented you are, there will be no foolish wand waving or silly incantations in this classroom."},
    ],
  };
  const countLines={
    0:firstVisitOpening[element]||[{speaker:pr,text:`You're a Mind student. This is the ${element.charAt(0).toUpperCase()+element.slice(1)} hall. You're in the wrong — wait.`},
      ...elementReactions[element],
      {speaker:pr,text:"That's... not possible. You already have Mind affinity."}],
    1:[{speaker:pr,text:element==="earth"?"Silence. Let me make one thing perfectly clear. There will be no foolish wand waving, or silly incantations in this classroom.":`So you're the one they're talking about. The Mind student who can also wield ${Object.entries(hallsVisited).find(([k,v])=>v&&k!=="mind")?.[0]||"another element"}.`},
      ...elementReactions[element],
      {speaker:pr,text:"Two affinities. Rare, but not unheard of. Perhaps once a generation."}],
    2:[...elementReactions[element],
      {speaker:pr,text:"Three branches. This hasn't happened in centuries."},{speaker:pr,text:"What are you, boy?"}],
    3:[...elementReactions[element],
      {speaker:pr,text:element==="water"?"Four branches. The fae used to... never mind. Welcome, child.":"Four. I've read about this in texts so old the pages crumbled as I turned them."},
      {speaker:pr,text:"The headmaster needs to know about this."}],
    4:[...elementReactions[element],
      {speaker:"narrator",text:"The room falls completely silent."},
      {speaker:pr,text:element==="earth"?"...five branches. All five.":"Five. Every element answers to you."},
      {speaker:"narrator",text:element==="earth"?"For the first time, Graven looks something other than contemptuous. He looks afraid.":"The proctor stares at Kote as if seeing something ancient."},
      {speaker:pr,text:element==="earth"?"...adequate. You may stay.":"The last to wield all five branches were the fae. Fifteen years gone, and not one of them left on this side of the veil."}],
  };
  const dlg=countLines[Math.min(count,4)]||countLines[0];
  return[...dlg,{speaker:"narrator",text:`✦ ${element.toUpperCase()} responds to you — ${element.charAt(0).toUpperCase()+element.slice(1)} L1 unlocked! ✦`}];
}

const DEATH_LINES=["The darkness closes in...","Kote falls. But the story isn't over.","A whisper of fae magic pulls you back..."];
const CAVE_RIDDLE=["Three deeds to prove a wizard's worth,","First — strike the bloom of crimson birth.","Then call the silver from the deep,","What swims below, your hand must keep.","Last — where stone was laid by mortal hands,","Show your strength. Break what stands."];
const TREE_RIDDLE=["I am not alive, yet I grow.","I have no mouth, yet I speak of all who came before.","Burn me and I am lost forever.","Ignore me and you repeat what should have been learned.","","What am I?"];
const BOULDER_DLG=[{speaker:"narrator",text:"The boulder trembles and slides aside, revealing a hidden stairway."},{speaker:"kote",text:"What's down there?"}];
const HAT_DLG=[{speaker:"narrator",text:"The wall crumbles. A pedestal holds an ancient wizard's hat."},{speaker:"narrator",text:"✦ Wizard's Hat obtained! +5 Max Mana, +3 Max HP ✦"},{speaker:"kote",text:"It fits like it was made for me."}];
const FAIRY_DLG=[{speaker:"narrator",text:"Green light pulses from Kote's chest. The mushrooms glow in answer."},{speaker:"kote",text:"Why did the ring respond to me?"}];
const TRAVELER_DLG=[{speaker:"traveler",text:"Please... do you have a Health Herb?"},{speaker:"narrator",text:"[Press E with a Health Herb]"}];
const TRAVELER_THANKS=[{speaker:"traveler",text:"Bless you. Watch yourself at Grassgallow. Clear the bandits east — a combat teacher waits."},{speaker:"narrator",text:"✦ +30 XP ✦"}];
const RAVEN_DLG=[{speaker:"raven",text:"Half of one thing, half of another. The trees remember your kind, Kote."},{speaker:"narrator",text:"The raven vanishes."}];
const FAE_TREE_DLG=[{speaker:"narrator",text:"Ancient carvings — spirals Kote can feel but not read."},{speaker:"kote",text:"I've seen these in dreams."}];
const CHEST_DLG=[{speaker:"narrator",text:"A magically locked chest."},{speaker:"kote",text:"I'll need to come back."}];
const DODGE_DLG=[{speaker:"teacher",text:"You cleared those bandits. Press SHIFT to dodge-roll."},{speaker:"narrator",text:"✦ Dodge Roll unlocked! ✦"}];
const TREANT_VIC=[{speaker:"narrator",text:"The corrupted treant collapses. A green heart rolls free."},{speaker:"narrator",text:"✦ Treant Heart obtained! ✦"}];
const LOST_STUDENT_DLG=[{speaker:"student",text:"Wait... did I just see you glow? There it is again!"},{speaker:"student",text:"What ARE you? Maybe that's your way out. Follow whatever that is."}];
const GARGOYLE_DLG=[{speaker:"gargoyle",text:"Halt. None pass without proof of invitation."},{speaker:"kote",text:"A staff from Aldric of the Western Reaches."},
  {speaker:"gargoyle",text:"Aldric's staff? That old fool actually parted with it? In three hundred years he's never..."},{speaker:"gargoyle",text:"Hmph. Welcome to Grassgallow, boy. Try not to die in the first week."}];
const BOOK_DLG=[{speaker:"narrator",text:"The tree's bark splits open, revealing a leather-bound tome."},{speaker:"narrator",text:"✦ Book of Knowledge obtained! +10% bonus EXP ✦"},{speaker:"kote",text:"The pages are blank... words are appearing as I touch them."}];
// === OLD MAN WALDUS ===
// First-time meeting at the farm. Lays the paternal relationship without spelling out the lore.
const WALDUS_FIRST=[
  {speaker:"narrator",text:"An old man straightens up from the carrot bed, wiping his hands on a frayed apron. He squints at Kote with eyes that have seen more weather than years."},
  {speaker:"waldus",text:"Mornin', boy. Slept well? Saw you tossin' through the window last night."},
  {speaker:"kote",text:"Just... dreams again. Strange ones. There was a — a green light, and someone calling my name."},
  {speaker:"waldus",text:"Mm. Dreams have a way. Most folks forget 'em by breakfast. You never have."},
  {speaker:"waldus",text:"Well. Strange dreams or no, them carrots ain't gonna pull themselves. Get to it."},
  {speaker:"kote",text:"Yes, Waldus."},
  {speaker:"waldus",text:"And lad — you're a good 'un. Your folks would've been proud."},
  {speaker:"narrator",text:"Waldus turns away suddenly, very busy with his tools."},
];
// Rotating wholesome lines. Picked at random on repeat talks. Keep them warm, a little gruff, occasionally piercing.
const WALDUS_LINES=[
  [{speaker:"waldus",text:"A field don't know it's a field, Kote. It just grows what it grows. Same with us, mostly."}],
  [{speaker:"waldus",text:"Sixteen years I've watched you grow. Some days I forget you ain't mine by blood. Most days, I don't care."}],
  [{speaker:"waldus",text:"Pickin' up extra chores'll keep me young, lad. You worry too much 'bout leavin'. We got today. That's a fine thing to have."}],
  [{speaker:"waldus",text:"Rain's comin'. I can feel it in the bad knee."},{speaker:"kote",text:"Which one's the bad knee?"},{speaker:"waldus",text:"...the one that hurts."}],
  [{speaker:"waldus",text:"You ever notice how the carrots on the east row come up sweeter? Sun catches 'em early. Little things like that — they matter."}],
  [{speaker:"waldus",text:"Your mother liked the wild ones — the herbs that grow by the fence. Said they tasted like... — bah. Never mind an old man's ramblin'."}],
  [{speaker:"waldus",text:"Don't go gettin' a big head on me when you're some grand wizard. You'll always be the boy who set my shed on fire tryin' to make tea."}],
  [{speaker:"waldus",text:"Quiet day. Good day. Not all days need to be excitin', lad. The world's already loud enough."}],
];
// Special one-shot triggered after Kote obtains the Wizard Hat from the cave. Subtle heritage hint.
const WALDUS_HAT_HINT=[
  {speaker:"waldus",text:"That hat. Where'd you find it?"},
  {speaker:"kote",text:"In a cave, past the boulder in the forest. Why?"},
  {speaker:"waldus",text:"...nothin'. Looks like one your father used to wear, is all."},
  {speaker:"kote",text:"My father wore a wizard's hat?"},
  {speaker:"waldus",text:"I've said too much. Don't you have weeds to pull?"},
  {speaker:"narrator",text:"Waldus won't meet his eyes."},
];
// Triggered after Kote has the Staff (i.e., is heading to Grassgallow). The full send-off — Waldus
// finally tells Kote the truth about how he came to the farm (Mira and Eldwin brought him themselves
// because they knew the Council was coming for them), then says everything else he's been holding
// back: that Kote was always meant for more, that he should GO without guilt, that the farm work
// will keep Waldus honest, that the door stays open for rest, and that pride is unconditional.
// Gruff voice throughout — he turns away when it gets too real.
const WALDUS_DEPART=[
  {speaker:"waldus",text:"So that's an Aldric staff. Knew it'd come 'round to this someday."},
  {speaker:"kote",text:"You know Aldric?"},
  {speaker:"waldus",text:"Knew of him. Your folks mentioned him once or twice — said if a man with that staff ever came askin', he could be trusted. Reckon they were right."},
  {speaker:"waldus",text:"Sit a minute, lad. There's somethin' I should've told you years ago."},
  {speaker:"waldus",text:"Your ma and pa brought you here themselves. A baby in a blanket, sound asleep. Mira had been weepin'. Eldwin barely spoke."},
  {speaker:"waldus",text:"They said trouble was comin' for them and didn't want it catchin' you too. Asked me to keep you safe — quiet life, no questions. So I did."},
  {speaker:"waldus",text:"Nobody ever come askin' after you. Whatever they were runnin' from, it didn't follow. I never knew if they made it or not."},
  {speaker:"waldus",text:"Listen, lad. You were never gonna stay on this farm forever. I knew that the first time I caught you watchin' the road instead of the carrots. You were born for somethin' bigger — always have been."},
  {speaker:"waldus",text:"So you go to Grassgallow. Don't you dare turn back out of guilt for an old man. Adventure's been waitin' on you, and the world don't wait twice."},
  {speaker:"waldus",text:"Tendin' the farm alone'll keep me young. Bit of work's the only thing that keeps the joints honest. Don't you fret about me."},
  {speaker:"waldus",text:"And lad — you've always got a bed here. Whenever the road wears you down, this door stays open. That ain't ever changin'."},
  {speaker:"waldus",text:"Whatever happens out there. Whatever they make of you. I'm proud of you, Kote. No matter what."},
  {speaker:"narrator",text:"Waldus turns away suddenly, very busy with his rake."},
];
// === WICKSWORTH REVEAL → SMEDRYK BOSS (Book 1 finale) ===
// Pre-arena Wicksworth — re-talkable in the hub before the boss arc fires. Sets the player's expectation.
const WICKSWORTH_SKEPTICAL=[
  {speaker:"wicksworth",text:"Ah. Kote. Walking the halls already? Good, good. Most students never even visit them all in one term — too afraid of being seen in the wrong wing."},
  {speaker:"wicksworth",text:"I won't sugar-coat it: I'm skeptical you'll master all five. I've watched many a 'prodigy' wash out by the second arena. Quite the spectacle, every time."},
  {speaker:"wicksworth",text:"Still — prove me wrong. Come find me when you've cleared the challenges of basic spellcasting in all five halls. I have... a hypothesis. We'll see if it stands up."},
  {speaker:"wicksworth",text:"Until then — don't break anything. Or do. Either is educational. Probably."},
];
const WICKSWORTH_REVEAL=[
  {speaker:"narrator",text:"The torches in the rotunda dim. The five archways glow faintly with their elemental colors. Professor Wicksworth steps from the shadows, looking far less ridiculous than usual."},
  {speaker:"wicksworth",text:"Kote. Step forward. ...I have something I should have told you the day you walked into my exam hall."},
  {speaker:"wicksworth",text:"I knew you the moment I saw your eyes. Scarlet. Your mother's, almost to the shade. And the way you wouldn't take the easy answer on question five — that was your father, all over again. Stubborn as a stuck door."},
  {speaker:"kote",text:"...my parents?"},
  {speaker:"wicksworth",text:"Mira and Eldwin of the Western Reaches. I owed them more than I can say. When the Council came for them, I assumed you had died with them. I did not look for you. I should have."},
  {speaker:"wicksworth",text:"And then you walked through my door — five elements, scarlet eyes, your father's stubbornness — and I knew the world had not been kind enough to let you stay hidden."},
  {speaker:"kote",text:"You — you have known this the whole time?"},
  {speaker:"wicksworth",text:"Long enough to be terrified. Long enough to dread the day someone else figured it out. I hoped to give you a little time. I am sorry. Truly."},
];
const SMEDRYK_ARRIVAL=[
  {speaker:"narrator",text:"A tremor rolls through the rotunda. The west arch ignites — not lit, ignited — as if the air itself remembered how to burn."},
  {speaker:"narrator",text:"A hulking figure steps through the flames. His armor is blackened. His footprints smoke. The students who were here a moment ago are not here anymore."},
  {speaker:"smedryk",text:"Half-blood. So the whispers were true. I have been waiting fifteen years for this moment."},
  {speaker:"wicksworth",text:"You came alone, Smedryk? Bold for someone who has never quite managed anything alone."},
  {speaker:"smedryk",text:"Alone? I brought VESPRA. She is already in your courtyard, old man — sorting out the instructors who failed to notify the council about the boy. Several of your faculty will not see morning."},
  {speaker:"wicksworth",text:"...you brought her HERE."},
  {speaker:"smedryk",text:"She insisted. She's growing quite bored since the treaty fifteen years ago."},
  {speaker:"kote",text:"All five — five of you killed my parents?"},
  {speaker:"smedryk",text:"All five. None of us would have been stupid enough to face Mira and Eldwin alone — not on anything resembling fair terms. Today only two of us are needed. The other is busy."},
  {speaker:"wicksworth",text:"Kote. Listen to me. By every measure I have ever taught, you are an apprentice. By every measure I should send you running."},
  {speaker:"wicksworth",text:"But I have dreamed of this night. The fight in this room is yours to win. My fight is to protect our faculty and students who need me most."},
  {speaker:"wicksworth",text:"Vespra wears every face she meets. I am the only one in this school who has seen her without the mask. Hold the line, child. I will come back if I can."},
  {speaker:"narrator",text:"Wicksworth turns and is gone through the south arch. Behind him a shimmering purple seal closes — every other archway glows shut. There is no leaving until this is finished."},
];
const SMEDRYK_VICTORY=[
  {speaker:"narrator",text:"Smedryk's armor cracks. The fire in his fingers gutters and dies. He sinks to one knee, then to the floor."},
  {speaker:"smedryk",text:"...impossible. You are a CHILD."},
  {speaker:"smedryk",text:"Four of us remain. Vespra has the courtyard. The others will know by dawn. Tell your dead parents... I sent regards."},
  {speaker:"narrator",text:"He laughs once — a dry, terrible sound — and is gone."},
  {speaker:"narrator",text:"The seal on the south arch fades. From somewhere down the corridor: a rush of wind, a scream, then silence."},
  {speaker:"narrator",text:"Wicksworth returns, robes singed, hand pressed to a wound at his side."},
  {speaker:"wicksworth",text:"She fled. I could not catch her — she wore three faces between the courtyard and the stairs. Two instructors are dead. Twelve students are alive because you ended this here."},
  {speaker:"wicksworth",text:"You've given the wizarding world a justice far overdue — while also cursing us all. The Council will regroup and come for us all."},
  {speaker:"wicksworth",text:"Rest tonight, Kote. The next chapter of this story is longer than the first."},
];
// === BOOKS IN KOTE'S HUT ===
// Each book has a tile-coord position inside the hut, a colored spine for the render, and a dialogue-style content array.
// Speaker "book" is used for narrator-style book content (italicized in dialogue).
const HUT_BOOKS=[
  {id:"kotes_journal",x:1,y:1,spine:"#5a8a3a",pages:"#e4d8b0",title:"Kote's Journal",content:[
    {speaker:"narrator",text:"You open the worn leather cover. Your own handwriting, slanted and uneven."},
    {speaker:"book",text:"Day 47 of waiting for something interesting to happen. Pulled carrots. Pulled more carrots. Waldus says I'm lucky. I want to believe him."},
    {speaker:"book",text:"Dreamed of a forest that wasn't there. Trees with carvings I could almost read. When I woke up there was dirt under my fingernails. I don't remember going out."},
    {speaker:"book",text:"Something is different. I felt the pitchfork move before I touched it. Just for a second. Waldus didn't notice. I'm not sure I want him to."},
    {speaker:"book",text:"There has to be more than this. The horizon goes somewhere and I have never gone to it. I am sixteen. I should not feel this old already."},
  ]},
  {id:"mira_journal",x:5,y:1,spine:"#a86a8a",pages:"#e4d8b0",title:"Mira's Journal",content:[
    {speaker:"narrator",text:"A slim volume tied with a fraying ribbon. The hand is feminine, hurried — and the last few entries are barely legible."},
    {speaker:"book",text:"Eldwin says I worry too much. But the Council is watching. We cannot keep doing what we are doing forever, and we cannot stop."},
    {speaker:"book",text:"They are close. Closer than we feared. We will have to find someone — anyone — who can take him quietly. Somewhere remote. Today, if we can."},
    {speaker:"book",text:"Half of two worlds. He will not know what he is, and we cannot tell him. But the old folk in the carvings — they will know him."},
    {speaker:"book",text:"There is no time to plan it properly. There is no time at all. I have to believe forgetting is its own kind of mercy. — M."},
  ]},
  {id:"eldwin_notes",x:4,y:4,spine:"#3a5a8a",pages:"#d8c8a0",title:"Eldwin's Notes",content:[
    {speaker:"narrator",text:"A bundle of letters and pages, bound with twine. The handwriting is precise, almost surgical."},
    {speaker:"book",text:"On the question of magical inheritance: traditional doctrine says it cannot cross from fae to mortal. The traditional doctrine is wrong. I have evidence."},
    {speaker:"book",text:"The Council's purges are not about safety. They are about consolidation. Anyone who can balance the Five Elements is a threat to whoever controls them."},
    {speaker:"book",text:"If they come for us, take the boy and run. Do not come back for me. Promise me, Mira."},
    {speaker:"book",text:"To my son, if you ever read this: do not trust the schools. They are not what they once were. Watch the ones who smile. — E."},
  ]},
  {id:"war_history",x:6,y:1,spine:"#8a3a3a",pages:"#d4c090",title:"A Brief History of the War on Wizards",content:[
    {speaker:"narrator",text:"A heavy textbook, official Council seal embossed on the spine. The kind of book schools assign."},
    {speaker:"book",text:"Fifteen years past, the Council of Five declared the Wizard Purges, ending what scholars now call the War on Wizards. The Council claimed they were rooting out dangerous practitioners threatening the realm."},
    {speaker:"book",text:"In practice, the Purges silenced any wizard who challenged Council authority. Schools were closed. Bloodlines were broken. Survivors went into hiding, rural exile, or worse."},
    {speaker:"book",text:"Two leaders of the resistance — known publicly only as Eldwin and Mira of the Western Reaches — were last seen the year the Purges ended. They are presumed dead. Their followers were scattered or killed in the months that followed."},
    {speaker:"book",text:"The Council remains. Their Five Heads have not been seen in public for over a decade, but their reach extends to every kingdom. Grassgallow Academy operates under their charter."},
  ]},
  {id:"old_faith",x:6,y:4,spine:"#3a7a4a",pages:"#e4d8b0",title:"Whispers of the Old Faith",content:[
    {speaker:"narrator",text:"A small green-bound book, hand-stitched. The pages smell faintly of moss."},
    {speaker:"book",text:"Before the schools, before the Council, there were the Five Roots — Mind, Air, Fire, Water, Earth. Mortals tended one. The fae walked among all five."},
    {speaker:"book",text:"It is said the fae left when the iron men came. It is said the rings of mushrooms in the deep wood are the doors they did not close all the way."},
    {speaker:"book",text:"Some children of the old crossings still walk in our world. They are marked by green light in the chest, by dreams of forests they have never seen, by an affinity for all Five Roots that no school will explain to them."},
    {speaker:"book",text:"If you find such a child, do not bring them to the Council. The Council does not love what it cannot name."},
  ]},
];

// === MAP BUILDERS ===
function mkFarm(){const R=20,CC=25,m=Array.from({length:R},()=>Array(CC).fill(0));
  for(let x=0;x<CC;x++){m[0][x]=1;m[R-1][x]=1;}for(let y=0;y<R;y++){m[y][0]=1;m[y][CC-1]=1;}
  for(let x=8;x<=12;x++){m[3][x]=5;m[4][x]=4;m[5][x]=4;}m[5][10]=6;
  for(let x=3;x<=6;x++)for(let y=8;y<=12;y++)m[y][x]=7;for(let x=14;x<=18;x++)for(let y=8;y<=11;y++)m[y][x]=7;
  for(let x=10;x<CC;x++)m[14][x]=3;for(let y=6;y<=14;y++)m[y][10]=3;m[7][4]=8;m[7][6]=8;
  for(let x=16;x<=19;x++)for(let y=3;y<=5;y++)m[y][x]=2;
  m[13][CC-1]=3;m[14][CC-1]=3;m[15][CC-1]=3;m[13][CC-2]=3;m[14][CC-2]=3;m[15][CC-2]=3;return{data:m,rows:R,cols:CC};}
function mkForest(){const R=40,CC=50,m=Array.from({length:R},()=>Array(CC).fill(0));
  for(let x=0;x<CC;x++){m[0][x]=1;m[R-1][x]=1;}for(let y=0;y<R;y++){m[y][0]=1;m[y][CC-1]=1;}
  let py=20;for(let x=0;x<CC;x++){py=Math.max(5,Math.min(R-6,20+Math.round(Math.sin(x*0.25)*2.5+Math.sin(x*0.1)*4)));for(let dy=-1;dy<=1;dy++)if(py+dy>=0&&py+dy<R)m[py+dy][x]=3;}
  let pl=0;for(let i=0;pl<130&&i<600;i++){const ty=1+Math.floor(Math.abs(Math.sin(i*3*9301+4927)*49297)%(R-2)),tx=1+Math.floor(Math.abs(Math.sin(i*7*9301+4927)*49297)%(CC-2));
    if(m[ty][tx]===0){let np=false;for(let dy=-1;dy<=1;dy++)for(let dx=-1;dx<=1;dx++)if(ty+dy>=0&&ty+dy<R&&tx+dx>=0&&tx+dx<CC&&m[ty+dy][tx+dx]===3)np=true;if(!np){m[ty][tx]=1;pl++;}}}
  for(let y=6;y<=16;y++)if(m[y][24]!==3)m[y][24]=2;for(let x=22;x<=26;x++)if(m[13][x]!==3)m[13][x]=2;
  [[10,8],[15,18],[25,32],[30,12],[20,40],[28,16]].forEach(([cy,cx])=>{for(let dy=-2;dy<=2;dy++)for(let dx=-2;dx<=2;dx++){const ny=cy+dy,nx=cx+dx;if(ny>0&&ny<R-1&&nx>0&&nx<CC-1&&m[ny][nx]===1)m[ny][nx]=0;}});
  for(let dy=-3;dy<=3;dy++)for(let dx=-3;dx<=3;dx++){[15,28].forEach(cy=>{const nx=18+dx,ny=cy+dy;if(ny>0&&ny<R-1&&nx>0&&nx<CC-1&&m[ny][nx]===1)m[ny][nx]=0;});}
  for(let dy=-3;dy<=3;dy++)for(let dx=-3;dx<=3;dx++){const ny=28+dy,nx=28+dx;if(ny>0&&ny<R-1&&nx>0&&nx<CC-1)m[ny][nx]=0;}
  for(let y=22;y<=28;y++)m[y][28]=3;m[20][24]=2;m[19][24]=2;m[21][24]=2;
  for(let dy=-2;dy<=2;dy++)for(let dx=-2;dx<=2;dx++){const ny=12+dy,nx=35+dx;if(ny>0&&ny<R-1&&nx>0&&nx<CC-1)m[ny][nx]=0;}
  for(let dy=-2;dy<=2;dy++)for(let dx=-2;dx<=2;dx++){const ny=25+dy,nx=38+dx;if(ny>0&&ny<R-1&&nx>0&&nx<CC-1&&m[ny][nx]===1)m[ny][nx]=0;}
  for(let dy=-1;dy<=1;dy++){m[20+dy][0]=3;m[20+dy][CC-1]=3;}
  // Clear a landing area around the farm-entry spawn so the player isn't immediately boxed in by trees.
  for(let dy=-2;dy<=2;dy++)for(let dx=0;dx<=6;dx++){const ny=20+dy,nx=2+dx;if(ny>0&&ny<R-1&&nx>0&&nx<CC-1&&m[ny][nx]===1)m[ny][nx]=0;}
  for(let dy=-3;dy<=3;dy++)for(let dx=1;dx<=4;dx++){const ny=20+dy;if(ny>0&&ny<R-1)m[ny][dx]=m[ny][dx]===3?3:0;}
  for(let dy=-3;dy<=3;dy++)for(let dx=CC-5;dx<CC-1;dx++){const ny=20+dy;if(ny>0&&ny<R-1)m[ny][dx]=m[ny][dx]===3?3:0;}
  return{data:m,rows:R,cols:CC};}
function mkCave(){const R=12,CC=16,m=Array.from({length:R},()=>Array(CC).fill(1));
  for(let y=1;y<R-1;y++)for(let x=1;x<CC-1;x++)m[y][x]=0;for(let x=2;x<CC-2;x++)m[6][x]=2;m[5][8]=2;m[7][8]=2;
  m[4][4]=3;m[3][7]=4;m[8][5]=4;m[4][11]=4;m[8][10]=4;for(let y=2;y<=4;y++)m[y][CC-3]=5;m[3][CC-2]=8;m[9][3]=6;m[R-2][1]=7;return{data:m,rows:R,cols:CC};}
function mkHut(){const R=7,CC=8,m=Array.from({length:R},()=>Array(CC).fill(1));
  for(let y=1;y<R-1;y++)for(let x=1;x<CC-1;x++)m[y][x]=0;m[R-1][3]=9;m[1][1]=10;m[1][2]=10;m[1][5]=11;m[1][6]=12;return{data:m,rows:R,cols:CC};}
function mkMazeMap(rid){const R=16,CC=20,m=Array.from({length:R},()=>Array(CC).fill(0));
  for(let x=0;x<CC;x++){m[0][x]=1;m[1][x]=1;m[R-1][x]=1;}for(let y=0;y<R;y++){m[y][0]=1;m[y][CC-1]=1;}
  const seed=typeof rid==="string"?rid.charCodeAt(0)*7:rid*13+7;
  for(let i=0;i<55;i++){const ty=2+Math.floor(Math.abs(Math.sin(seed+i*17)*100)%(R-4)),tx=2+Math.floor(Math.abs(Math.sin(seed+i*23)*100)%(CC-4));if(m[ty][tx]===0)m[ty][tx]=1;}
  for(let i=0;i<8;i++){const cy=3+Math.floor(Math.abs(Math.sin(seed+i*31)*100)%(R-6)),cx=3+Math.floor(Math.abs(Math.sin(seed+i*41)*100)%(CC-6));
    for(let dy=0;dy<=1;dy++)for(let dx=0;dx<=1;dx++){if(cy+dy<R-1&&cx+dx<CC-1)m[cy+dy][cx+dx]=1;}}
  m[0][9]=1;m[0][10]=1;m[0][11]=1;m[1][9]=3;m[1][10]=3;m[1][11]=3;m[2][9]=0;m[2][10]=0;m[2][11]=0;
  m[R-1][9]=3;m[R-1][10]=3;m[R-1][11]=3;m[7][0]=3;m[8][0]=3;m[9][0]=3;m[7][CC-1]=3;m[8][CC-1]=3;m[9][CC-1]=3;
  for(let y=2;y<R-1;y++){m[y][10]=0;}for(let x=1;x<CC-1;x++){m[8][x]=0;}
  for(let y=3;y<R-2;y++){m[y][9]=0;m[y][11]=0;}for(let x=2;x<CC-2;x++){m[7][x]=0;m[9][x]=0;}
  for(let dy=-2;dy<=2;dy++)for(let dx=-2;dx<=2;dx++){const ny=8+dy,nx=10+dx;if(ny>1&&ny<R-1&&nx>0&&nx<CC-1)m[ny][nx]=0;}
  return{data:m,rows:R,cols:CC};}
function mkGardenMap(){const R=16,CC=24,m=Array.from({length:R},()=>Array(CC).fill(0));
  for(let x=0;x<CC;x++){m[0][x]=1;m[R-1][x]=1;}for(let y=0;y<R;y++){m[y][0]=1;m[y][CC-1]=1;}
  for(let x=2;x<CC-2;x++){m[7][x]=3;m[8][x]=3;}for(let y=2;y<R-2;y++){m[y][11]=3;m[y][12]=3;}
  for(let x=3;x<10;x++){m[4][x]=1;m[11][x]=1;}for(let x=14;x<21;x++){m[4][x]=1;m[11][x]=1;}
  m[3][5]=8;m[3][7]=8;m[3][16]=8;m[3][18]=8;m[12][5]=8;m[12][7]=8;m[12][16]=8;m[12][18]=8;
  m[7][0]=3;m[8][0]=3;m[7][CC-1]=3;m[8][CC-1]=3;return{data:m,rows:R,cols:CC};}
function mkRiddleMap(){const R=14,CC=14,m=Array.from({length:R},()=>Array(CC).fill(0));
  for(let x=0;x<CC;x++){m[0][x]=1;m[R-1][x]=1;}for(let y=0;y<R;y++){m[y][0]=1;m[y][CC-1]=1;}
  for(let dy=-1;dy<=1;dy++)for(let dx=-1;dx<=1;dx++)m[6+dy][6+dx]=1;m[6][6]=0;
  m[R-1][6]=3;m[R-1][7]=3;return{data:m,rows:R,cols:CC};}
// Academy maps
function mkCourtyard(){const R=16,CC=20,m=Array.from({length:R},()=>Array(CC).fill(0));
  for(let x=0;x<CC;x++){m[0][x]=1;m[R-1][x]=1;}for(let y=0;y<R;y++){m[y][0]=1;m[y][CC-1]=1;}
  // Stone courtyard floor
  for(let y=1;y<R-1;y++)for(let x=1;x<CC-1;x++)m[y][x]=20; // 20=courtyard tile
  // Paths
  for(let x=4;x<CC-4;x++){m[8][x]=3;m[7][x]=3;}
  for(let y=2;y<R-2;y++){m[y][10]=3;}
  // Entry from garden (left)
  m[7][0]=3;m[8][0]=3;
  // Exit to exam hall (right)
  m[7][CC-1]=3;m[8][CC-1]=3;
  return{data:m,rows:R,cols:CC};}
function mkHallHub(){const R=20,CC=24,m=Array.from({length:R},()=>Array(CC).fill(0));
  for(let x=0;x<CC;x++){m[0][x]=1;m[R-1][x]=1;}for(let y=0;y<R;y++){m[y][0]=1;m[y][CC-1]=1;}
  for(let y=1;y<R-1;y++)for(let x=1;x<CC-1;x++)m[y][x]=20;
  // Center rotunda
  for(let dy=-3;dy<=3;dy++)for(let dx=-3;dx<=3;dx++){const ny=10+dy,nx=12+dx;if(ny>0&&ny<R-1&&nx>0&&nx<CC-1)m[ny][nx]=3;}
  // Five arch exits — top(mind), top-right(air), right(fire), bottom(water), left(earth)
  m[0][11]=3;m[0][12]=3;m[0][13]=3; // Mind (top center)
  m[5][CC-1]=3;m[6][CC-1]=3; // Air (right-top)
  m[13][CC-1]=3;m[14][CC-1]=3; // Fire (right-bottom)
  m[R-1][11]=3;m[R-1][12]=3;m[R-1][13]=3; // Water (bottom center)
  m[9][0]=3;m[10][0]=3;m[11][0]=3; // Earth (left)
  // Entry from exam hall (south-west)
  m[R-1][5]=3;m[R-1][6]=3;
  return{data:m,rows:R,cols:CC};}
// Long hallway: 3 student NPCs, elemental decorations along the walls. South door → back to hub. North door → training grounds.
function mkHallway(element){const R=22,CC=14,m=Array.from({length:R},()=>Array(CC).fill(0));
  for(let x=0;x<CC;x++){m[0][x]=1;m[R-1][x]=1;}for(let y=0;y<R;y++){m[y][0]=1;m[y][CC-1]=1;}
  for(let y=1;y<R-1;y++)for(let x=1;x<CC-1;x++)m[y][x]=20;
  // South exit → hub
  m[R-1][6]=3;m[R-1][7]=3;
  // North exit → training grounds
  m[0][6]=3;m[0][7]=3;
  // Elemental wall sconces along both sides — tile 31-40 mapped per element
  const decTiles={mind:[31,32],air:[33,34],fire:[35,36],water:[37,38],earth:[39,40]};
  const [tA,tB]=decTiles[element]||[31,32];
  for(let r=4;r<R-4;r+=4){m[r][1]=tA;m[r][CC-2]=tA;m[r+2]&&(m[r+2][1]=tB,m[r+2][CC-2]=tB);}
  // 3 student markers (tile 50,51,52). Spaced down the hallway, alternating sides.
  m[6][3]=50;m[11][10]=51;m[16][4]=52;
  return{data:m,rows:R,cols:CC};}
// Training grounds: proctor lectures here, spell unlock fires on first entry, north door → arena.
function mkTrainingGround(element){const R=16,CC=18,m=Array.from({length:R},()=>Array(CC).fill(0));
  for(let x=0;x<CC;x++){m[0][x]=1;m[R-1][x]=1;}for(let y=0;y<R;y++){m[y][0]=1;m[y][CC-1]=1;}
  for(let y=1;y<R-1;y++)for(let x=1;x<CC-1;x++)m[y][x]=20;
  // South exit → hallway
  m[R-1][8]=3;m[R-1][9]=3;
  // North arch → arena (wider, framed by decorations)
  m[0][8]=3;m[0][9]=3;
  // Element decoration array (more prominent than hallway)
  const decs={mind:[[2,3,31],[2,14,31],[3,6,31],[3,11,31],[4,8,32],[4,9,32]],
    air:[[2,3,33],[2,14,33],[3,6,33],[3,11,33],[4,8,34],[4,9,34]],
    fire:[[2,3,35],[2,14,35],[3,6,35],[3,11,35],[4,8,36],[4,9,36]],
    water:[[2,3,37],[2,14,37],[3,6,37],[3,11,37],[4,8,38],[4,9,38]],
    earth:[[2,3,39],[2,14,39],[3,6,39],[3,11,39],[4,8,40],[4,9,40]]};
  (decs[element]||[]).forEach(([r,c,t])=>{if(m[r]&&m[r][c]!==undefined)m[r][c]=t;});
  return{data:m,rows:R,cols:CC};}

// Student dialogue per element hallway. Each student is uniquely named — see STUDENT_COLORS below for the color mapping.
// The "student" speaker (mapped to "Marcus" in nm) is reserved for the courtyard duelist.
const HALL_STUDENTS={
  mind:[
    [{speaker:"Eilios",text:"...if you factor in the quantum resonance of thought-forms, the equation simplifies beautifully."},{speaker:"Eilios",text:"Oh. Hello. I was just... thinking."}],
    [{speaker:"Cyren",text:"Shh. I'm meditating. ...okay I was napping. Don't tell Venn."}],
    [{speaker:"Naera",text:"I can tell what you're thinking right now. You're thinking 'can he really tell what I'm thinking?' The answer is no. Not yet."}],
    [{speaker:"Theol",text:"Mind magic is about focus. I once focused so hard I forgot my own name for a week. Worth it."}]],
  air:[
    [{speaker:"Brizel",text:"Did you SEE my wind spiral? It went like WHOOSH and then FWOOM and — oh, hi! You're new! Welcome! I talk fast!"}],
    [{speaker:"Zephra",text:"I can make a breeze so precise it turns pages one at a time. Useless? Maybe. Cool? ABSOLUTELY."}],
    [{speaker:"Quill",text:"Race you to the end of the hall! Wait, you haven't learned dash yet. I'll give you a head start. GO!"}],
    [{speaker:"Aerin",text:"Professor Sylva says I need to 'calm my energy.' I told her the energy IS me. She sighed a lot."}]],
  fire:[
    [{speaker:"Pyrran",text:"My fireball is DEFINITELY bigger than yours. Don't even try to argue."},{speaker:"Pyrran",text:"...fine, we'll measure. AFTER class."}],
    [{speaker:"Ember",text:"Got singed again. Third time this week. Emberly says it builds character. I say it builds scars."}],
    [{speaker:"Scorch",text:"You want to spar? I'm always down to spar. Name the time. Right now works. Let's go."}],
    [{speaker:"Cinder",text:"Fun fact: fire magic is the leading cause of property damage at Grassgallow. We're very proud."}]],
  water:[
    [{speaker:"Mareen",text:"Here, let me heal that scrape for you. Oh — you're not hurt? Well, let me know if you are. I worry."}],
    [{speaker:"Brook",text:"Water teaches patience. Professor Tidewell once made us watch a single drop for an entire class. I cried. He said that was also water magic."}],
    [{speaker:"Lyra",text:"The fountain in the main hall responds to your emotions. Try not to be angry near it. Trust me."}],
    [{speaker:"Nerin",text:"I chose water because I wanted to help people. Also because fire students kept setting my homework on fire."}]],
  earth:[
    [{speaker:"Kasten",text:"..."}],
    [{speaker:"Gruelm",text:"Graven made us hold a boulder for three hours on the first day. Four students dropped out. He smiled. First time anyone had seen it."}],
    [{speaker:"Cairn",text:"Earth students don't talk much. We listen. The stones have stories. Most of them are boring. But some aren't."}],
    [{speaker:"Olm",text:"I've been standing here for twenty minutes. It's training. Don't ask."}]],
};

// Exam hall: small vaulted room east of courtyard. Wicksworth at the north end. Once examDone, north door opens to hub.
function mkExamHall(){const R=12,CC=18,m=Array.from({length:R},()=>Array(CC).fill(0));
  for(let x=0;x<CC;x++){m[0][x]=1;m[R-1][x]=1;}for(let y=0;y<R;y++){m[y][0]=1;m[y][CC-1]=1;}
  for(let y=1;y<R-1;y++)for(let x=1;x<CC-1;x++)m[y][x]=20;
  // West door → courtyard
  m[5][0]=3;m[6][0]=3;
  // North door → hub
  m[0][8]=3;m[0][9]=3;
  // Decorative aisle of desks (just floor decoration tiles)
  m[5][4]=31;m[5][13]=31;m[7][4]=31;m[7][13]=31;
  return{data:m,rows:R,cols:CC};}
const FARM=mkFarm(),FOREST=mkForest(),HUT=mkHut(),COURTYARD=mkCourtyard(),HALL_HUB=mkHallHub(),EXAM_HALL=mkExamHall();
let CAVE=mkCave();
const MAZE_ROOMS=[{id:0,correct:"up"},{id:1,correct:"up"},{id:2,correct:"left"},{id:3,correct:"up"},{id:4,correct:"right"},{id:5,correct:"right"}];
const FRC={x:18*TILE,y:15*TILE},FR_R=2.5*TILE;
const FRMUSH=Array.from({length:8}).map((_,i)=>{const a=i*Math.PI*2/8;return{x:FRC.x+Math.cos(a)*FR_R,y:FRC.y+Math.sin(a)*FR_R};});
const BOULDER={x:23*TILE,y:10*TILE},NPC_TRAV={x:8*TILE,y:19*TILE},NPC_RAVEN={x:25*TILE,y:32*TILE},NPC_FAE={x:26*TILE,y:33*TILE},NPC_DODGE={x:32*TILE,y:20*TILE};
const NPC_WALDUS={x:13*TILE,y:12*TILE}; // Old Man Waldus — stands near the right-hand field on the farm
const NPC_WICKSWORTH_HUB={x:12*TILE,y:6*TILE}; // Wicksworth lingers in the hub, north of the rotunda, until the Smedryk arc fires
const LOCKED_CHEST={x:34*TILE,y:12*TILE},BANDIT_CAMP={x:28*TILE,y:28*TILE};
const TREANT_POS={x:38*TILE,y:25*TILE},FIREFLY_C={x:35*TILE,y:12*TILE};

function mkEnemies(){return[["shadow_rat",8,17],["shadow_rat",14,23],["forest_imp",20,18],["shadow_rat",26,20],
  ["thorn_sprite",10,26],["forest_imp",30,22],["shadow_rat",34,19],["thorn_sprite",22,30],
  ["forest_imp",38,21],["shadow_rat",42,18],["thorn_sprite",36,14],["forest_imp",44,22],
  ["archer",16,16],["archer",32,24],["archer",40,16],
  ["bandit",27,27],["bandit",29,27],["bandit",28,29],["bandit",29,29],["treant",38,25],
].map(([type,col,row],i)=>{const d=EDEFS[type];return{id:i,type,x:col*TILE,y:row*TILE,w:d.w,h:d.h,hp:d.hp,maxHp:d.hp,alive:true,
  dir:Math.random()*Math.PI*2,moveTimer:40+Math.random()*60,flashTimer:0,staggerTimer:0,chasing:false,homeX:col*TILE,homeY:row*TILE,
  aggroRange:d.boss?150:110,shootTimer:d.shootCD||0,slamTimer:d.slamCD||0};});}
function mkDuelEnemy(){return[{id:0,type:"student_duelist",x:12*TILE,y:6*TILE,w:26,h:30,hp:24,maxHp:24,alive:true,
  dir:0,moveTimer:30,flashTimer:0,staggerTimer:0,chasing:true,homeX:12*TILE,homeY:6*TILE,aggroRange:200,shootTimer:0,slamTimer:0}];}
function mkMazeEnemies(rid){const n=typeof rid==="string"?1:Math.min(3,rid+1);return Array.from({length:n}).map((_,i)=>({
  id:i,type:"spider",x:(6+i*4)*TILE,y:(4+i*3)*TILE,w:24,h:22,hp:3,maxHp:3,alive:true,dir:Math.random()*Math.PI*2,moveTimer:30,
  flashTimer:0,staggerTimer:0,chasing:false,homeX:(6+i*4)*TILE,homeY:(4+i*3)*TILE,aggroRange:100,shootTimer:0,slamTimer:0}));}
function mkCarrots(){return[{id:"c0",x:4*TILE,y:9*TILE,collected:false},{id:"c1",x:5*TILE,y:10*TILE,collected:false},
  {id:"c2",x:3*TILE,y:11*TILE,collected:false},{id:"c3",x:6*TILE,y:9*TILE,collected:false}];}
function mkPickups(){return[{id:"h0",x:12*TILE,y:15*TILE,collected:false,item:"health_herb"},
  {id:"h1",x:28*TILE,y:25*TILE,collected:false,item:"health_herb"},
  {id:"m0",x:20*TILE,y:10*TILE,collected:false,item:"mana_berry"},
  {id:"m1",x:36*TILE,y:28*TILE,collected:false,item:"mana_berry"}];}
function mkStones(){return[{id:0,x:6*TILE,y:12*TILE,collected:false},{id:1,x:18*TILE,y:28*TILE,collected:false},
  {id:2,x:32*TILE,y:15*TILE,collected:false},{id:3,x:40*TILE,y:24*TILE,collected:false}];}

function pass(map,px,py,pw,ph){const pts=[[px+4,py+6],[px+pw-4,py+6],[px+4,py+ph-1],[px+pw-4,py+ph-1],[px+pw/2,py+ph-1]];
  for(const[cx,cy]of pts){const tc=Math.floor(cx/TILE),tr=Math.floor(cy/TILE);
    if(tc<0||tr<0||tc>=map.cols||tr>=map.rows)return false;const t=map.data[tr][tc];if(t===1||t===2||t===4||t===5)return false;}return true;}
function passI(map,px,py,pw,ph){const pts=[[px+4,py+6],[px+pw-4,py+6],[px+4,py+ph-1],[px+pw-4,py+ph-1]];
  for(const[cx,cy]of pts){const tc=Math.floor(cx/TILE),tr=Math.floor(cy/TILE);
    if(tc<0||tr<0||tc>=map.cols||tr>=map.rows)return false;const t=map.data[tr][tc];if(t===1||t===5||t===10||t===11||t===12)return false;}return true;}
function safeM(map,o,nx,ny,int){const fn=int?passI:pass;const w=o.w||20,h=o.h||20;
  if(fn(map,nx,ny,w,h)){o.x=nx;o.y=ny;}else if(fn(map,nx,o.y,w,h)){o.x=nx;}else if(fn(map,o.x,ny,w,h)){o.y=ny;}}

// === UI COMPONENTS ===
function TypeDlg({lines,onComplete,onLineChange}){
  const[idx,setIdx]=useState(0);const[txt,setTxt]=useState("");const[typ,setTyp]=useState(true);const cur=lines[idx];
  useEffect(()=>{if(onLineChange)onLineChange(idx);},[idx,onLineChange]);
  useEffect(()=>{setTxt("");setTyp(true);let i=0;const iv=setInterval(()=>{i++;if(i>=cur.text.length){setTxt(cur.text);setTyp(false);clearInterval(iv);}else setTxt(cur.text.slice(0,i));},22);return()=>clearInterval(iv);},[idx,cur.text]);
  const adv=()=>{if(typ){setTxt(cur.text);setTyp(false);return;}if(idx<lines.length-1)setIdx(idx+1);else onComplete();};
  const nm={narrator:"",wizard:"Aldric",kote:"Kote",traveler:"Wounded Traveler",raven:"Raven",teacher:"Combat Master",student:"Marcus",
    gargoyle:"Gargoyle",wicksworth:"Prof. Wicksworth",proctor:"Proctor",venn:"Prof. Venn",sylva:"Prof. Sylva",
    emberly:"Prof. Emberly",tidewell:"Prof. Tidewell",graven:"Prof. Graven",waldus:"Old Man Waldus",book:"",smedryk:"Smedryk the Pyre Marshal",vespra:"Vespra the Hollow Mask"}[cur.speaker]||cur.speaker;
  // Named hall students inherit their element's color so the dialogue UI signals affinity at a glance.
  const STUDENT_COLORS={
    Eilios:C.mindPurple,Cyren:C.mindPurple,Naera:C.mindPurple,Theol:C.mindPurple,
    Brizel:C.airLight,Zephra:C.airLight,Quill:C.airLight,Aerin:C.airLight,
    Pyrran:C.fireLight,Ember:C.fireLight,Scorch:C.fireLight,Cinder:C.fireLight,
    Mareen:C.waterLight,Brook:C.waterLight,Lyra:C.waterLight,Nerin:C.waterLight,
    Kasten:C.earthLight,Gruelm:C.earthLight,Cairn:C.earthLight,Olm:C.earthLight,
  };
  const cl={wizard:"#7b68ee",kote:C.fae,raven:"#8888cc",traveler:"#cc9966",teacher:"#cc8844",student:"#cc6644",
    gargoyle:"#aaa",wicksworth:"#ffaa44",proctor:"#88aa88",venn:C.mindPurple,sylva:C.airLight,
    emberly:C.fireLight,tidewell:C.waterLight,graven:C.earthLight,waldus:"#c4a872",book:"#d8c8a0",smedryk:"#cc3a1a",vespra:"#a6c4e0",
    ...STUDENT_COLORS}[cur.speaker]||"#aaa";
  const ul=cur.text.includes("✦");
  return(<div onClick={adv} style={{position:"absolute",bottom:12,left:18,right:18,zIndex:20,background:C.uiBg,border:`1px solid ${C.uiB}`,borderRadius:6,padding:"14px 22px",minHeight:70,cursor:"pointer",fontFamily:"'Palatino Linotype',serif"}}>
    {nm&&<div style={{color:cl,fontSize:13,fontWeight:"bold",marginBottom:4,letterSpacing:1}}>{nm}</div>}
    <div style={{color:ul?C.gold:cur.speaker==="narrator"?"#b0b0cc":"#e8e8e8",fontSize:ul?16:15,fontStyle:cur.speaker==="narrator"?"italic":"normal",lineHeight:1.5,fontWeight:ul?"bold":"normal",textAlign:ul?"center":"left"}}>{txt}</div>
    <div style={{position:"absolute",bottom:5,right:14,color:"#555",fontSize:10}}>{typ?"":"▸"} {idx+1}/{lines.length}</div></div>);}

function ExamScreen({onComplete}){
  const[qIdx,setQIdx]=useState(-1);const[resp,setResp]=useState(null);const[done,setDone]=useState(false);
  if(qIdx===-1)return(<div style={{width:GW,height:GH,position:"relative",overflow:"hidden",userSelect:"none"}}>
    <div style={{position:"absolute",inset:0,background:"linear-gradient(180deg,#1a1a2e,#2a2a3e)"}} />
    <TypeDlg lines={EXAM_INTRO} onComplete={()=>setQIdx(0)} /></div>);
  if(done)return(<div style={{width:GW,height:GH,position:"relative",overflow:"hidden",userSelect:"none"}}>
    <div style={{position:"absolute",inset:0,background:"linear-gradient(180deg,#1a1a2e,#2a2a3e)"}} />
    <TypeDlg lines={EXAM_END} onComplete={onComplete} /></div>);
  if(resp!==null){
    const rLine=[{speaker:"wicksworth",text:EXAM_QS[qIdx].resp[resp]}];
    return(<div style={{width:GW,height:GH,position:"relative",overflow:"hidden",userSelect:"none"}}>
      <div style={{position:"absolute",inset:0,background:"linear-gradient(180deg,#1a1a2e,#2a2a3e)"}} />
      <TypeDlg lines={rLine} onComplete={()=>{setResp(null);if(qIdx<9)setQIdx(qIdx+1);else setDone(true);}} /></div>);}
  const q=EXAM_QS[qIdx];
  return(<div style={{width:GW,height:GH,background:"linear-gradient(180deg,#1a1a2e,#2a2a3e)",display:"flex",flexDirection:"column",alignItems:"center",justifyContent:"center",fontFamily:"'Palatino Linotype',serif",userSelect:"none"}}>
    <div style={{color:"#888",fontSize:12,marginBottom:8}}>Question {qIdx+1} of 10</div>
    <div style={{color:"#ddd",fontSize:18,maxWidth:600,textAlign:"center",marginBottom:24,lineHeight:1.5}}>"{q.q}"</div>
    <div style={{display:"flex",flexDirection:"column",gap:10,width:500}}>
      {q.opts.map((o,i)=>(<div key={i} onClick={()=>{setResp(i);playSFX("pickup");}}
        style={{padding:"12px 20px",background:"rgba(255,255,255,0.05)",border:"1px solid rgba(255,255,255,0.1)",borderRadius:6,color:"#ccc",fontSize:14,cursor:"pointer",transition:"all 0.2s"}}
        onMouseEnter={e=>{e.target.style.background="rgba(255,215,0,0.1)";e.target.style.borderColor="rgba(255,215,0,0.3)";e.target.style.color=C.gold;}}
        onMouseLeave={e=>{e.target.style.background="rgba(255,255,255,0.05)";e.target.style.borderColor="rgba(255,255,255,0.1)";e.target.style.color="#ccc";}}
      >{String.fromCharCode(65+i)}) {o}</div>))}</div>
    <div style={{color:"#555",fontSize:11,marginTop:16}}>Prof. Wicksworth is watching intently. Or possibly napping. Hard to tell.</div>
  </div>);}

// Each arena requires a specific spell equipped to actually be playable. Check happens at enterArena.
const ARENA_REQUIRED_SPELL={mind:"mind_l1",air:"air_l1",fire:"fire_l1",water:"water_l1",earth:"earth_l1"};
// === ARENA RULES ===
// Per-element rules text shown in the pre-arena popup. Wave-specific lines fire between waves.
const ARENA_RULES={
  air:{icon:"💨",name:"Air Arena",color:"#88aacc",rules:[
    "Hit all the wind targets with [E] Wind Bolt before the timer expires.",
    "A waist-high barrier separates you from the targets — your projectiles fly over it. You don't.",
    "Wave 1: 15 seconds. Wave 2: 11 seconds. The timer resets each wave."]},
  fire:{icon:"🔥",name:"Fire Arena",color:"#cc6644",rules:[
    "Burn through the web walls with [E] Fireball, and finish off any spiders that come at you.",
    "Wave 1: 6 webs, 2 spiders, 16s. Wave 2: 11 webs, 5 spiders, 20s.",
    "The timer resets between waves."]},
  water:{icon:"💧",name:"Water Arena",color:"#4488aa",rules:[
    "Wave 1: The floor is lava. Run to the glowing gold tile (the only safe spot) — hit 6 to clear.",
    "Wave 2: 3 wounded students are slumped on safe islands. Stand next to one and channel [E] Water to heal them.",
    "Each student bleeds out over time. If any one dies, the wave fails. Save all 3 in 35s."]},
  earth:{icon:"🪨",name:"Earth Arena",color:"#8a7a4a",rules:[
    "Cannons line the walls. They glow orange, then white-hot before firing — that's your shield window.",
    "Cast [E] Stone Skin to summon a directional rock shield. Block enough arrows per wave to advance.",
    "Wave 1: block 4 in 25s. Wave 2: block 6 in 35s (bottom cannons join). Wave 3: block 8 in 45s (fastest cadence)."]},
  mind:{icon:"🧠",name:"Mind Arena",color:"#6a4aaa",rules:[
    "Cast [E] Mind Pull to lift a colored orb. Walk it over the matching-color pad — it drops automatically and locks in.",
    "Wrong-color pad bounces the orb back to a fresh spawn. Getting hit also drops your orb.",
    "Wave 1: 3 orbs, 14s. Wave 2: 5 orbs, 28s, and a Shadow Rat patrols the floor."]},
};
function ArenaPopup({popup,onReady,onReset,onExit,onInventory}){
  if(!popup)return null;
  const meta=ARENA_RULES[popup.element]||{icon:"",name:"Arena",color:"#888",rules:[]};
  const isReady=popup.type==="ready";
  const isMissing=popup.type==="missing_spell";
  const failReason=popup.reason||"timeout"; // "timeout" (default) | "ally_lost"
  const headerText=isMissing?"Spell Required":isReady?`Wave ${popup.wave} of ${popup.maxWave}`:failReason==="ally_lost"?"Student Lost":"Time's Up";
  return(<div style={{position:"absolute",inset:0,zIndex:25,background:"rgba(10,10,20,0.7)",display:"flex",alignItems:"center",justifyContent:"center",fontFamily:"'Palatino Linotype',serif",userSelect:"none"}}>
    <div style={{background:"rgba(8,8,18,0.95)",border:`2px solid ${meta.color}`,borderRadius:8,padding:"28px 36px",maxWidth:520,display:"flex",flexDirection:"column",alignItems:"center"}}>
      <div style={{fontSize:14,color:"#888",letterSpacing:4,textTransform:"uppercase",marginBottom:6}}>{headerText}</div>
      <div style={{fontSize:28,color:meta.color,marginBottom:18,textShadow:`0 0 14px ${meta.color}66`}}>{meta.icon} {meta.name}</div>
      {isMissing?<div style={{color:"#ddd",fontSize:14,lineHeight:1.7,marginBottom:24,textAlign:"center",maxWidth:440}}>
        You need <span style={{color:meta.color,fontWeight:"bold"}}>{popup.requiredSpellName}</span> equipped to attempt this challenge.
        <div style={{marginTop:10,color:"#aaa",fontSize:12,fontStyle:"italic"}}>Press [I] or click Open Inventory to swap spells.</div>
      </div>:isReady?<div style={{color:"#ddd",fontSize:14,lineHeight:1.7,marginBottom:24,textAlign:"center",maxWidth:440}}>
        {meta.rules.map((r,i)=>(<div key={i} style={{marginBottom:6}}>{r}</div>))}
      </div>:<div style={{color:"#cc6644",fontSize:14,fontStyle:"italic",marginBottom:24,textAlign:"center"}}>
        {failReason==="ally_lost"?"A student bled out before you could reach them. Tend to the wounded faster this time.":"You ran out of time. Take a breath. Try again — or step out for now."}
      </div>}
      <div style={{display:"flex",gap:14}}>
        {isMissing?<div onClick={onInventory} style={{padding:"12px 28px",border:`2px solid ${C.gold}`,color:C.gold,cursor:"pointer",fontSize:15,borderRadius:6,background:"rgba(255,215,0,0.08)",letterSpacing:2,textTransform:"uppercase"}}
            onMouseEnter={e=>{e.target.style.background="rgba(255,215,0,0.18)";}}onMouseLeave={e=>{e.target.style.background="rgba(255,215,0,0.08)";}}
          >Open Inventory</div>
          :<div onClick={isReady?onReady:onReset} style={{padding:"12px 36px",border:`2px solid ${C.gold}`,color:C.gold,cursor:"pointer",fontSize:17,borderRadius:6,background:"rgba(255,215,0,0.08)",letterSpacing:3,textTransform:"uppercase"}}
            onMouseEnter={e=>{e.target.style.background="rgba(255,215,0,0.18)";}}onMouseLeave={e=>{e.target.style.background="rgba(255,215,0,0.08)";}}
          >{isReady?"Ready":"Reset Wave"}</div>}
        <div onClick={onExit} style={{padding:"12px 28px",border:`1px solid #666`,color:"#aaa",cursor:"pointer",fontSize:14,borderRadius:6,background:"rgba(80,80,80,0.1)",letterSpacing:2,textTransform:"uppercase",alignSelf:"center"}}
          onMouseEnter={e=>{e.target.style.background="rgba(80,80,80,0.25)";e.target.style.color="#ddd";}}onMouseLeave={e=>{e.target.style.background="rgba(80,80,80,0.1)";e.target.style.color="#aaa";}}
        >Exit Arena</div>
      </div>
    </div>
  </div>);
}
function ChoiceScreen({onDuel,onPeaceful}){
  // Overlay sits on top of the gameplay canvas so Marcus stays visible while the player decides.
  return(<div style={{position:"absolute",inset:0,zIndex:25,background:"rgba(10,10,20,0.65)",display:"flex",flexDirection:"column",alignItems:"center",justifyContent:"center",fontFamily:"'Palatino Linotype',serif",userSelect:"none"}}>
    <div style={{background:"rgba(8,8,18,0.92)",border:`1px solid ${C.uiB}`,borderRadius:8,padding:"24px 36px",display:"flex",flexDirection:"column",alignItems:"center"}}>
      <div style={{color:"#ddd",fontSize:18,marginBottom:8}}>Marcus challenges you to a duel.</div>
      <div style={{color:"#999",fontSize:14,marginBottom:24}}>How do you respond?</div>
      <div style={{display:"flex",gap:20}}>
        <div onClick={onDuel} style={{padding:"16px 32px",border:`1px solid ${C.fireRed}`,color:C.fireLight,cursor:"pointer",fontSize:16,borderRadius:6,background:"rgba(170,58,26,0.1)"}}
          onMouseEnter={e=>{e.target.style.background="rgba(170,58,26,0.25)";}}onMouseLeave={e=>{e.target.style.background="rgba(170,58,26,0.1)";}}
        >⚔️ Accept the Duel</div>
        <div onClick={onPeaceful} style={{padding:"16px 32px",border:`1px solid ${C.mana}`,color:C.airLight,cursor:"pointer",fontSize:16,borderRadius:6,background:"rgba(74,144,217,0.1)"}}
          onMouseEnter={e=>{e.target.style.background="rgba(74,144,217,0.25)";}}onMouseLeave={e=>{e.target.style.background="rgba(74,144,217,0.1)";}}
        >✨ Demonstrate Your Magic</div>
      </div>
    </div>
  </div>);}

function PauseMenu({onResume,onReset,onChapter,onInventory,onSave}){
  const[musicV,setMusicV]=useState(vol.music*100);const[sfxV,setSfxV]=useState(vol.sfx*100);const[muted,setMuted]=useState(vol.muted);
  const[showTimerLocal,setShowTimerLocal]=useState(showTimerCached);
  // savedAt mirrors the most recent save's timestamp so we can show "Saved · just now" feedback after click.
  const[savedAt,setSavedAt]=useState(()=>{const s=readSave();return s?s.savedAt:null;});
  const handleSave=()=>{if(onSave){const ok=onSave();if(ok){const s=readSave();setSavedAt(s?.savedAt||Date.now());}}};
  // Inventory is in the danger-neutral middle slot; Reset is the destructive red action at the bottom of the chain.
  const items=[{label:"Resume",action:onResume},{label:"Save Game",action:handleSave,note:savedAt?`saved ${formatSaveTime(savedAt)}`:null},{label:"Inventory",action:onInventory},{label:"Reset Game",action:onReset}];
  return(<div style={{position:"absolute",inset:0,zIndex:40,display:"flex",alignItems:"center",justifyContent:"center",background:"rgba(0,0,0,0.75)",fontFamily:"'Palatino Linotype',serif",userSelect:"none"}}>
    <div style={{background:C.uiBg,border:`1px solid ${C.uiB}`,borderRadius:8,padding:"28px 40px",textAlign:"center",minWidth:340}}>
      <div style={{color:C.gold,fontSize:24,letterSpacing:3,marginBottom:20}}>PAUSED</div>
      {items.map((b,i)=>{const isDestructive=b.label==="Reset Game";return(
        <div key={i} onClick={b.action} style={{padding:"8px 0",color:isDestructive?"#cc6666":"#ddd",fontSize:15,cursor:"pointer",borderBottom:"1px solid rgba(255,255,255,0.06)",marginBottom:6}}
          onMouseEnter={e=>{e.currentTarget.style.color=C.gold;}}onMouseLeave={e=>{e.currentTarget.style.color=isDestructive?"#cc6666":"#ddd";}}>
          {b.label}{b.note&&(<span style={{display:"block",color:"#666",fontSize:10,fontStyle:"italic",marginTop:2}}>{b.note}</span>)}
        </div>);})}
      {/* Chapter Select — dev-only. Hidden from production builds (immersion + prevents accidental
          destructive resets adjacent to other menu items). Replaced for players by the save system. */}
      {import.meta.env.DEV&&(<div style={{padding:"8px 0",borderBottom:"1px solid rgba(255,255,255,0.06)",marginBottom:10}}>
        <div style={{color:"#888",fontSize:12,marginBottom:6}}>CHAPTER SELECT <span style={{color:"#555"}}>(dev)</span></div>
        <div style={{display:"flex",gap:6,justifyContent:"center"}}>
          {[{label:"Ch.0 Farm",ch:0},{label:"Ch.1 Academy",ch:1}].map((c,i)=>(
            <div key={i} onClick={()=>onChapter(c.ch)} style={{padding:"4px 12px",border:"1px solid #555",borderRadius:3,color:"#aaa",fontSize:11,cursor:"pointer"}}
              onMouseEnter={e=>{e.target.style.color=C.gold;e.target.style.borderColor=C.gold;}}
              onMouseLeave={e=>{e.target.style.color="#aaa";e.target.style.borderColor="#555";}}>{c.label}</div>))}</div></div>)}
      {/* Volume */}
      <div style={{padding:"10px 0"}}>
        {[{label:"🎵 Music",val:musicV,set:v=>{setMusicV(v);setMusicVol(v/100);}},
          {label:"🔊 SFX",val:sfxV,set:v=>{setSfxV(v);setSfxVol(v/100);}}].map((s,i)=>(
          <div key={i} style={{display:"flex",alignItems:"center",justifyContent:"center",gap:10,marginBottom:6}}>
            <span style={{color:"#aaa",fontSize:12,width:70,textAlign:"right"}}>{s.label}</span>
            <input type="range" min="0" max="100" value={muted?0:s.val} onChange={e=>{const v=parseInt(e.target.value);s.set(v);if(vol.muted){vol.muted=false;setMuted(false);}}}
              style={{width:120,accentColor:C.gold,cursor:"pointer"}} />
            <span style={{color:"#888",fontSize:11,width:32}}>{muted?"OFF":`${s.val}%`}</span></div>))}
        <div onClick={()=>{const m=toggleMute();setMuted(m);}} style={{color:muted?"#cc6666":"#88cc88",fontSize:12,cursor:"pointer",marginTop:4}}>
          {muted?"🔇 Unmute":"🔊 Mute"} <span style={{color:"#555"}}>(M)</span></div></div>
      {/* Options: speedrun timer toggle. */}
      <div style={{borderTop:"1px solid rgba(255,255,255,0.06)",paddingTop:10,marginTop:4}}>
        <div style={{color:"#8888aa",fontSize:11,letterSpacing:2,textTransform:"uppercase",marginBottom:6}}>Options</div>
        <div onClick={()=>{toggleShowTimer();setShowTimerLocal(showTimerCached);}} style={{display:"flex",justifyContent:"space-between",alignItems:"center",cursor:"pointer",padding:"4px 2px",fontSize:12,color:showTimerLocal?"#88cc88":"#888"}}>
          <span>⏱ Speedrun Timer (top-right)</span>
          <span style={{fontSize:11,color:showTimerLocal?"#88cc88":"#666",fontWeight:"bold"}}>{showTimerLocal?"ON":"OFF"}</span>
        </div>
      </div>
      <div style={{marginTop:10,textAlign:"left",color:"#666",fontSize:10,lineHeight:1.9}}>
        <div>WASD — Move · E — Mind/Talk · F — Melee · Q — Spell 2</div>
        <div>I — Inventory · Space — Examine · Shift — Dodge · M — Mute</div>
      </div></div></div>);}

function InvOverlay({inv,quest,weapon,spells,equipped,equipment,onUse,onEquip,onClose}){
  const[hov,setHov]=useState(null);const[tab,setTab]=useState("items");
  const hi=hov&&hov.type==="item"?ITEMS[hov.item.id]:hov&&hov.type==="spell"?SPELLS[hov.id]:hov&&hov.type==="equip"?EQUIPMENT[hov.id]:null;
  return(<div style={{position:"absolute",inset:0,zIndex:30,display:"flex",alignItems:"center",justifyContent:"center",background:"rgba(0,0,0,0.6)",fontFamily:"'Palatino Linotype',serif",userSelect:"none"}} onClick={onClose}>
    <div onClick={e=>e.stopPropagation()} style={{background:C.uiBg,border:`1px solid ${C.uiB}`,borderRadius:8,padding:"20px 28px",width:540}}>
      <div style={{display:"flex",justifyContent:"space-between",marginBottom:14}}>
        {/* Pill-style tab buttons. */}
        <div style={{display:"flex",gap:6}}>
          {["items","equipment","spells"].map(t=>{const active=tab===t;return(<div key={t} onClick={()=>setTab(t)} style={{
            padding:"7px 18px",fontSize:14,cursor:"pointer",letterSpacing:2,textTransform:"uppercase",borderRadius:4,
            color:active?"#1a1a26":"#ccc",
            background:active?C.gold:"rgba(255,255,255,0.06)",
            border:`1px solid ${active?C.gold:"rgba(255,255,255,0.15)"}`,
            fontWeight:active?"bold":"normal",
            transition:"all 0.12s",
          }}
            onMouseEnter={e=>{if(!active){e.target.style.background="rgba(255,215,0,0.15)";e.target.style.borderColor="rgba(255,215,0,0.4)";e.target.style.color=C.gold;}}}
            onMouseLeave={e=>{if(!active){e.target.style.background="rgba(255,255,255,0.06)";e.target.style.borderColor="rgba(255,255,255,0.15)";e.target.style.color="#ccc";}}}
          >{t==="items"?"Items":t==="equipment"?"Equipment":"Spells"}</div>);})}
        </div>
        <div onClick={onClose} style={{color:"#666",cursor:"pointer",fontSize:13,alignSelf:"center"}}>[I] close</div></div>
      {tab==="items"&&<>
        {/* WEAPON section removed — weapon now lives in the Equipment tab under Main Hand. */}
        <div style={{marginBottom:12}}>
          <div style={{color:"#8888aa",fontSize:11,marginBottom:6}}>CONSUMABLES ({inv.length}/10)</div>
          <div style={{display:"grid",gridTemplateColumns:"repeat(5,1fr)",gap:5}}>
            {Array.from({length:10}).map((_,i)=>{const it=inv[i];return(<div key={i} onClick={()=>it&&onUse(i)}
              onMouseEnter={()=>{if(it)setHov({type:"item",item:it});}}onMouseLeave={()=>setHov(null)}
              style={{height:48,background:it?"rgba(255,255,255,0.06)":"rgba(255,255,255,0.02)",border:"1px solid rgba(255,255,255,0.06)",borderRadius:4,
                display:"flex",flexDirection:"column",alignItems:"center",justifyContent:"center",cursor:it?"pointer":"default"}}>
              {it?<><span style={{fontSize:16}}>{ITEMS[it.id].icon}</span><span style={{fontSize:7,color:"#aaa"}}>{ITEMS[it.id].name}{it.qty>1?` x${it.qty}`:""}</span></>
              :<span style={{fontSize:7,color:"#333"}}>—</span>}</div>);})}</div></div>
        <div>
          <div style={{color:"#8888aa",fontSize:11,marginBottom:6}}>QUEST ({quest.length}/5)</div>
          <div style={{display:"grid",gridTemplateColumns:"repeat(5,1fr)",gap:5}}>
            {Array.from({length:5}).map((_,i)=>{const it=quest[i];return(<div key={i}
              onMouseEnter={()=>{if(it)setHov({type:"item",item:it});}}onMouseLeave={()=>setHov(null)}
              style={{height:48,background:it?"rgba(255,215,0,0.05)":"rgba(255,255,255,0.02)",border:"1px solid rgba(255,255,255,0.06)",borderRadius:4,
                display:"flex",flexDirection:"column",alignItems:"center",justifyContent:"center"}}>
              {it?<><span style={{fontSize:16}}>{ITEMS[it.id].icon}</span><span style={{fontSize:7,color:"#ccaa66"}}>{ITEMS[it.id].name}</span></>
              :<span style={{fontSize:7,color:"#333"}}>—</span>}</div>);})}</div></div>
      </>}
      {tab==="equipment"&&<>
        <div style={{color:"#8888aa",fontSize:11,marginBottom:8}}>EQUIPMENT (10 slots)</div>
        <div style={{display:"grid",gridTemplateColumns:"repeat(5,1fr)",gap:6,marginBottom:10}}>
          {EQUIP_SLOTS.map(slot=>{
            const id=equipment?.[slot];const item=id?EQUIPMENT[id]:null;
            return(<div key={slot}
              onMouseEnter={()=>{if(id)setHov({type:"equip",id});}} onMouseLeave={()=>setHov(null)}
              style={{height:64,background:item?"rgba(255,215,0,0.06)":"rgba(255,255,255,0.02)",
                border:`1px solid ${item?"rgba(255,215,0,0.25)":"rgba(255,255,255,0.06)"}`,borderRadius:4,
                display:"flex",flexDirection:"column",alignItems:"center",justifyContent:"center",cursor:item?"help":"default"}}>
              <span style={{fontSize:9,color:"#666",letterSpacing:1,textTransform:"uppercase",marginBottom:3}}>{EQUIP_SLOT_LABELS[slot]}</span>
              {item?<><span style={{fontSize:20}}>{item.icon}</span><span style={{fontSize:8,color:"#ddd",marginTop:2,textAlign:"center"}}>{item.name}</span></>
              :<span style={{fontSize:14,color:"#333"}}>—</span>}
            </div>);})}
        </div>
        <div style={{color:"#666",fontSize:10,fontStyle:"italic",textAlign:"center",marginTop:6}}>
          Hover a slot for the gear's effect. New gear will fill these as you progress.
        </div>
      </>}
      {tab==="spells"&&<>
        <div style={{color:"#8888aa",fontSize:11,marginBottom:8}}>EQUIPPED SPELLS (Q · E — left/right click, or the keyboard)</div>
        <div style={{display:"flex",gap:8,marginBottom:6}}>
          {/* Render Q (slot 1) first, then E (slot 0) to match the HUD ordering. */}
          {[1,0].map(slot=>(<div key={slot} onClick={()=>{if(equipped[slot])onEquip(equipped[slot]);}}
            style={{flex:1,padding:"10px",background:equipped[slot]?"rgba(255,215,0,0.08)":"rgba(255,255,255,0.03)",
            border:`1px solid ${equipped[slot]?"rgba(255,215,0,0.2)":"rgba(255,255,255,0.06)"}`,borderRadius:4,textAlign:"center",
            cursor:equipped[slot]?"pointer":"default"}}>
            <div style={{color:"#888",fontSize:10,marginBottom:4}}>{slot===1?"Slot 2 [Q · Left Click]":"Slot 1 [E · Right Click]"}</div>
            {equipped[slot]?<div><span style={{fontSize:20}}>{SPELLS[equipped[slot]].icon}</span><div style={{color:"#ddd",fontSize:11,marginTop:2}}>{SPELLS[equipped[slot]].name}</div></div>
              :<div style={{color:"#555",fontSize:11}}>Empty</div>}</div>))}</div>
        <div style={{color:"#666",fontSize:9,marginBottom:10}}>Click equipped spell to remove · Left click → Q · Right click → E</div>
        <div style={{color:"#8888aa",fontSize:11,marginBottom:6}}>ALL SPELLS (left click → Q · right click → E)</div>
        <div style={{display:"grid",gridTemplateColumns:"repeat(5,1fr)",gap:6}}>
          {Object.entries(SPELLS).map(([id,sp])=>{const unlocked=spells.includes(id);const isEquipped=equipped.includes(id);
            // Left click routes to slot 1 (Q · left mouse). Right click routes to slot 0 (E · right mouse).
            // Equipped spells still toggle off on either click.
            return(<div key={id}
              onClick={()=>{if(!unlocked)return;onEquip(id,isEquipped?undefined:1);}}
              onContextMenu={(e)=>{e.preventDefault();if(!unlocked)return;onEquip(id,isEquipped?undefined:0);}}
              onMouseEnter={()=>{if(unlocked)setHov({type:"spell",id});}}onMouseLeave={()=>setHov(null)}
              style={{height:56,background:isEquipped?"rgba(255,215,0,0.12)":unlocked?"rgba(255,255,255,0.06)":"rgba(255,255,255,0.02)",
                border:`1px solid ${isEquipped?"rgba(255,215,0,0.3)":unlocked?"rgba(255,255,255,0.1)":"rgba(255,255,255,0.04)"}`,
                borderRadius:4,display:"flex",flexDirection:"column",alignItems:"center",justifyContent:"center",
                cursor:unlocked?"pointer":"default",opacity:unlocked?1:0.4}}>
              <span style={{fontSize:18}}>{sp.icon}</span>
              <span style={{fontSize:8,color:unlocked?"#ddd":"#555",marginTop:2}}>{sp.name}</span>
            </div>);})}</div>
      </>}
      {hi&&<div style={{position:"absolute",bottom:16,left:28,right:28,padding:"8px 12px",background:"rgba(20,20,30,0.95)",border:"1px solid rgba(255,255,255,0.1)",borderRadius:4,pointerEvents:"none",zIndex:5}}>
        <div style={{color:"#ddd",fontSize:13}}>{hi.icon} {hi.name}</div><div style={{color:"#999",fontSize:12}}>{hi.desc}</div></div>}
    </div></div>);}

function DeathScreen({onContinue}){const[line]=useState(DEATH_LINES[Math.floor(Math.random()*DEATH_LINES.length)]);
  return(<div style={{position:"absolute",inset:0,zIndex:35,display:"flex",flexDirection:"column",alignItems:"center",justifyContent:"center",background:"rgba(0,0,0,0.85)",fontFamily:"'Palatino Linotype',serif",userSelect:"none"}}>
    <div style={{fontSize:28,color:C.hp,marginBottom:16}}>You have fallen</div>
    <div style={{fontSize:15,color:"#aaa8cc",fontStyle:"italic",marginBottom:30}}>{line}</div>
    <div onClick={onContinue} style={{padding:"10px 36px",border:`1px solid ${C.gold}`,color:C.gold,cursor:"pointer",fontSize:16}}>Rise Again</div></div>);}

function RiddleInput({onCorrect,onClose}){const[val,setVal]=useState("");const[wrong,setWrong]=useState(false);
  const submit=()=>{if(val.trim().toLowerCase()==="history")onCorrect();else{setWrong(true);setTimeout(()=>setWrong(false),1500);}};
  return(<div style={{position:"absolute",inset:0,zIndex:30,display:"flex",alignItems:"center",justifyContent:"center",background:"rgba(0,0,0,0.8)",fontFamily:"'Palatino Linotype',serif",userSelect:"none"}}>
    <div style={{background:"rgba(30,26,40,0.95)",border:"1px solid rgba(170,170,170,0.3)",borderRadius:6,padding:"24px 32px",maxWidth:440,textAlign:"center"}}>
      <div style={{color:C.tab,fontSize:14,letterSpacing:2,marginBottom:12}}>THE ANCIENT TREE SPEAKS</div>
      {TREE_RIDDLE.map((l,i)=>(<div key={i} style={{color:"#ccccaa",fontSize:15,fontStyle:"italic",lineHeight:1.7}}>{l}</div>))}
      <div style={{marginTop:16,display:"flex",gap:8,justifyContent:"center"}}>
        <input value={val} onChange={e=>setVal(e.target.value)} onKeyDown={e=>{if(e.key==="Enter")submit();}} placeholder="Your answer..." autoFocus
          style={{padding:"8px 14px",background:"rgba(255,255,255,0.08)",border:"1px solid rgba(255,255,255,0.15)",borderRadius:4,color:"#ddd",fontSize:14,width:200,outline:"none",fontFamily:"inherit"}} />
        <div onClick={submit} style={{padding:"8px 18px",border:`1px solid ${C.gold}`,color:C.gold,cursor:"pointer",fontSize:14,borderRadius:4}}>Answer</div></div>
      {wrong&&<div style={{color:C.miss,fontSize:13,marginTop:8}}>The tree is silent. That is not the answer.</div>}
      <div onClick={onClose} style={{color:"#555",fontSize:11,marginTop:14,cursor:"pointer"}}>walk away</div></div></div>);}

function RiddleOv({onClose}){return(<div style={{position:"absolute",inset:0,zIndex:30,display:"flex",alignItems:"center",justifyContent:"center",background:"rgba(0,0,0,0.7)",fontFamily:"'Palatino Linotype',serif",userSelect:"none"}} onClick={onClose}>
  <div onClick={e=>e.stopPropagation()} style={{background:"rgba(40,36,50,0.95)",border:"1px solid rgba(170,170,170,0.3)",borderRadius:6,padding:"24px 32px",maxWidth:420,textAlign:"center"}}>
    <div style={{color:C.tab,fontSize:14,letterSpacing:2,marginBottom:14}}>CARVED IN STONE</div>
    {CAVE_RIDDLE.map((l,i)=>(<div key={i} style={{color:"#ccccaa",fontSize:15,fontStyle:"italic",lineHeight:1.8}}>{l}</div>))}
    <div style={{color:"#555",fontSize:11,marginTop:16,cursor:"pointer"}} onClick={onClose}>click to close</div></div></div>);}

function FadeOverlay({text}){return(<div style={{position:"absolute",inset:0,zIndex:25,background:"#000",display:"flex",alignItems:"center",justifyContent:"center",
  fontFamily:"'Palatino Linotype',serif",animation:"fadeInOut 1.5s ease"}}><div style={{color:"#666",fontSize:16,fontStyle:"italic"}}>{text}</div></div>);}

function HUD({p,weapon}){return(<div style={{position:"absolute",top:0,left:0,right:0,height:36,padding:"5px 12px",background:"#0a0a12",borderBottom:"1px solid rgba(255,215,0,0.15)",display:"flex",gap:10,alignItems:"center",fontFamily:"'Palatino Linotype',serif",fontSize:11,color:"#ddd",zIndex:15}}>
  {[{i:"♥",c:C.hp,v:p.hp,m:p.maxHp,w:100},{i:"✦",c:C.mana,v:p.mana,m:p.maxMana,w:100},{i:"★",c:C.xp,v:p.xp,m:p.xpToNext,w:60}].map((b,i)=>(
    <div key={i} style={{display:"flex",alignItems:"center",gap:3}}><span style={{color:b.c,fontSize:12}}>{b.i}</span>
      <div style={{width:b.w,height:9,background:"#2a2a2a",borderRadius:3,overflow:"hidden"}}><div style={{width:`${Math.max(0,(b.v/b.m)*100)}%`,height:"100%",background:b.c,transition:"width 0.3s"}} /></div>
      {i<2?<span style={{fontSize:10}}>{Math.ceil(b.v)}</span>:<span style={{fontSize:10}}>Lv{p.level}</span>}</div>))}
  <div style={{display:"flex",alignItems:"center",gap:3,padding:"2px 6px",background:"rgba(255,255,255,0.05)",borderRadius:3}}>
    <span style={{fontSize:11}}>{weapon.type==="heavy"?"🏏":"🪄"}</span><span style={{fontSize:9,color:"#aaa"}}>{weapon.damage}d</span></div>
  {p.hasBook&&<div style={{padding:"2px 6px",background:"rgba(90,58,138,0.2)",border:"1px solid rgba(90,58,138,0.3)",borderRadius:3}}>
    <span style={{fontSize:9,color:"#bb99dd"}}>📖+10%</span></div>}
  {/* Spell slots */}
  <div style={{marginLeft:"auto",display:"flex",gap:3}}>
    {/* Render slot 1 (Q) first then slot 0 (E) so the icons read left→right as Q / E (matches the label and the mouse mapping). */}
    {[1,0].map(i=>{const sp=(p.equipped||[])[i];return(<div key={i} style={{width:26,height:26,border:`1.5px solid ${sp?C.gold:"#444"}`,borderRadius:3,
      display:"flex",alignItems:"center",justifyContent:"center",fontSize:sp?12:8,background:sp?"rgba(255,215,0,0.08)":"rgba(0,0,0,0.2)"}}>
      {sp?SPELLS[sp]?.icon||"?":"—"}</div>);})}
    <div style={{fontSize:8,color:"#555",alignSelf:"center",marginLeft:2}}>Q / E</div>
  </div>
</div>);}

function Title({onStart,onContinue}){const[t,setT]=useState(0);useEffect(()=>{const iv=setInterval(()=>setT(v=>v+1),60);return()=>clearInterval(iv);},[]);
  // Continue is only shown if a save exists. We read once on mount so deleting the save mid-session won't re-render the title.
  const save=hasSave()?readSave():null;
  return(<div style={{width:GW,height:GH,background:"linear-gradient(180deg,#0a0a1a,#1a1a3e 60%,#2d1a4a)",display:"flex",flexDirection:"column",alignItems:"center",justifyContent:"center",fontFamily:"'Palatino Linotype',serif",position:"relative",overflow:"hidden",userSelect:"none"}}>
    {Array.from({length:35}).map((_,i)=>(<div key={i} style={{position:"absolute",width:2,height:2,borderRadius:"50%",background:"#ffffcc",opacity:(Math.sin(t*0.08+i)+1)*0.25+0.15,left:(i*73+20)%GW,top:(i*37+10)%(GH*0.5)}} />))}
    <div style={{fontSize:13,color:"#7777aa",letterSpacing:6,marginBottom:10,textTransform:"uppercase"}}>On the Histories of</div>
    <div style={{fontSize:52,color:C.gold,textShadow:"0 0 24px rgba(255,215,0,0.3),0 2px 4px rgba(0,0,0,0.8)",fontWeight:"bold",letterSpacing:5,marginBottom:6}}>GRASSGALLOW</div>
    <div style={{fontSize:17,color:"#aaa8cc",fontStyle:"italic",marginBottom:save?28:40}}>Academy of the Arcane Arts</div>
    {save&&(<div onClick={()=>{initAudio();onContinue(save);}} style={{padding:"12px 44px",border:`1px solid ${C.gold}`,color:C.gold,cursor:"pointer",fontSize:18,letterSpacing:3,background:"rgba(255,215,0,0.10)",marginBottom:14}}
      onMouseEnter={e=>{e.target.style.background="rgba(255,215,0,0.20)";}}onMouseLeave={e=>{e.target.style.background="rgba(255,215,0,0.10)";}}
    >CONTINUE</div>)}
    <div onClick={()=>{initAudio();onStart();}} style={{padding:"12px 44px",border:`1px solid ${save?"#666":C.gold}`,color:save?"#aaa":C.gold,cursor:"pointer",fontSize:save?15:18,letterSpacing:3,background:save?"rgba(255,255,255,0.03)":"rgba(255,215,0,0.05)"}}
      onMouseEnter={e=>{e.target.style.background=save?"rgba(255,255,255,0.08)":"rgba(255,215,0,0.14)";}}onMouseLeave={e=>{e.target.style.background=save?"rgba(255,255,255,0.03)":"rgba(255,215,0,0.05)";}}
    >{save?"NEW GAME":"BEGIN JOURNEY"}</div>
    {save&&(<div style={{marginTop:10,fontSize:10,color:"#666",fontStyle:"italic"}}>Last save: {formatSaveTime(save.savedAt)} · {save.area}</div>)}
    <div style={{position:"absolute",bottom:18,color:"#555",fontSize:11}}>WASD Move · E/Q Spells · F Melee · I Inventory · P Pause</div>
    {/* Build version label — bottom-right, dim. Lets any screenshot/bug report tie to a specific build. */}
    <div style={{position:"absolute",bottom:6,right:10,color:"#444",fontSize:10,fontFamily:"monospace",letterSpacing:1}}>{GAME_VERSION}</div>
  </div>);}

// === INTRO CINEMATIC ===
// Canvas-driven scene that syncs animation beats to dialogue line indices (see INTRO comment block).
// Stages: 0-4 = idle/settle, 5 = wind+staff_fly, 6 = kote_reach, 7 = staff_freeze, 8-9 = held,
//         10-11 = staff_return_to_kote, 12 = post (kote holds staff).
// Audio is fired once per stage transition via a ref guard.
function Intro({onComplete}){
  const cvRef=useRef(null);
  const lineRef=useRef(0); // current dialogue line index — updated by TypeDlg.onLineChange
  const stateRef=useRef({
    stage:0,           // computed from lineRef
    stageEnter:0,      // tick when current stage started (for stage-relative animation)
    fadeIn:0,          // 0→1 over first 30 frames
    staff:{x:0,y:0,rot:0,frozen:false,attached:"aldric"}, // rot in radians; 0 = upright, PI/2 = lying horizontal
    particles:[],      // {x,y,vx,vy,col,size,life}
    stars:Array.from({length:50}).map(()=>({x:Math.random()*GW,y:Math.random()*GH*0.45,bright:0.3+Math.random()*0.7,twinkle:Math.random()*Math.PI*2})),
    windParticles:[],  // for wind gust visual
    sfxPlayed:{},      // {stageIdx: bool}
  });
  // Each tick, recompute stage from line and run physics.
  useEffect(()=>{
    const c=cvRef.current;if(!c)return;const ctx=c.getContext("2d");
    let raf,frame=0;
    // Start with mysterious track for the intro mood. initAudio() runs async after the BEGIN click,
    // so audioReady may still be false on mount — call again each frame so the moment Tone is ready,
    // the track starts. The internal switchTrack guard makes subsequent calls a near-zero-cost no-op.
    if(audioReady)switchTrack("mysterious");
    const loop=()=>{
      frame++;
      const s=stateRef.current;
      // Re-attempt the music switch — handles the race between audio init and Intro mount.
      if(audioReady&&currentTrack!=="mysterious")switchTrack("mysterious");
      // Stage = line index, but clamp/segment for animation logic
      const newStage=lineRef.current;
      if(newStage!==s.stage){s.stage=newStage;s.stageEnter=frame;
        // SFX cues per stage transition. Index mapping matches the INTRO line comments above.
        //   5:  gust of wind (staff falls)
        //   7:  ✦ staff rises ✦ (mind shimmer)
        //   8:  ✦ MIND L1 unlocked ✦ (gold flourish — fires immediately as the staff lifts)
        //   17: staff drifts to Kote's hand (spell chime, after the lore reveal)
        if(audioReady){
          if(newStage===5&&!s.sfxPlayed[5]){playSFX("wind");s.sfxPlayed[5]=true;}
          if(newStage===7&&!s.sfxPlayed[7]){playSFX("mind");s.sfxPlayed[7]=true;}
          if(newStage===8&&!s.sfxPlayed[8]){playSFX("levelup");s.sfxPlayed[8]=true;}
          if(newStage===17&&!s.sfxPlayed[17]){playSFX("spell");s.sfxPlayed[17]=true;}
        }
      }
      const stageT=frame-s.stageEnter; // frames since current stage began
      // Fade-in for first 30 frames of scene
      if(s.fadeIn<1)s.fadeIn=Math.min(1,frame/30);

      // Sprite positions (constants)
      const koteX=300,koteY=320;
      const aldricX=500,aldricY=312;
      // Ground level for fallen staff (where the foreground grass starts visually)
      const groundY=348;
      const fallenX=(koteX+aldricX)/2-20; // midway between Kote and Aldric, a touch toward Kote
      // Staff physics by stage. Stage map (matches the line indices commented above INTRO):
      //   <5  : held vertical in Aldric's hand
      //   5   : torn loose by wind, ARCS DOWN to the ground and lands horizontal between them
      //   6   : at rest on the ground, lying horizontal
      //   7-9 : RISES from the ground in response to Kote's reach; floats mid-air with purple glow
      //   >=11: drifts to Kote's hand and rotates back upright as he takes it
      if(s.stage<5){
        s.staff.x=aldricX+34;s.staff.y=aldricY-12;s.staff.rot=0;s.staff.frozen=false;s.staff.attached="aldric";
      }else if(s.stage===5){
        // Fall to ground — quick arc from Aldric's hand DOWN to ground level. Rotation 0 → PI/2 (horizontal).
        const t=Math.min(stageT/70,1); // 70 frames = ~1.2s to land
        const sx=aldricX+34,sy=aldricY-12,ex=fallenX,ey=groundY,mx=(sx+ex)/2+10,my=sy-25;
        const u=1-t;s.staff.x=u*u*sx+2*u*t*mx+t*t*ex;s.staff.y=u*u*sy+2*u*t*my+t*t*ey;
        s.staff.rot=t*Math.PI/2;
        s.staff.attached="none";s.staff.frozen=false;
        // Wind particles trailing the staff — denser + faster than before so the gust reads as forceful.
        if(frame%2===0){
          for(let k=0;k<3;k++){
            s.windParticles.push({x:s.staff.x+(Math.random()-0.5)*16,y:s.staff.y+(Math.random()-0.5)*16,vx:-1.5-Math.random()*1.2,vy:-0.3-Math.random()*0.7,life:34,maxLife:34});
          }
        }
      }else if(s.stage===6){
        // At rest on the ground (Kote crouches in his sprite arm-raise; staff doesn't move).
        s.staff.x=fallenX;s.staff.y=groundY;s.staff.rot=Math.PI/2;s.staff.frozen=false;
      }else if(s.stage>=7&&s.stage<=16){
        // RISES off the ground in response to Kote's reach. Lifts from ground up to mid-air,
        // rotation eases back to upright (0). Once in position, holds with purple glow + bob.
        // Stays frozen through the entire reveal dialogue (stages 7-16) — staff drifts back to
        // Kote's hand only after Aldric tells him "Take the staff" (stage 17).
        const liftT=Math.min(stageT/45,1); // 45 frames lift (only matters at stage 7)
        const sx=fallenX,sy=groundY,ex=koteX+30,ey=koteY-60;
        // For stage > 7, the lift completed long ago. Pin to mid-air position with bob.
        if(s.stage>7){
          const bob=Math.sin(frame*0.06)*1.5;
          s.staff.x=ex;s.staff.y=ey+bob;s.staff.rot=0;
        }else{
          // Stage 7: animate the actual lift
          s.staff.x=sx+(ex-sx)*liftT;
          s.staff.y=sy+(ey-sy)*liftT-Math.sin(liftT*Math.PI)*22; // arc UP through mid-flight
          s.staff.rot=Math.PI/2*(1-liftT); // unrotate as it rises
          const bob=Math.sin(frame*0.06)*1.5;
          if(liftT>=1){s.staff.x=ex;s.staff.y=ey+bob;s.staff.rot=0;}
        }
        s.staff.frozen=true;
        // Spawn purple particles around the staff (denser during lift; trickle thereafter)
        const particleRate=liftT<1?2:3;
        if(frame%particleRate===0){s.particles.push({x:s.staff.x+(Math.random()-0.5)*16,y:s.staff.y+10+Math.random()*40,vx:(Math.random()-0.5)*0.6,vy:-0.5-Math.random()*0.7,col:"#aa7aff",size:1.5+Math.random()*1.5,life:50,maxLife:50});}
      }else if(s.stage>=17){
        // Drift to Kote's right hand
        const ex=koteX+20,ey=koteY-10;s.staff.x+=(ex-s.staff.x)*0.08;s.staff.y+=(ey-s.staff.y)*0.08;
        s.staff.rot+=(0-s.staff.rot)*0.1;s.staff.frozen=false;s.staff.attached="kote";
      }

      // Particle update
      s.particles=s.particles.filter(p=>{p.x+=p.vx;p.y+=p.vy;p.life--;return p.life>0;});
      s.windParticles=s.windParticles.filter(p=>{p.x+=p.vx;p.y+=p.vy;p.life--;return p.life>0;});

      // === DRAW ===
      // Dusk gradient
      const grad=ctx.createLinearGradient(0,0,0,GH);
      grad.addColorStop(0,"#1a1632");grad.addColorStop(0.4,"#2a1f3e");grad.addColorStop(0.75,"#4a3528");grad.addColorStop(1,"#1a1a14");
      ctx.fillStyle=grad;ctx.fillRect(0,0,GW,GH);
      // Stars (only in upper portion)
      s.stars.forEach(st=>{const a=st.bright*(0.6+0.4*Math.sin(frame*0.04+st.twinkle));
        ctx.fillStyle=`rgba(255,250,220,${a})`;ctx.fillRect(st.x,st.y,1.5,1.5);});
      // Moon
      ctx.fillStyle="rgba(240,230,200,0.85)";ctx.beginPath();ctx.arc(GW-110,75,22,0,Math.PI*2);ctx.fill();
      ctx.fillStyle="rgba(180,170,150,0.4)";ctx.beginPath();ctx.arc(GW-104,70,5,0,Math.PI*2);ctx.fill();
      // Distant treeline silhouette (back layer)
      ctx.fillStyle="#1a1422";
      for(let i=0;i<14;i++){const tx=i*60-10,ty=295,h=40+Math.sin(i*1.7)*15;
        ctx.beginPath();ctx.moveTo(tx,ty+h);ctx.lineTo(tx+24,ty-h*0.4);ctx.lineTo(tx+48,ty+h);ctx.closePath();ctx.fill();}
      // Mid treeline (slightly closer + darker)
      ctx.fillStyle="#0e0a16";
      for(let i=0;i<10;i++){const tx=i*84+20,ty=310,h=55+Math.sin(i*2.3)*20;
        ctx.beginPath();ctx.moveTo(tx,ty+h);ctx.lineTo(tx+32,ty-h*0.5);ctx.lineTo(tx+64,ty+h);ctx.closePath();ctx.fill();}
      // Hut (left side) — body + thatched roof + glowing window
      const hutX=70,hutY=275;
      ctx.fillStyle="#3a2818";ctx.fillRect(hutX,hutY,120,70); // body
      // Door
      ctx.fillStyle="#1a0e08";ctx.fillRect(hutX+50,hutY+30,20,40);
      // Window with warm glow
      const windowGlow=0.7+Math.sin(frame*0.03)*0.1;
      ctx.fillStyle=`rgba(255,200,80,${windowGlow})`;ctx.fillRect(hutX+18,hutY+22,18,18);
      ctx.fillStyle=`rgba(255,200,80,0.15)`;ctx.fillRect(hutX+10,hutY+14,34,34); // window halo
      // Cross-frame on window
      ctx.fillStyle="#3a2818";ctx.fillRect(hutX+18,hutY+30,18,2);ctx.fillRect(hutX+26,hutY+22,2,18);
      // Thatched roof (triangle)
      ctx.fillStyle="#6a4828";ctx.beginPath();ctx.moveTo(hutX-8,hutY);ctx.lineTo(hutX+60,hutY-46);ctx.lineTo(hutX+128,hutY);ctx.closePath();ctx.fill();
      // Roof shadow
      ctx.fillStyle="rgba(0,0,0,0.25)";ctx.beginPath();ctx.moveTo(hutX-8,hutY);ctx.lineTo(hutX+60,hutY-46);ctx.lineTo(hutX+44,hutY);ctx.closePath();ctx.fill();
      // Foreground grass
      ctx.fillStyle="#1a2818";ctx.fillRect(0,345,GW,GH-345);
      // Grass blades (decorative)
      ctx.fillStyle="#243a1c";
      for(let i=0;i<60;i++){const gx=(i*14+frame*0.05)%GW,gy=345+(i%3)*4;
        ctx.fillRect(gx,gy,1.5,5);}
      // Fairy lights (subtle floating particles in background — hints at fae presence)
      for(let i=0;i<8;i++){const fx=((i*97+frame*0.4)%GW),fy=220+Math.sin(frame*0.02+i)*15;
        const fa=0.3+Math.sin(frame*0.05+i*0.7)*0.2;
        ctx.fillStyle=`rgba(170,255,200,${fa})`;ctx.beginPath();ctx.arc(fx,fy,1.2,0,Math.PI*2);ctx.fill();}

      // === WIND INTENSITY ===
      // Ramps up during the gust beat (stage 5), holds, then decays. Stage 6 has a lingering breeze.
      // Used to push the characters left, sway their hat/robe, and draw fullscreen wind streaks.
      let windPush=0;
      if(s.stage===5){
        if(stageT<15)windPush=stageT/15;            // ramp up over first 15f (~0.25s)
        else if(stageT<55)windPush=1;               // hold for ~0.65s
        else if(stageT<80)windPush=1-(stageT-55)/25; // decay over ~0.4s
      }else if(s.stage===6){windPush=0.25;}         // lingering breeze while staff is on the ground
      // Fullscreen wind streaks during the gust — short pale horizontal lines drifting left.
      if(windPush>0.1){
        const streakSpeed=6+windPush*10;
        for(let i=0;i<18;i++){
          const sy=(i*37+11)%GH;
          const sx=((i*97-frame*streakSpeed*windPush)%(GW+60)+GW+60)%(GW+60)-30;
          ctx.fillStyle=`rgba(220,225,245,${0.12*windPush})`;
          ctx.fillRect(sx,sy,14+i%4*3,1);
        }
      }

      // === SPRITES ===
      // Helper to draw a character sprite. windFactor 0-1 pushes the body LEFT (wind blows from the
      // right, since the staff arcs that direction). Aldric gets pushed more than Kote — older + caught off guard.
      const drawCharacter=(x,y,skin,robe,hair,hatColor,isAldric,windFactor=0)=>{
        const swayX=windFactor*(isAldric?-3.5:-2);
        x=x+swayX;
        const bob=Math.sin(frame*0.045+(isAldric?0:Math.PI*0.3))*0.8;
        // Shadow (stays at original x — feet don't slide)
        ctx.fillStyle="rgba(0,0,0,0.35)";ctx.beginPath();ctx.ellipse(x-swayX+13,y+44,16,3,0,0,Math.PI*2);ctx.fill();
        // Robe (body)
        ctx.fillStyle=robe;ctx.fillRect(x,y+12+bob,26,32);
        // Robe shading on right side
        ctx.fillStyle="rgba(0,0,0,0.25)";ctx.fillRect(x+18,y+12+bob,8,32);
        // Belt
        ctx.fillStyle=C.gold;ctx.fillRect(x,y+30+bob,26,2);
        // Head
        ctx.fillStyle=skin;ctx.beginPath();ctx.arc(x+13,y+6+bob,10,0,Math.PI*2);ctx.fill();
        // Hair
        if(hair){ctx.fillStyle=hair;ctx.fillRect(x+3,y-3+bob,20,7);ctx.fillRect(x+3,y+2+bob,4,4);ctx.fillRect(x+19,y+2+bob,4,4);}
        // Hat (Aldric only)
        if(hatColor){
          ctx.fillStyle=hatColor;
          ctx.beginPath();ctx.moveTo(x-2,y-2+bob);ctx.lineTo(x+13,y-22+bob);ctx.lineTo(x+28,y-2+bob);ctx.closePath();ctx.fill();
          ctx.fillStyle="rgba(255,215,0,0.7)";ctx.fillRect(x-2,y-3+bob,30,3); // hat band
        }
        // Eyes — Aldric: subtle dark dots. Kote: scarlet (Mira's color, half-fae signature).
        // Outline removed per playtest — was reading as unnerving against the warm skin tone.
        if(isAldric){
          ctx.fillStyle="#1a1a1a";ctx.fillRect(x+8,y+6+bob,2,2);ctx.fillRect(x+15,y+6+bob,2,2);
        }else{
          ctx.fillStyle="#dd5577";ctx.fillRect(x+8,y+6+bob,2,2);ctx.fillRect(x+15,y+6+bob,2,2);
        }
        // Arm raised for Kote during stages 6+
        if(!isAldric&&s.stage>=6){
          ctx.fillStyle=skin;ctx.beginPath();ctx.arc(x+24,y+8+bob,3,0,Math.PI*2);ctx.fill(); // hand
          ctx.fillStyle=robe;ctx.fillRect(x+22,y+12+bob,4,8); // sleeve
        }
      };

      drawCharacter(koteX,koteY,C.pSkin,C.pRobe,C.pHair,null,false,windPush);
      drawCharacter(aldricX,aldricY,C.wSkin,C.wRobe,"#aaaaaa","#3a3060",true,windPush); // grey hair + purple hat

      // === STAFF ===
      // Rendered in a rotated/translated frame so the staff can lie horizontal on the ground (rot=PI/2)
      // or stand vertical (rot=0). All coords below are in staff-local space: origin = staff's grip point,
      // rod extends DOWN, crystal sits at top.
      const sx=s.staff.x,sy=s.staff.y;
      ctx.save();
      ctx.translate(sx,sy);
      ctx.rotate(s.staff.rot);
      // Staff glow when frozen — drawn in local space so it follows the rod orientation
      if(s.staff.frozen){
        const gR=18+Math.sin(frame*0.1)*3;
        const haloGrad=ctx.createRadialGradient(0,22,2,0,22,gR);
        haloGrad.addColorStop(0,"rgba(170,122,255,0.7)");
        haloGrad.addColorStop(1,"rgba(170,122,255,0)");
        ctx.fillStyle=haloGrad;ctx.beginPath();ctx.arc(0,22,gR,0,Math.PI*2);ctx.fill();
      }
      // Staff rod (3px wide, 52 tall)
      ctx.fillStyle="#8a6a3a";ctx.fillRect(-1.5,0,3,52);
      // Wood grain shading
      ctx.fillStyle="#6a4a2a";ctx.fillRect(0.5,0,1,52);
      // Crystal top
      ctx.fillStyle=s.staff.frozen?"#cc9aff":C.gold;
      ctx.beginPath();ctx.arc(0,-2,5,0,Math.PI*2);ctx.fill();
      ctx.fillStyle="rgba(255,255,255,0.6)";ctx.beginPath();ctx.arc(-1,-3,1.5,0,Math.PI*2);ctx.fill();
      ctx.restore();

      // Particles overlay
      s.particles.forEach(p=>{const a=p.life/p.maxLife;ctx.fillStyle=`rgba(170,122,255,${a*0.9})`;
        ctx.fillRect(p.x-p.size/2,p.y-p.size/2,p.size,p.size);});
      s.windParticles.forEach(p=>{const a=p.life/p.maxLife;ctx.fillStyle=`rgba(220,220,255,${a*0.5})`;
        ctx.fillRect(p.x,p.y,1.5,1.5);});

      // MIND L1 unlock gold flash on stage 8 (the banner line, immediately after the staff lifts)
      if(s.stage===8&&stageT<60){const ft=1-stageT/60;ctx.fillStyle=`rgba(255,215,0,${ft*0.25})`;ctx.fillRect(0,0,GW,GH);}

      // Fade-in overlay
      if(s.fadeIn<1){ctx.fillStyle=`rgba(0,0,0,${1-s.fadeIn})`;ctx.fillRect(0,0,GW,GH);}

      raf=requestAnimationFrame(loop);
    };
    loop();
    return()=>cancelAnimationFrame(raf);
  },[]);
  return(<div style={{width:GW,height:GH,position:"relative",overflow:"hidden",userSelect:"none"}}>
    <canvas ref={cvRef} width={GW} height={GH} style={{position:"absolute",inset:0}} />
    {/* Subtle skip button — dim, no border, top-right corner. Visible enough to find when wanted, soft enough not to dominate. */}
    <div onClick={onComplete} style={{position:"absolute",top:12,right:14,zIndex:25,color:"rgba(255,255,255,0.25)",fontSize:11,cursor:"pointer",padding:"3px 8px",fontStyle:"italic"}}
      onMouseEnter={e=>{e.target.style.color="rgba(255,255,255,0.55)";}}onMouseLeave={e=>{e.target.style.color="rgba(255,255,255,0.25)";}}
    >skip ▸</div>
    <TypeDlg lines={INTRO} onLineChange={(idx)=>{lineRef.current=idx;}} onComplete={onComplete} />
  </div>);
}

// === MAIN GAME ===
export default function Grassgallow(){
  const[phase,setPhase]=useState("title");
  // phases: title,intro,gameplay,courtyard_dlg,choice,duel,peaceful_dlg,exam,hall_intro,hall_explore,hall_room,ch1complete
  const canvasRef=useRef(null),keysRef=useRef({}),gameRef=useRef(null),animRef=useRef(null);
  const[hud,setHud]=useState({hp:20,maxHp:20,mana:15,maxMana:15,xp:0,xpToNext:50,level:1,hasBook:false,equipped:["mind_l1",null]});
  const[showInv,setShowInv]=useState(false);const[showRiddle,setShowRiddle]=useState(false);
  const[showPause,setShowPause]=useState(false);const[gameDlg,setGameDlg]=useState(null);
  const[showDeath,setShowDeath]=useState(false);const[showTreeRiddle,setShowTreeRiddle]=useState(false);
  const[fadeText,setFadeText]=useState(null);
  // Arena popup: { type: "ready" | "failed", element, wave } — drives the pre-rules + retry overlays.
  const[arenaPopup,setArenaPopup]=useState(null);
  const[invD,setInvD]=useState({consumables:[],quest:[{id:"staff_ticket"}]});
  const[weapon,setWeapon]=useState(WEAPONS.staff);
  const paused=showInv||showRiddle||showPause||gameDlg!==null||showDeath||showTreeRiddle||fadeText!==null||arenaPopup!==null;

  const mkP=(ov)=>({x:10*TILE,y:10*TILE,w:SP-4,h:SP-2,hp:20,maxHp:20,mana:15,maxMana:15,
    xp:0,xpToNext:50,level:1,facing:"down",moving:false,anim:0,invTimer:0,castTimer:0,meleeTimer:0,meleeSwing:0,
    spells:{mind:1},weapon:WEAPONS.staff,consumables:[],questItems:[{id:"staff_ticket"}],hasWizardHat:false,hasBook:false,
    canDodge:false,dodgeTimer:0,dodgeCooldown:0,dodgeDir:"down",faePulse:0,
    channeling:false,channelTick:0,shieldTimer:0,shieldDir:"down",
    unlockedSpells:["mind_l1"],equippedSpells:["mind_l1",null],
    // 10-slot equipment grid. Robe top/legs/boots start as farmer's clothes — Kote's only gear.
    // Hat slot fills when Wizard's Hat is found (cave). Amulet slot fills when Smedryk drops Firestone.
    equipment:{...DEFAULT_EQUIPMENT},
    ...ov});

  const initGame=useCallback((chapter=0)=>{
    CAVE=mkCave();
    const basePlayer=mkP();
    if(chapter>=1){// Skip to academy
      basePlayer.level=3;basePlayer.maxHp=35;basePlayer.hp=35;basePlayer.maxMana=30;basePlayer.mana=30;
      basePlayer.xpToNext=100;basePlayer.canDodge=true;basePlayer.hasWizardHat=true;basePlayer.hasBook=true;
      basePlayer.questItems=[{id:"staff_ticket"},{id:"wizard_hat"},{id:"book_of_knowledge"}];
      basePlayer.equipment.hat="wizard_hat";}
    gameRef.current={area:chapter>=1?"courtyard":"farm",map:chapter>=1?COURTYARD:FARM,player:basePlayer,cam:{x:0,y:0},
      enemies:[],stones:[],pickups:[],carrots:chapter>=1?[]:mkCarrots(),particles:[],notifs:[],tick:0,arrows:[],
      spellProjectiles:[],shields:[],burns:[],webs:[],mindBeams:[],fireWalls:[],
      shake:{frames:0,amount:0},lastInvTimer:0,
      arenaState:null, // {element, round, targets[], score, timer}
      caveBoulderOpen:false,caveState:{step:0,complete:false,hatTaken:false},
      inCave:false,inHut:false,inHall:null,savedPos:null,fairyRingTriggered:chapter>=1,transitioning:false,
      cinematicStage:null,bossBarrier:false,
      // Speedrun timer — accumulates active (non-paused) ms. Survives save/load.
      runActiveMs:0,lastFrameTime:Date.now(),
      caveFish:[{id:0,x:5*TILE,y:6*TILE,vx:0.5,caught:false},{id:1,x:9*TILE,y:6*TILE,vx:-0.4,caught:false}],
      forestEnemies:null,forestStones:null,forestPickups:null,farmCarrots:null,
      quests:{herbGiven:chapter>=1,ravenTalked:chapter>=1,faeTreeSeen:chapter>=1,
        chestSeen:false,banditsClear:chapter>=1,dodgeLearned:chapter>=1,treantKilled:chapter>=1,
        studentTalked:chapter>=1,bookObtained:chapter>=1,gargoylePassed:chapter>=1,
        duelChoice:null,examDone:false,examIntroDone:false,courtyardDlgDone:false,marcusTalked:false,
        waldusMet:false,waldusHatHint:false,waldusDepart:false,
        bossPending:false,smedrykDefeated:false,wicksworthRevealed:false,
        hallVisited:{mind:false,air:false,fire:false,water:false,earth:false},
        arenaWon:{mind:false,air:false,fire:false,water:false,earth:false}},
      fireflies:Array.from({length:20}).map(()=>({x:FIREFLY_C.x+(Math.random()-0.5)*120,y:FIREFLY_C.y+(Math.random()-0.5)*120,
        vx:(Math.random()-0.5)*0.5,vy:(Math.random()-0.5)*0.5,phase:Math.random()*Math.PI*2})),
      mazeRoom:0,inMaze:false,inGarden:false,inRiddleRoom:false,mazeSecret:0,
    };
    setWeapon(basePlayer.weapon);
    if(chapter>=1){basePlayer.x=2*TILE;basePlayer.y=7*TILE;basePlayer.facing="right";setPhase("gameplay");}else{setPhase("gameplay");}
  },[]);

  function addI(p,itemId){const def=ITEMS[itemId];if(def.type==="quest"){if(p.questItems.length<5){p.questItems.push({id:itemId});if(def.onPickup)def.onPickup(p);}return true;}
    const ex=p.consumables.find(c=>c.id===itemId);if(ex){ex.qty++;return true;}if(p.consumables.length<10){p.consumables.push({id:itemId,qty:1});return true;}return false;}
  function grantXP(g,amt){const p=g.player;const bonus=p.hasBook?Math.ceil(amt*0.1):0;p.xp+=amt+bonus;
    if(bonus>0)g.notifs.push({text:`+${bonus} bonus`,x:p.x,y:p.y-30,life:105,color:"#aa88cc"});}
  function doFade(g,text,cb){g.transitioning=true;setFadeText(text);setTimeout(()=>{cb();g.transitioning=false;setFadeText(null);},1200);}

  // Clear held movement keys after a transition. Without this, holding (say) 's' to walk south through
  // the hub's Water arch makes you bounce right back out of the new hallway because the key stays pressed.
  const clearMoveKeys=()=>{const k=keysRef.current;['w','W','a','A','s','S','d','D','ArrowUp','ArrowDown','ArrowLeft','ArrowRight'].forEach(key=>k[key]=false);};

  // Walk through an arch in the hub → land in the long elemental hallway (no spell unlock, just students + flavor)
  function enterHallway(g,element){
    g.savedPos={x:g.player.x,y:g.player.y,area:g.area};
    g.inHall=element;
    const map=mkHallway(element);g.map=map;g.area="hallway_"+element;
    g.enemies=[];g.arrows=[];g.spellProjectiles=[];g.shields=[];
    // Spawn 3 tiles in from the south door — gives ~96px of buffer before the south-door retrigger fires,
    // so if the player's held south key auto-repeats back on, they have time to release it before bouncing out.
    g.player.x=7*TILE;g.player.y=(map.rows-4)*TILE;g.player.facing="up";g.cam={x:0,y:0};
    clearMoveKeys();
  }
  // Push through the hallway's north door → training grounds. First visit fires proctor dlg + unlocks the spell.
  function enterTrainingGround(g,element){
    g.inHall=element;
    const map=mkTrainingGround(element);g.map=map;g.area="training_"+element;
    g.enemies=[];g.arrows=[];g.spellProjectiles=[];g.shields=[];
    // Same buffer rationale as enterHallway — spawn well clear of the south door.
    g.player.x=9*TILE;g.player.y=(map.rows-4)*TILE;g.player.facing="up";g.cam={x:0,y:0};
    clearMoveKeys();
    if(!g.quests.hallVisited[element]){
      g.quests.hallVisited[element]=true;
      const dlg=getHallDlg(element,g.quests.hallVisited);
      setGameDlg(dlg);
      // Spell unlock now fires from the dialogue's `unlocksSpell` marker (see gameDlg onLineChange),
      // so the player gets the unlock notification IN SYNC with the element's response line — not at
      // the end of dialogue, not silently on enter.
    }
  }

  useEffect(()=>{
    const dn=e=>{
      // Any keystroke gets a free shot at resuming a suspended AudioContext. Cheap no-op when audio is healthy.
      resumeAudio();
      // Esc has layered priority: close inventory first, then close pause, then open pause. P always toggles pause.
      if(e.key==="Escape"&&showInv){e.preventDefault();setShowInv(false);return;}
      if((e.key==="p"||e.key==="P"||e.key==="Escape")&&(phase==="gameplay"||phase==="hall_explore")){e.preventDefault();if(!gameDlg&&!showDeath&&!showTreeRiddle)setShowPause(p=>!p);return;}
      if((e.key==="m"||e.key==="M")&&!showTreeRiddle){e.preventDefault();toggleMute();return;}
      if((e.key==="i"||e.key==="I")&&!showTreeRiddle){e.preventDefault();if(!gameDlg&&!showDeath&&!showPause)setShowInv(p=>!p);return;}
      if(showTreeRiddle)return;
      keysRef.current[e.key]=true;if(["ArrowUp","ArrowDown","ArrowLeft","ArrowRight"," ","e","E","f","F","q","Q","Shift"].includes(e.key))e.preventDefault();};
    const up=e=>{keysRef.current[e.key]=false;};
    // Mouse → spell mapping: left click = Q (slot 1), right click = E (slot 0). Synthesize keydown/keyup
    // on the matching letter so the existing E/Q cast pipeline picks it up (channeling spells like water work too — hold the button).
    const mouseTarget=e=>(e.target&&e.target.tagName==="CANVAS");
    const mdn=e=>{if(!mouseTarget(e))return;
      if(e.button===0){e.preventDefault();keysRef.current["q"]=true;keysRef.current["Q"]=true;}
      else if(e.button===2){e.preventDefault();keysRef.current["e"]=true;keysRef.current["E"]=true;}};
    const mup=e=>{if(e.button===0){keysRef.current["q"]=false;keysRef.current["Q"]=false;}
      else if(e.button===2){keysRef.current["e"]=false;keysRef.current["E"]=false;}};
    const ctx=e=>{if(mouseTarget(e))e.preventDefault();}; // kill the browser context menu over the canvas
    window.addEventListener("keydown",dn);window.addEventListener("keyup",up);
    window.addEventListener("mousedown",mdn);window.addEventListener("mouseup",mup);window.addEventListener("contextmenu",ctx);
    return()=>{window.removeEventListener("keydown",dn);window.removeEventListener("keyup",up);
      window.removeEventListener("mousedown",mdn);window.removeEventListener("mouseup",mup);window.removeEventListener("contextmenu",ctx);};},[phase,gameDlg,showDeath,showPause,showTreeRiddle,showInv]);

  const useItem=useCallback(si=>{const g=gameRef.current;if(!g)return;const p=g.player;const it=p.consumables[si];if(!it)return;
    const def=ITEMS[it.id];if(!def?.effect)return;const msg=def.effect(p);if(it.qty>1)it.qty--;else p.consumables.splice(si,1);
    g.notifs.push({text:msg,x:p.x,y:p.y-16,life:135,color:"#88ff88"});setInvD({consumables:[...p.consumables],quest:[...p.questItems]});},[]);
  // equipSpell: clicking an equipped spell unequips it. Otherwise, if targetSlot is given (from mouse-button
  // routing: left click → 1/Q, right click → 0/E), put it in that slot. Falls back to first-empty if no slot specified.
  const equipSpell=useCallback((spellId,targetSlot)=>{const g=gameRef.current;if(!g)return;const p=g.player;
    const idx=p.equippedSpells.indexOf(spellId);
    if(idx>=0){p.equippedSpells[idx]=null;return;} // toggle off
    if(targetSlot===0||targetSlot===1){p.equippedSpells[targetSlot]=spellId;return;}
    if(!p.equippedSpells[0])p.equippedSpells[0]=spellId;
    else if(!p.equippedSpells[1])p.equippedSpells[1]=spellId;
    else p.equippedSpells[1]=spellId;
  },[]);
  // Reset Game: full hard reset — wipe save + intro-seen flag, kill all overlays/music, then drop
  // back into the intro cutscene from the title's perspective (a true "play it again" experience).
  const doReset=useCallback(()=>{
    setShowPause(false);setShowInv(false);setShowRiddle(false);setGameDlg(null);setShowDeath(false);setShowTreeRiddle(false);setFadeText(null);setArenaPopup(null);
    clearSave();try{localStorage.removeItem(INTRO_SEEN_KEY);}catch(e){}
    switchTrack(null);
    initGame(0);
    setPhase("intro");
  },[initGame]);
  // When inventory closes while a missing-spell popup is up, re-check whether the player equipped the right spell
  // and either advance them to Ready or keep showing the gate.
  useEffect(()=>{
    if(showInv)return; // only re-evaluate on CLOSE
    if(!arenaPopup||arenaPopup.type!=="missing_spell")return;
    const g=gameRef.current;if(!g?.arenaState)return;
    const req=ARENA_REQUIRED_SPELL[arenaPopup.element];
    if(req&&g.player.equippedSpells.includes(req)){
      // They equipped it — show the Ready popup.
      setArenaPopup({type:"ready",element:arenaPopup.element,wave:1,maxWave:g.arenaState.maxWave});
    }
    // Otherwise leave the missing_spell popup in place so they can try again.
  },[showInv,arenaPopup]);
  // Reusable wave-reset — called from both the failure popup and the top-right Reset button. Refills mana/HP, restarts the timer, respawns content.
  const resetArenaWave=useCallback(()=>{const g=gameRef.current;if(!g?.arenaState)return;const as=g.arenaState;
    as.timer=as.timers[as.wave-1];as.phase="running";as.pendingShots&&(as.pendingShots=[]);
    g.player.hp=g.player.maxHp;g.player.mana=g.player.maxMana;
    g.arrows=[];g.spellProjectiles=[];g.shields=[];
    if(as.element==="air"){as.score=0;spawnAirWave(as,as.wave);}
    if(as.element==="fire"){spawnFireWave(g,as.wave);}
    if(as.element==="earth"){as.blocked=0;}
    if(as.element==="water"){as.score=0;as.target=null;g.player.x=9*TILE;g.player.y=12*TILE;
      if(as.wave===2&&typeof spawnWaterWave2==="function")spawnWaterWave2(g);}
    if(as.element==="mind"){spawnMindWave(g,as.wave);}
    setArenaPopup(null);},[]);
  const doRespawn=useCallback(()=>{const g=gameRef.current;if(!g)return;const p=g.player;p.hp=p.maxHp;p.mana=p.maxMana;setShowDeath(false);
    if(g.inCave){g.inCave=false;g.area="forest";g.map=FOREST;p.x=g.savedPos?.x||2*TILE;p.y=g.savedPos?.y||20*TILE;g.enemies=g.forestEnemies||mkEnemies();}
    else if(g.inMaze||g.inRiddleRoom){g.inRiddleRoom=false;g.inMaze=true;g.mazeRoom=0;g.mazeSecret=0;const m=mkMazeMap(0);g.map=m;g.enemies=mkMazeEnemies(0);g.arrows=[];p.x=10*TILE;p.y=13*TILE;g.cam={x:0,y:0};}
    else if(g.area==="forest"){p.x=2*TILE;p.y=20*TILE;g.enemies=mkEnemies();g.stones=mkStones();g.pickups=mkPickups();g.arrows=[];}
    // Death inside an arena — keep them in the arena on their CURRENT wave, reset only that wave's
    // progress. Completed waves stay completed. Show the Ready popup so they explicitly start the wave.
    else if(g.arenaState&&g.area?.startsWith("arena_")){
      const as=g.arenaState;
      p.x=9*TILE;p.y=12*TILE;g.cam={x:0,y:0};
      g.enemies=[];g.arrows=[];g.spellProjectiles=[];g.shields=[];g.webs=[];
      as.timer=as.timers[as.wave-1];as.phase="ready";as.pendingShots&&(as.pendingShots=[]);
      if(as.element==="air"){as.score=0;spawnAirWave(as,as.wave);}
      if(as.element==="fire"){spawnFireWave(g,as.wave);}
      if(as.element==="earth"){as.blocked=0;}
      if(as.element==="water"){as.score=0;as.target=null;if(as.wave===2&&typeof spawnWaterWave2==="function")spawnWaterWave2(g);}
      if(as.element==="mind"){as.score=0;if(typeof spawnMindWave==="function")spawnMindWave(g,as.wave);}
      setArenaPopup({type:"ready",element:as.element,wave:as.wave,maxWave:as.maxWave});
    }
    else if(g.inHall){g.inHall=null;g.area="hall_hub";g.map=HALL_HUB;p.x=12*TILE;p.y=10*TILE;g.cam={x:0,y:0};}
    else{p.x=10*TILE;p.y=10*TILE;}
    // Boss fight respawn — fully reset Smedryk to phase 1 + clean the arena so each attempt is a fair fresh start.
    if(g.cinematicStage==="fight"){
      const smed=g.enemies?.find(e=>e.type==="smedryk");
      if(smed){const def=EDEFS.smedryk;smed.hp=def.hp;smed.maxHp=def.hp;smed.phase=1;smed.alive=true;
        smed.flashTimer=0;smed.staggerTimer=0;smed.cinderCD=0;smed.lastCinderCount=0;
        smed.x=smed.homeX;smed.y=smed.homeY;}
      g.enemies=g.enemies.filter(e=>e.type==="smedryk"); // wipe cinders
      g.arrows=[];g.fireWalls=[];g.spellProjectiles=[];g.shields=[];
      // Restore consumables snapshot taken when the fight started — undoes any potions used this attempt.
      if(g.bossInvSnapshot)p.consumables=g.bossInvSnapshot.map(c=>({...c}));
      setInvD({consumables:[...p.consumables],quest:[...p.questItems]});
    }},[]);

  // === SAVE/LOAD INTEGRATION ===
  // loadFromSave: reconstructs the game state from a localStorage snapshot. Strategy:
  //   1. initGame(0) to get a clean base structure with all the React-tracked refs.
  //   2. Overwrite scene flags + quests + player from save data.
  //   3. Reconstruct g.map from saved area name (the map is procedural, not saved).
  //   4. Respawn area-appropriate entities (enemies / stones / pickups).
  //   5. Resolve weaponKey string back to the WEAPONS[key] object reference.
  //   6. setPhase("gameplay") to leave the title screen.
  // Notes: arenaState/cinematicStage are deliberately NOT restored (mid-arena/mid-cinematic saves
  // would be fragile; we save BEFORE these and AFTER they resolve).
  const loadFromSave=useCallback((save)=>{
    // Validate the save aggressively — a corrupted/stale payload should never crash the bundle.
    // Required fields: version, player object with at least hp/maxHp/level + an equippedSpells array.
    // Anything missing → wipe the save and bounce the player back to the title with a clean slate.
    try{
      if(!save||typeof save!=="object"||!save.player||typeof save.player.hp!=="number"||!Array.isArray(save.player.equippedSpells)){
        console.warn("[grassgallow] save validation failed — clearing and returning to title");
        clearSave();return false;
      }
      if(save.version!==1){
        console.warn(`[grassgallow] save version ${save.version} unsupported (expected 1) — clearing`);
        clearSave();return false;
      }
    }catch(err){console.warn("[grassgallow] save load error",err);clearSave();return false;}
    initGame(0);
    const g=gameRef.current;if(!g)return false;
    const sp=save.player;
    // Wrap the actual restoration in try/catch — a bad map name or weapon key shouldn't strand the player.
    try{
    // Scene flags
    g.area=save.area;g.inHall=save.inHall;g.inCave=!!save.inCave;g.inHut=!!save.inHut;
    g.inMaze=!!save.inMaze;g.inRiddleRoom=!!save.inRiddleRoom;g.inGarden=!!save.inGarden;
    g.mazeRoom=save.mazeRoom||0;g.mazeSecret=save.mazeSecret||0;
    g.caveBoulderOpen=!!save.caveBoulderOpen;g.caveState=save.caveState||{step:0,complete:false,hatTaken:false};
    g.fairyRingTriggered=!!save.fairyRingTriggered;
    g.cinematicStage=null;g.bossBarrier=false;g.arenaState=null;
    g.runActiveMs=save.runActiveMs||0;g.lastFrameTime=Date.now();
    // Quests (merge over defaults so any newly-added flags get their fresh defaults)
    g.quests={...g.quests,...save.quests};
    // Player — copy every persisted field. Map weaponKey back to WEAPONS object ref.
    const p=g.player;
    p.x=sp.x;p.y=sp.y;p.facing=sp.facing||"down";
    p.hp=sp.hp;p.maxHp=sp.maxHp;p.mana=sp.mana;p.maxMana=sp.maxMana;
    p.xp=sp.xp;p.xpToNext=sp.xpToNext;p.level=sp.level;
    p.weapon=WEAPONS[sp.weaponKey]||WEAPONS.staff;
    p.consumables=sp.consumables||[];p.questItems=sp.questItems||[];
    p.hasWizardHat=!!sp.hasWizardHat;p.hasBook=!!sp.hasBook;p.canDodge=!!sp.canDodge;
    p.unlockedSpells=sp.unlockedSpells||["mind_l1"];p.equippedSpells=sp.equippedSpells||["mind_l1",null];
    // Equipment merges over defaults so newer-version saves don't drop unknown slots, and older saves
    // missing the equipment object still get the farmer's-clothes baseline.
    p.equipment={...DEFAULT_EQUIPMENT,...(sp.equipment||{})};
    setWeapon(p.weapon);
    // === Map reconstruction from area ===
    // Bounce out of any complex mid-scene state. Arenas/cinematics are NOT restorable; if the save
    // somehow ended up in one, drop the player at the nearest safe room instead.
    if(g.area?.startsWith("arena_")){
      const el=g.area.replace("arena_","");g.area="training_"+el;g.inHall=el;
      const m=mkTrainingGround(el);g.map=m;p.x=9*TILE;p.y=(m.rows-4)*TILE;
    }else if(g.area==="farm"&&g.inHut){g.map=HUT;}
    else if(g.area==="farm"){g.map=FARM;}
    else if(g.area==="forest"){g.map=FOREST;g.enemies=mkEnemies();g.stones=mkStones();g.pickups=mkPickups();}
    else if(g.area==="cave"){g.map=CAVE;g.inCave=true;}
    else if(g.area==="maze"){g.map=mkMazeMap(g.mazeRoom);g.inMaze=true;g.enemies=mkMazeEnemies(g.mazeRoom);}
    else if(g.area==="garden"){g.map=mkGardenMap();g.inGarden=true;}
    else if(g.area==="courtyard"){g.map=COURTYARD;}
    else if(g.area==="exam_hall"){g.map=EXAM_HALL;}
    else if(g.area==="hall_hub"){g.map=HALL_HUB;}
    else if(g.area?.startsWith("hallway_")){const el=g.area.slice(8);g.map=mkHallway(el);g.inHall=el;}
    else if(g.area?.startsWith("training_")){const el=g.area.slice(9);g.map=mkTrainingGround(el);g.inHall=el;}
    else{g.area="farm";g.map=FARM;p.x=10*TILE;p.y=10*TILE;}
    g.cam={x:0,y:0};
    // Refresh HUD immediately so the UI doesn't show stale 20/15 numbers before the first frame
    setHud({hp:p.hp,maxHp:p.maxHp,mana:p.mana,maxMana:p.maxMana,xp:p.xp,xpToNext:p.xpToNext,level:p.level,hasBook:p.hasBook,equipped:p.equippedSpells,area:g.area,arenaPhase:null});
    setPhase("gameplay");
    return true;
    }catch(err){
      // Restoration blew up partway through — clear the bad save, start fresh, bounce back to title.
      console.warn("[grassgallow] save restore failed",err);
      clearSave();setPhase("title");return false;
    }
  },[initGame]);

  // === SPELL CASTING ===
  function castSpell(g,slotIdx){
    const p=g.player;const spellId=p.equippedSpells[slotIdx];if(!spellId||p.castTimer>0)return;
    const dirs={up:{dx:0,dy:-1},down:{dx:0,dy:1},left:{dx:-1,dy:0},right:{dx:1,dy:0}};
    const d=dirs[p.facing]||{dx:0,dy:-1};
    if(spellId==="mind_l1"){return false;} // handled by existing E logic
    if(spellId==="air_l1"&&p.mana>=4){
      p.mana-=4;p.castTimer=20;playSFX("spell");
      g.spellProjectiles.push({x:p.x+p.w/2,y:p.y+p.h/2,vx:d.dx*5,vy:d.dy*5,type:"air",damage:1,life:80,stagger:true});return true;}
    if(spellId==="fire_l1"){
      // Amulet of Firestone: -20% fire mana cost. 5 → 4 with the amulet equipped.
      const fireCost=p.equipment?.amulet==="amulet_firestone"?4:5;
      if(p.mana<fireCost)return false;
      p.mana-=fireCost;p.castTimer=25;playSFX("spell");
      // Fan of 3 short projectiles
      const baseA=Math.atan2(d.dy,d.dx);
      for(let i=-1;i<=1;i++){const a=baseA+i*0.3;
        g.spellProjectiles.push({x:p.x+p.w/2,y:p.y+p.h/2,vx:Math.cos(a)*4,vy:Math.sin(a)*4,type:"fire",damage:3,life:20,burn:true});}return true;}
    if(spellId==="water_l1"&&p.mana>=1){
      p.channeling=true;p.channelTick=0;return true;}
    if(spellId==="earth_l1"&&p.mana>=5&&p.shieldTimer<=0){
      p.mana-=5;p.castTimer=15;p.shieldTimer=120;p.shieldDir=p.facing;playSFX("spell");
      // Shield carries its facing direction so we can reposition it each frame in front of the player as they move.
      g.shields.push({x:p.x+d.dx*TILE,y:p.y+d.dy*TILE,w:d.dx===0?TILE:12,h:d.dy===0?TILE:12,life:120,dir:p.facing});return true;}
    return false;}

  // Arena maps
  function mkArenaMap(element){
    const R=14,CC=18,m=Array.from({length:R},()=>Array(CC).fill(20));
    for(let x=0;x<CC;x++){m[0][x]=1;m[R-1][x]=1;}for(let y=0;y<R;y++){m[y][0]=1;m[y][CC-1]=1;}
    m[R-1][8]=3;m[R-1][9]=3; // exit
    if(element==="air"){
      // Waist-high barrier across the middle — projectiles fly over it (no projectile-tile collision), player can't cross.
      // Two gaps so the barrier reads as columns, not a wall.
      for(let x=1;x<CC-1;x++)m[8][x]=1;
    }
    if(element==="water"){
      // Entire interior is lava (tile 41). Generous safe platform at the south so the player can stage between target chases.
      for(let y=1;y<R-1;y++)for(let x=1;x<CC-1;x++)m[y][x]=41;
      // 4-wide x 2-deep entry platform centered on the south door (cols 7-10, rows 11-12).
      for(let c=7;c<=10;c++){m[11][c]=20;m[12][c]=20;}
    }
    if(element==="fire"){// Web barriers
      for(let y=3;y<=5;y++)m[y][6]=42;for(let y=7;y<=9;y++)m[y][12]=42;} // 42=web tile
    return{data:m,rows:R,cols:CC};}

  // Per-element wave spawners. Air: faster + more agile each wave. Fire: more webs/spiders + tougher each round.
  function spawnAirWave(as,w){
    const speedMul=1+(w-1)*0.7;const count=w<3?3:4;
    as.targets=Array.from({length:count}).map((_,i)=>({
      x:(3+i*3)*TILE,y:(2+(i%3))*TILE,
      vx:(1.2+Math.random()*1.0)*speedMul*(Math.random()<0.5?-1:1),
      vy:w>=3?(Math.random()-0.5)*1.5:0,
      hit:false,w:20,h:20}));
    as.score=0;as.needed=count;}
  function spawnFireWave(g,w){
    // Wave 1: 6 webs + 2 spiders (unchanged). Wave 2: 11 webs + 5 spiders (was 8 webs + 4 spiders).
    g.webs=w===1
      ?[{x:6*TILE,y:3*TILE,alive:true},{x:6*TILE,y:4*TILE,alive:true},{x:6*TILE,y:5*TILE,alive:true},
        {x:12*TILE,y:7*TILE,alive:true},{x:12*TILE,y:8*TILE,alive:true},{x:12*TILE,y:9*TILE,alive:true}]
      :[{x:5*TILE,y:2*TILE,alive:true},{x:5*TILE,y:3*TILE,alive:true},{x:5*TILE,y:4*TILE,alive:true},{x:5*TILE,y:5*TILE,alive:true},{x:5*TILE,y:6*TILE,alive:true},
        {x:13*TILE,y:5*TILE,alive:true},{x:13*TILE,y:6*TILE,alive:true},{x:13*TILE,y:7*TILE,alive:true},{x:13*TILE,y:8*TILE,alive:true},{x:13*TILE,y:9*TILE,alive:true},{x:9*TILE,y:10*TILE,alive:true}];
    const positions=w===1?[[8,4],[14,8]]:[[7,3],[10,5],[14,8],[12,9],[6,10]];
    g.enemies=positions.map(([col,row],i)=>({id:i,type:"spider",x:col*TILE,y:row*TILE,w:24,h:22,
      hp:3+(w-1),maxHp:3+(w-1),alive:true,dir:Math.random()*Math.PI*2,moveTimer:30,
      flashTimer:0,staggerTimer:0,chasing:false,homeX:col*TILE,homeY:row*TILE,aggroRange:120+w*30,shootTimer:0,slamTimer:0}));}

  // Water arena wave 2: carve 3 small safe islands out of the lava floor and place a wounded student on each.
  // Player must channel-heal each one (E near them) before they bleed out. Forces real use of the water spell.
  const WATER_ISLANDS=[[3,3],[14,3],[8,7]]; // [col,row] of top-left corner of each 2x2 island
  function spawnWaterWave2(g){
    // Carve islands — convert lava (41) to safe stone (20) in 2x2 patches.
    WATER_ISLANDS.forEach(([c,r])=>{for(let dy=0;dy<2;dy++)for(let dx=0;dx<2;dx++){if(g.map.data[r+dy]?.[c+dx]!==undefined)g.map.data[r+dy][c+dx]=20;}});
    // Place an ally at the center of each island. drainTimer ticks down by 1 every frame; on 0, hp drops 1 and the timer resets.
    // Tunables: hp:6 starting (gives ~9s buffer per ally before death at base drain), drainTimer:540 (-1 HP every 9s, was 5s).
    // Math: ally dies after 6 × 9s = 54s if untouched. 35s wave timer means even the last-saved ally has runway.
    g.arenaState.allies=WATER_ISLANDS.map(([c,r],i)=>({id:i,col:c+0,row:r+0,x:(c+0.5)*TILE,y:(r+0.5)*TILE,hp:6,maxHp:10,healed:false,drainTimer:540}));
    g.arenaState.score=0;g.arenaState.needed=3;g.arenaState.target=null;g.arenaState.targetLife=360;
  }

  // Earth arena cannon mounts — fewer, more spread out, so each one is a recognizable threat anchor.
  const ARENA_CANNONS={
    earth_left:  [[0*TILE,4*TILE,3,0],[0*TILE,10*TILE,3,0]],
    earth_right: [[17*TILE,4*TILE,-3,0],[17*TILE,10*TILE,-3,0]],
    earth_top:   [[5*TILE,0*TILE,0,3],[12*TILE,0*TILE,0,3]],
    earth_bottom:[[5*TILE,13*TILE,0,-3],[12*TILE,13*TILE,0,-3]],
  };
  // Telegraph duration in frames — ~1.7s of build-up so the player can see, identify, and shield-respond.
  const CANNON_TELEGRAPH=100;
  // Per-element wave timers (in frames; 60 = 1s). Resets between waves.
  const ARENA_WAVE_TIMERS={
    air:[900,660],           // wave 1 = 15s, wave 2 = 11s
    fire:[960,1200],         // wave 1 = 16s, wave 2 = 20s
    earth:[1500,2100,2700],  // wave 1: 25s, wave 2: 35s, wave 3: 45s (max-difficulty wave gets the longest window)
    water:[1800,2100],       // wave 1 = 30s whack-a-mole; wave 2 = 35s heal-the-allies (3 wounded students on islands)
    mind:[840,1680],         // 14s wave 1 (3 orbs), 28s wave 2 (5 orbs + 1 shadow rat patrolling)
  };
  // Mind arena: each wave has color-coded floating orbs and matching pads. The player carries one orb
  // at a time (Cast Mind Pull → attach, cast again or walk onto matching pad → drop/place). Orbs
  // dropped on a wrong-color pad bounce back to a random spawn point.
  const MIND_PAD_LAYOUTS={
    1:[{col:4,row:3,color:"red"},{col:9,row:3,color:"blue"},{col:14,row:3,color:"green"}],
    2:[{col:3,row:3,color:"red"},{col:7,row:3,color:"blue"},{col:11,row:3,color:"green"},{col:15,row:3,color:"yellow"},{col:9,row:7,color:"purple"}],
  };
  const MIND_ORB_COLORS={red:"#cc4444",blue:"#4488cc",green:"#44cc44",yellow:"#cccc44",purple:"#aa44cc"};
  function mindOrbSpawn(){return{x:(2+Math.random()*14)*TILE,y:(8+Math.random()*3)*TILE};}
  function spawnMindWave(g,w){
    const layout=MIND_PAD_LAYOUTS[w]||MIND_PAD_LAYOUTS[1];
    const as=g.arenaState;
    as.pads=layout.map(p=>({col:p.col,row:p.row,color:p.color,filled:false}));
    // Shuffle orbs so the player can't memorize a single path. One orb per color.
    const colors=[...layout.map(p=>p.color)].sort(()=>Math.random()-0.5);
    as.orbs=colors.map((color,i)=>{const sp=mindOrbSpawn();return{id:i,x:sp.x,y:sp.y,color,placed:false,carried:false};});
    as.needed=layout.length;as.score=0;as.carriedOrbId=null;
    // Wave 2+: a Shadow Rat patrols the arena to harass the player while they sort.
    g.enemies=[];
    if(w>=2){const def=EDEFS.shadow_rat;g.enemies.push({id:0,type:"shadow_rat",x:9*TILE,y:6*TILE,w:def.w,h:def.h,
      hp:def.hp,maxHp:def.hp,alive:true,dir:Math.random()*Math.PI*2,moveTimer:30,flashTimer:0,staggerTimer:0,
      chasing:true,homeX:9*TILE,homeY:6*TILE,aggroRange:600,shootTimer:0,slamTimer:0});}
  }
  function enterArena(g,element){
    g.savedPos={x:g.player.x,y:g.player.y,area:g.area,hall:g.inHall};
    const map=mkArenaMap(element);g.map=map;g.area="arena_"+element;g.inHall=null;
    g.player.x=9*TILE;g.player.y=12*TILE;g.player.facing="up";g.cam={x:0,y:0};g.arrows=[];g.spellProjectiles=[];g.shields=[];g.webs=[];
    // Defensive cleanup: carrots/stones/pickups belong to overworld scenes — make sure they don't
    // bleed into the arena render even if a future bug ever bypasses the area gate.
    g.carrots=[];g.stones=[];g.pickups=[];
    const timers=ARENA_WAVE_TIMERS[element]||[600];
    // Resume wave: if the player previously exited mid-run via the south door, pick up at the wave
    // they reached. Clamp to maxWave so a corrupt save can't push past the last wave.
    const rw=Math.min(Math.max(1,g.arenaResume?.[element]||1),timers.length);
    // `phase: "ready" | "running" | "failed" | "completing"` — gates the timer ticking and the popup overlays.
    if(element==="air"){
      g.arenaState={element,wave:rw,maxWave:timers.length,timer:timers[rw-1],timers,completing:0,phase:"ready",score:0,needed:3,targets:[]};
      spawnAirWave(g.arenaState,rw);}
    if(element==="water"){
      // Whack-a-mole (wave 1) → heal-the-allies (wave 2). Each wave initializes its own state.
      g.arenaState={element,wave:rw,maxWave:timers.length,timer:timers[rw-1],timers,completing:0,phase:"ready",
        score:0,needed:6,target:null,targetLife:360};
      if(rw===2)spawnWaterWave2(g);}
    if(element==="fire"){
      g.arenaState={element,wave:rw,maxWave:timers.length,timer:timers[rw-1],timers,completing:0,phase:"ready"};
      spawnFireWave(g,rw);}
    if(element==="earth"){
      // Cannon roster: wave 1 = left/right/top. Wave 2+ adds bottom. needed = 4 + (wave-1)*2.
      // arrowInterval shrinks 15 frames per wave (min 45f) — fastest cadence on wave 3.
      const cannons=[
        ...ARENA_CANNONS.earth_left.map(([x,y,vx,vy])=>({x,y,vx,vy,side:"left"})),
        ...ARENA_CANNONS.earth_right.map(([x,y,vx,vy])=>({x,y,vx,vy,side:"right"})),
        ...ARENA_CANNONS.earth_top.map(([x,y,vx,vy])=>({x,y,vx,vy,side:"top"})),
      ];
      if(rw>=2)cannons.push(...ARENA_CANNONS.earth_bottom.map(([x,y,vx,vy])=>({x,y,vx,vy,side:"bottom"})));
      g.arenaState={element,wave:rw,maxWave:timers.length,timer:timers[rw-1],timers,completing:0,phase:"ready",
        blocked:0,needed:4+(rw-1)*2,arrowInterval:Math.max(45,75-(rw-1)*15),cannons,pendingShots:[]};
      g.arrows=[];}
    if(element==="mind"){
      g.arenaState={element,wave:rw,maxWave:timers.length,timer:timers[rw-1],timers,completing:0,phase:"ready",score:0,needed:3,pads:[],orbs:[],carriedOrbId:null};
      spawnMindWave(g,rw);}
    // Spell-equipped check — if the player doesn't have the element's spell in either slot, show a "missing spell" gate first.
    const req=ARENA_REQUIRED_SPELL[element];
    if(req&&!g.player.equippedSpells.includes(req)){
      setArenaPopup({type:"missing_spell",element,requiredSpellName:SPELLS[req]?.name||req});
    }else{
      setArenaPopup({type:"ready",element,wave:1,maxWave:timers.length});
    }
    clearMoveKeys();
  }

  // === DEV TOOLS (gated on Vite's dev flag — tree-shaken out of production builds) ===
  // Exposes window.__dbg so the browser console / preview-eval can teleport, inspect quest state,
  // and fast-forward unlocks. Killed the multi-minute WASD-driving I had to do to verify hall transitions.
  useEffect(()=>{
    if(!import.meta.env.DEV)return;
    window.__dbg={
      get g(){return gameRef.current;},
      get p(){return gameRef.current?.player;},
      state(){const g=gameRef.current;if(!g)return null;const p=g.player;
        return{area:g.area,inHall:g.inHall,phase,
          player:{x:p.x,y:p.y,tx:Math.floor(p.x/TILE),ty:Math.floor(p.y/TILE),hp:p.hp,maxHp:p.maxHp,mana:p.mana,maxMana:p.maxMana,facing:p.facing,equipped:p.equippedSpells,unlocked:p.unlockedSpells},
          quests:g.quests};},
      tp(target,x,y){
        const g=gameRef.current;if(!g)return"no game";
        g.transitioning=false;g.enemies=[];g.arrows=[];g.spellProjectiles=[];g.shields=[];g.webs=[];g.arenaState=null;
        const named={farm:{area:"farm",map:FARM,x:10*TILE,y:10*TILE,inHut:false},
          hut:{area:"farm",map:HUT,x:3*TILE,y:3*TILE,inHut:true},
          forest:{area:"forest",map:FOREST,x:5*TILE,y:20*TILE,inHut:false},
          courtyard:{area:"courtyard",map:COURTYARD,x:5*TILE,y:7*TILE,inHut:false},
          exam_hall:{area:"exam_hall",map:EXAM_HALL,x:9*TILE,y:5*TILE,inHut:false},
          hub:{area:"hall_hub",map:HALL_HUB,x:12*TILE,y:10*TILE,inHut:false},
          hall_hub:{area:"hall_hub",map:HALL_HUB,x:12*TILE,y:10*TILE,inHut:false}};
        if(named[target]){const t=named[target];g.area=t.area;g.map=t.map;g.inHall=null;g.inHut=t.inHut;
          g.player.x=x??t.x;g.player.y=y??t.y;g.player.facing="down";g.cam={x:0,y:0};}
        else if(target.startsWith("hallway_"))enterHallway(g,target.slice(8));
        else if(target.startsWith("training_"))enterTrainingGround(g,target.slice(9));
        else if(target.startsWith("arena_"))enterArena(g,target.slice(6));
        else return`unknown: ${target}. try hub | courtyard | exam_hall | hallway_<el> | training_<el> | arena_<el> | farm | forest`;
        clearMoveKeys();
        return`→ ${target} @ (${g.player.x},${g.player.y})`;},
      unlockAll(){const g=gameRef.current;if(!g)return"no game";const p=g.player;
        // Skip boss-arc flags — flipping them mid-test would block the Smedryk cinematic chain. Use __dbg.armBoss() separately.
        const skip=new Set(["bossPending","wicksworthRevealed","smedrykDefeated"]);
        Object.keys(g.quests).forEach(k=>{if(typeof g.quests[k]==="boolean"&&!skip.has(k))g.quests[k]=true;});
        Object.keys(g.quests.hallVisited||{}).forEach(k=>g.quests.hallVisited[k]=true);
        g.quests.examDone=true;g.quests.duelChoice=g.quests.duelChoice||"peaceful";
        ["mind_l1","air_l1","fire_l1","water_l1","earth_l1"].forEach(s=>{if(!p.unlockedSpells.includes(s))p.unlockedSpells.push(s);});
        p.hp=p.maxHp;p.mana=p.maxMana;return"all quests + spells unlocked (boss flags preserved)";},
      // Arm the Smedryk fight directly — flips all arenaWon + bossPending so entering the hub fires the cinematic.
      armBoss(){const g=gameRef.current;if(!g)return"no game";
        Object.keys(g.quests.arenaWon).forEach(k=>g.quests.arenaWon[k]=true);
        g.quests.bossPending=true;g.quests.wicksworthRevealed=false;g.quests.smedrykDefeated=false;g.cinematicStage=null;
        return"boss armed — enter the hub to trigger the Wicksworth reveal";},
      equip(slot,spellId){const g=gameRef.current;if(!g)return;g.player.equippedSpells[slot]=spellId;return g.player.equippedSpells;},
      heal(){const g=gameRef.current;if(!g)return;g.player.hp=g.player.maxHp;g.player.mana=g.player.maxMana;return"full hp/mana";},
      audio(){return{audioReady,currentTrack,transportState:Tone.getTransport().state,bpm:Tone.getTransport().bpm.value,position:Tone.getTransport().position};},
      help(){return["__dbg.state() — area/player/quests","__dbg.tp(target,x?,y?) — teleport","__dbg.unlockAll() — clear chapter1 gates + spells (boss flags preserved)","__dbg.armBoss() — flip arenaWon flags + bossPending so the hub fires the Smedryk cinematic","__dbg.equip(slot,spellId)","__dbg.heal()","__dbg.audio() — current track + transport state","tp targets: hub, courtyard, exam_hall, hallway_<el>, training_<el>, arena_<el>, farm, hut, forest"];},
    };
    console.log("🛠 __dbg loaded — try __dbg.help()");
    return()=>{delete window.__dbg;};
  },[phase]);

  // === GAME LOOP ===
  useEffect(()=>{
    if(phase!=="gameplay"&&phase!=="duel"&&phase!=="hall_explore")return;
    const canvas=canvasRef.current;if(!canvas)return;const ctx=canvas.getContext("2d");
    function addPart(g,x,y,col,n){for(let i=0;i<n;i++)g.particles.push({x,y,vx:(Math.random()-0.5)*3,vy:(Math.random()-0.5)*3,color:col,size:2+Math.random()*2.5,life:20+Math.random()*14,maxLife:34});}
    function addN(g,t,x,y,col){g.notifs.push({text:t,x,y,life:165,color:col||C.gold});}

    const loop=()=>{
      const g=gameRef.current;if(!g)return;const keys=keysRef.current;const p=g.player;const map=g.map;
      const isCave=g.inCave,isHut=g.inHut,isMaze=g.inMaze||g.inRiddleRoom,isGarden=g.inGarden,isHall=!!g.inHall;
      const isInt=isCave||isHut||isHall;
      const isAcademy=g.area?.startsWith("hall")||g.area?.startsWith("training_")||g.area?.startsWith("arena_")||g.area==="courtyard"||g.area==="exam_hall";
      g.tick++;
      // Speedrun timer — accumulates real elapsed ms but ONLY while gameplay is unpaused (skips menus,
      // dialogues, death screen, fade transitions). Resilient to backgrounding (which may freeze the
      // animation frame but doesn't update lastFrameTime, so the gap on resume is small).
      {const nowMs=Date.now();const dt=nowMs-(g.lastFrameTime||nowMs);g.lastFrameTime=nowMs;
        if(!paused&&dt<2000)g.runActiveMs=(g.runActiveMs||0)+dt;}

      // Music — boss track takes priority during the Smedryk fight (cinematic stage "fight").
      // After victory, stage flips to "victory" and academy resumes for the closing dialogue.
      const wantTrack=g.cinematicStage==="fight"?"boss":isGarden||isAcademy?"academy":isMaze||isCave?"mysterious":g.area==="forest"?"adventure":"peaceful";
      switchTrack(wantTrack);
      // Ambient SFX disabled — the chirps/drips/chants were perceived as annoying repetitive "beeps"
      // rather than atmospheric texture. The synth tones don't read as natural ambient sounds.
      // Music tracks alone carry the area mood now.

      // Fairy pulse in maze
      if(isMaze&&!g.inRiddleRoom&&g.tick%444===0){const room=MAZE_ROOMS[g.mazeRoom];if(room&&p.facing===room.correct){p.faePulse=20;addPart(g,p.x+12,p.y+12,C.fae,8);}}

      if(!paused){
        // Movement
        if(p.dodgeTimer>0){p.dodgeTimer--;p.invTimer=2;const spd=7;const dirs={up:[0,-spd],down:[0,spd],left:[-spd,0],right:[spd,0]};
          const[ddx,ddy]=dirs[p.dodgeDir]||[0,0];safeM(map,p,p.x+ddx,p.y+ddy,isInt);if(p.dodgeTimer===0)p.moving=false;
        }else{let dx=0,dy=0;
          if(keys["ArrowLeft"]||keys["a"]){dx=-PSpeed;p.facing="left";}if(keys["ArrowRight"]||keys["d"]){dx=PSpeed;p.facing="right";}
          if(keys["ArrowUp"]||keys["w"]){dy=-PSpeed;p.facing="up";}if(keys["ArrowDown"]||keys["s"]){dy=PSpeed;p.facing="down";}
          if(dx&&dy){dx*=0.707;dy*=0.707;}p.moving=dx!==0||dy!==0;if(p.moving)p.anim+=0.15;safeM(map,p,p.x+dx,p.y+dy,isInt||isMaze||isGarden);}
        p.x=Math.max(0,Math.min((map.cols-1)*TILE,p.x));p.y=Math.max(0,Math.min((map.rows-1)*TILE,p.y));
        if(p.dodgeCooldown>0)p.dodgeCooldown--;
        if(keys["Shift"]&&p.canDodge&&p.dodgeCooldown<=0&&p.dodgeTimer<=0){p.dodgeDir=p.facing;p.dodgeTimer=8;p.dodgeCooldown=30;
          keys["Shift"]=false;keys["ArrowLeft"]=false;keys["ArrowRight"]=false;keys["ArrowUp"]=false;keys["ArrowDown"]=false;keys["a"]=false;keys["d"]=false;keys["w"]=false;keys["s"]=false;}
        if(p.faePulse>0)p.faePulse--;

        // MELEE (F)
        if((keys["f"]||keys["F"])&&p.meleeTimer<=0){
          p.meleeTimer=p.weapon.cooldown;p.meleeSwing=10;
          if(isCave){const cs=g.caveState;const rfD=Math.hypot(4*TILE-p.x,4*TILE-p.y);
            let bD=999;for(let y=2;y<=4;y++){const bd=Math.hypot((CAVE.cols-3)*TILE-p.x,y*TILE-p.y);if(bd<bD)bD=bd;}
            if(rfD<MR+10&&cs.step===0&&!cs.complete){cs.step=1;addN(g,"The bloom wilts...",p.x,p.y-20,"#cc4444");}
            else if(bD<MR+10&&cs.step===2&&!cs.complete){cs.step=3;cs.complete=true;for(let y=2;y<=4;y++)CAVE.data[y][CAVE.cols-3]=0;setGameDlg(HAT_DLG);}
          }else{
            let target=null,tD=MR;g.enemies.forEach(e=>{if(!e.alive)return;const d=Math.hypot(e.x-p.x,e.y-p.y);if(d<tD){tD=d;target=e;}});
            if(target){const missed=Math.random()<p.weapon.missChance;
              if(missed){addN(g,"MISS!",target.x,target.y-10,C.miss);playSFX("miss");}
              else{target.hp-=p.weapon.damage;target.staggerTimer=15;target.flashTimer=8;playSFX("hit");
                const a=Math.atan2(target.y-p.y,target.x-p.x);safeM(map,target,target.x+Math.cos(a)*18,target.y+Math.sin(a)*18,false);
                addN(g,`-${p.weapon.damage}`,target.x,target.y-10,"#ff8844");addPart(g,target.x+12,target.y+12,"#ffaa44",8);
                if(target.hp<=0){target.alive=false;const xpG=EDEFS[target.type].xp;grantXP(g,xpG);addN(g,`+${xpG} XP`,target.x,target.y);
                  addPart(g,target.x+12,target.y+12,"#ff8844",14);
                  // Duel win check — return to walkable courtyard so player walks east to the exam hall
                  if(phase==="duel"&&target.type==="student_duelist"){setGameDlg(DUEL_WIN);setTimeout(()=>setPhase("gameplay"),100);}
                  if(target.type==="bandit"){if(g.enemies.filter(e=>e.type==="bandit"&&e.alive).length===0&&!g.quests.banditsClear){g.quests.banditsClear=true;addN(g,"Bandits cleared!",p.x,p.y-30,C.gold);
                    g.pickups.push({id:"ic",x:BANDIT_CAMP.x,y:BANDIT_CAMP.y,collected:false,item:"iron_club_pickup"});}}
                  if(target.type==="treant"&&!g.quests.treantKilled){g.quests.treantKilled=true;addI(p,"treant_heart");setGameDlg(TREANT_VIC);}}}}
          }keys["f"]=false;keys["F"]=false;}
        if(p.meleeTimer>0)p.meleeTimer--;if(p.meleeSwing>0)p.meleeSwing--;

        // MIND SPELL — fires from whichever slot it's equipped to. The corresponding key (E for slot 0, Q for slot 1) triggers it.
        const mindSlot=p.equippedSpells.indexOf("mind_l1");
        const mindKeyPressed=mindSlot===0?(keys["e"]||keys["E"]):mindSlot===1?(keys["q"]||keys["Q"]):false;
        if(mindSlot>=0&&mindKeyPressed&&p.castTimer<=0&&p.mana>=3){
          let handled=false;
          if(g.area==="forest"&&!isCave){
            const travD=Math.hypot(NPC_TRAV.x-p.x,NPC_TRAV.y-p.y);
            if(travD<50&&!g.quests.herbGiven){const hasH=p.consumables.find(c=>c.id==="health_herb");
              if(hasH){if(hasH.qty>1)hasH.qty--;else p.consumables.splice(p.consumables.indexOf(hasH),1);g.quests.herbGiven=true;grantXP(g,30);setGameDlg(TRAVELER_THANKS);handled=true;}
              else{setGameDlg(TRAVELER_DLG);handled=true;}}
            if(!handled&&!g.caveBoulderOpen){const bD=Math.hypot(BOULDER.x-p.x,BOULDER.y-p.y);
              if(bD<130){g.caveBoulderOpen=true;p.mana-=3;p.castTimer=18;setGameDlg(BOULDER_DLG);handled=true;}}
          }
          if(!handled&&isCave){const cs=g.caveState;
            if(cs.step===1&&!cs.complete){g.caveFish.forEach(f=>{if(f.caught||handled)return;const d=Math.hypot(f.x-p.x,f.y-p.y);
              if(d<130){f.caught=true;handled=true;cs.step=2;p.mana-=3;p.castTimer=18;addN(g,"Silver rises...",f.x,f.y-10,"#88aacc");}});}
            if(!handled){addN(g,"Nothing to pull...",p.x,p.y-16,"#888");handled=true;}}
          // Mind arena — Catch & Carry. Cast Mind Pull to attach the nearest unplaced orb above
          // Kote's head; cast again to drop it. Walk over a matching-color pad while carrying to place.
          if(!handled&&g.area==="arena_mind"&&g.arenaState?.orbs){
            const as=g.arenaState;
            if(as.carriedOrbId!=null){
              // Drop the carried orb at player's feet (random offset so re-pickup isn't trivially instant).
              const carried=as.orbs.find(o=>o.id===as.carriedOrbId);
              if(carried){carried.carried=false;carried.x=p.x+(Math.random()-0.5)*12;carried.y=p.y+24;}
              as.carriedOrbId=null;p.mana-=3;p.castTimer=18;playSFX("mind");p.faePulse=20;handled=true;
            }else{
              // Pull the nearest unplaced, uncarried orb. Range slightly larger than normal TK so the arena reads well.
              let nearest=null,nD=180;
              as.orbs.forEach(o=>{if(o.placed||o.carried)return;const d=Math.hypot(o.x-p.x,o.y-p.y);if(d<nD){nD=d;nearest=o;}});
              if(nearest){
                nearest.carried=true;as.carriedOrbId=nearest.id;p.mana-=3;p.castTimer=18;playSFX("mind");p.faePulse=24;
                g.mindBeams.push({fx:p.x+p.w/2,fy:p.y+p.h/2,tx:nearest.x+12,ty:nearest.y+12,life:30,maxLife:30});
                addPart(g,nearest.x+12,nearest.y+12,MIND_ORB_COLORS[nearest.color]||C.mindPurple,10);
                handled=true;
              }else{addN(g,"No orbs in range...",p.x,p.y-16,"#888");handled=true;}
            }
          }
          if(!handled){// Normal TK
            let nr=null,nD=130;
            g.carrots.forEach(c=>{if(c.collected)return;const d=Math.hypot(c.x-p.x,c.y-p.y);if(d<nD){nD=d;nr={t:"c",r:c};}});
            (g.pickups||[]).forEach(pk=>{if(pk.collected)return;const d=Math.hypot(pk.x-p.x,pk.y-p.y);if(d<nD){nD=d;nr={t:"p",r:pk};}});
            g.stones.forEach(s=>{if(s.collected)return;const d=Math.hypot(s.x-p.x,s.y-p.y);if(d<nD){nD=d;nr={t:"s",r:s};}});
            if(!nr)g.enemies.forEach(e=>{if(!e.alive)return;const d=Math.hypot(e.x-p.x,e.y-p.y);if(d<nD){nD=d;nr={t:"e",r:e};}});
            if(nr){p.mana-=3;p.castTimer=18;playSFX("mind");p.faePulse=24;
              // Spawn a purple beam from Kote to the target — fades over ~30 frames.
              g.mindBeams.push({fx:p.x+p.w/2,fy:p.y+p.h/2,tx:nr.r.x+12,ty:nr.r.y+12,life:30,maxLife:30});
              addPart(g,nr.r.x+12,nr.r.y+12,C.mindPurple,12);
              if(nr.t==="c"){nr.r.collected=true;if(addI(p,"carrot"))addN(g,"+Carrot",nr.r.x,nr.r.y,"#e87830");playSFX("pickup");}
              else if(nr.t==="p"){nr.r.collected=true;
                if(nr.r.item==="iron_club_pickup"){p.weapon=WEAPONS.iron_club;setWeapon(WEAPONS.iron_club);if(p.equipment)p.equipment.mainHand="iron_club";addN(g,"Iron Club!",nr.r.x,nr.r.y,C.gold);playSFX("reward");}
                else{if(addI(p,nr.r.item))addN(g,`+${ITEMS[nr.r.item].name}`,nr.r.x,nr.r.y,"#88ff88");playSFX("pickup");}}
              else if(nr.t==="s"){nr.r.collected=true;grantXP(g,20);addN(g,"+20 XP",nr.r.x,nr.r.y);playSFX("pickup");}
              else{const e=nr.r;const def=EDEFS[e.type];
                if(def.weight==="heavy"){addN(g,"Too heavy...",e.x,e.y-10,"#888");p.mana+=3;}
                else{e.hp-=1;e.staggerTimer=25;e.flashTimer=8;const a=Math.atan2(e.y-p.y,e.x-p.x);safeM(map,e,e.x+Math.cos(a)*32,e.y+Math.sin(a)*32,false);
                  if(e.hp<=0){e.alive=false;grantXP(g,def.xp);addN(g,`+${def.xp} XP`,e.x,e.y);}}}}}
          // Clear the key Mind used (E or Q depending on which slot Mind sits in)
          if(mindSlot===0){keys["e"]=false;keys["E"]=false;}else{keys["q"]=false;keys["Q"]=false;}}
        if(p.castTimer>0)p.castTimer--;

        // Q key - cast spell slot 2 (don't clear key if channel started — keep raw hold state)
        if((keys["q"]||keys["Q"])&&p.castTimer<=0&&!p.channeling){
          const sp2=p.equippedSpells[1];
          if(sp2&&sp2!=="mind_l1")castSpell(g,1);
          if(!p.channeling){keys["q"]=false;keys["Q"]=false;}}
        // E also casts slot 1 non-mind spells if equipped (same channel-preserves-key rule)
        if(p.equippedSpells[0]&&p.equippedSpells[0]!=="mind_l1"&&(keys["e"]||keys["E"])&&p.castTimer<=0&&!p.channeling){
          castSpell(g,0);
          if(!p.channeling){keys["e"]=false;keys["E"]=false;}}

        // Water channeling
        if(p.channeling){
          const waterSlot=p.equippedSpells.indexOf("water_l1");
          if(waterSlot>=0&&(waterSlot===0?(keys["e"]||keys["E"]):(keys["q"]||keys["Q"]))){
            p.channelTick++;p.moving=false;
            if(p.channelTick%60===0&&p.mana>=1){
              // Water arena wave 2: heal the nearest hurt ally in range BEFORE healing self. This is the
              // whole point of the wave — the player must position next to wounded students and channel.
              let healedAlly=false;
              if(g.area==="arena_water"&&g.arenaState?.wave===2&&g.arenaState.allies){
                let nearest=null,nD=TILE*1.8;
                g.arenaState.allies.forEach(a=>{if(a.healed||a.hp>=a.maxHp)return;
                  const d=Math.hypot(a.x-p.x-p.w/2,a.y-p.y-p.h/2);if(d<nD){nD=d;nearest=a;}});
                if(nearest){
                  p.mana-=1;nearest.hp=Math.min(nearest.maxHp,nearest.hp+1);healedAlly=true;
                  addPart(g,nearest.x,nearest.y,"#88ffcc",4);addN(g,`${nearest.hp}/${nearest.maxHp}`,nearest.x,nearest.y-18,"#88ffcc");
                  if(nearest.hp>=nearest.maxHp){
                    nearest.healed=true;g.arenaState.score++;playSFX("reward");
                    for(let k=0;k<18;k++)addPart(g,nearest.x+(Math.random()-0.5)*16,nearest.y+(Math.random()-0.5)*16,"#aaffcc",2);
                    addN(g,"Saved!",nearest.x,nearest.y-26,C.gold);
                  }
                }
              }
              // Fallback: heal self (only if we didn't already use the tick on an ally + self is hurt)
              if(!healedAlly&&p.hp<p.maxHp){p.mana-=1;p.hp=Math.min(p.maxHp,p.hp+1);
                addPart(g,p.x+12,p.y+12,"#4a9acc",4);addN(g,"+1 HP",p.x,p.y-20,"#4a9acc");}
            }
          }else{p.channeling=false;p.channelTick=0;}}

        // Spell projectiles
        g.spellProjectiles=g.spellProjectiles.filter(sp=>{sp.x+=sp.vx;sp.y+=sp.vy;sp.life--;
          // Hit enemies
          for(const e of g.enemies){if(!e.alive)continue;const d=Math.hypot(sp.x-e.x-12,sp.y-e.y-12);
            if(d<20){e.hp-=sp.damage;e.flashTimer=8;playSFX("hit");
              if(sp.stagger)e.staggerTimer=30;
              // Burn: 30% chance per hit. If the target already has an active burn, refresh its timer instead
              // of stacking — prevents multiple parallel ticks from melting an enemy in one fire-fan volley.
              if(sp.burn&&Math.random()<0.3){
                const existing=g.burns.find(b=>b.target===e);
                if(existing){existing.timer=300;}
                else{g.burns.push({target:e,timer:300,dmgTick:0});}
              }
              addPart(g,e.x+12,e.y+12,sp.type==="fire"?"#ff6622":"#88ccff",6);addN(g,`-${sp.damage}`,e.x,e.y-10,"#ff8844");
              if(e.hp<=0){e.alive=false;grantXP(g,EDEFS[e.type].xp);addN(g,`+${EDEFS[e.type].xp} XP`,e.x,e.y);}
              return false;}}
          // Fire burns webs
          if(sp.type==="fire"&&g.webs){for(const w of g.webs){if(!w.alive)continue;
            if(Math.hypot(sp.x-w.x-16,sp.y-w.y-16)<20){w.alive=false;addPart(g,w.x+16,w.y+16,"#ff8844",8);
              if(g.arenaState?.element==="fire")g.arenaState.websCleared++;return false;}}}
          // Hit arena targets (air)
          if(g.arenaState?.element==="air"&&g.arenaState.targets){
            for(const t of g.arenaState.targets){if(t.hit)continue;
              if(Math.hypot(sp.x-t.x-10,sp.y-t.y-10)<20){t.hit=true;g.arenaState.score++;playSFX("pickup");return false;}}}
          return sp.life>0;});

        // Shields
        // Shields tick down + orbit the player based on his CURRENT facing — the shield rotates around Kote as he turns.
        g.shields=g.shields.filter(sh=>{sh.life--;
          sh.dir=p.facing;
          const dd={up:{dx:0,dy:-1},down:{dx:0,dy:1},left:{dx:-1,dy:0},right:{dx:1,dy:0}}[sh.dir]||{dx:0,dy:-1};
          // Re-derive width/height each frame — horizontal slab when facing up/down, vertical slab when facing left/right.
          sh.w=dd.dx===0?TILE:12;
          sh.h=dd.dy===0?TILE:12;
          sh.x=p.x+p.w/2+dd.dx*22-sh.w/2;
          sh.y=p.y+p.h/2+dd.dy*22-sh.h/2;
          return sh.life>0;});
        // Shield blocks arrows
        g.arrows=g.arrows.filter(ar=>{for(const sh of g.shields){
          if(ar.x>sh.x&&ar.x<sh.x+sh.w&&ar.y>sh.y&&ar.y<sh.y+sh.h){
            addPart(g,ar.x,ar.y,"#8a7a4a",4);if(g.arenaState?.element==="earth")g.arenaState.blocked++;return false;}}return true;});
        if(p.shieldTimer>0)p.shieldTimer--;

        // Burns
        g.burns=g.burns.filter(b=>{b.timer--;b.dmgTick++;
          if(b.dmgTick>=60&&b.target.alive){b.dmgTick=0;b.target.hp-=1;addPart(g,b.target.x+12,b.target.y+12,"#ff4400",3);
            if(b.target.hp<=0){b.target.alive=false;grantXP(g,EDEFS[b.target.type].xp);}}return b.timer>0&&b.target.alive;});

        // Arena updates
        if(g.arenaState){const as=g.arenaState;
          // Helper: finalize wave — either advance to next wave (with mana refill + reset timer) or kick off the fanfare countdown.
          const finishWave=(label,announceY)=>{
            if(as.wave>=as.maxWave){
              as.completing=120;as.phase="completing";playSFX("reward");
              addN(g,"ARENA MASTERED",p.x,announceY||p.y-30,C.gold);
              for(let i=0;i<30;i++)addPart(g,p.x+12+(Math.random()-0.5)*40,p.y+12+(Math.random()-0.5)*40,C.gold,1);
              g.quests.arenaWon[as.element]=true;
              // Mind arena: kill the Shadow Rat (and any other arena fauna) so it can't keep harassing you during the fanfare.
              if(as.element==="mind"){g.enemies=[];g.arrows=[];}
              const allWon=Object.values(g.quests.arenaWon).every(Boolean);
              if(allWon&&!g.quests.wicksworthRevealed)g.quests.bossPending=true;
              // Auto-save after arena win — but defer one frame so the React state for arenaWon is committed.
              // Save snapshot will land the player at training_<el> on reload (we don't restore mid-arena).
              setTimeout(()=>{const gNow=gameRef.current;if(!gNow)return;
                // Move them out of the arena context for the snapshot so load doesn't bounce
                const savedArea=gNow.area,savedHall=gNow.inHall;
                if(gNow.area?.startsWith("arena_")){const el=gNow.area.replace("arena_","");gNow.area="training_"+el;gNow.inHall=el;}
                saveGame(gNow);
                gNow.area=savedArea;gNow.inHall=savedHall;
              },300);
            }else{
              as.wave++;playSFX("levelup");
              as.timer=as.timers[as.wave-1]; // reset per-wave timer
              p.mana=p.maxMana;p.hp=Math.min(p.maxHp,p.hp+10); // refill mana, partial heal
              addN(g,label||`Wave ${as.wave}!`,p.x,announceY||p.y-20,C.gold);
              if(as.element==="air")spawnAirWave(as,as.wave);
              if(as.element==="fire")spawnFireWave(g,as.wave);
              if(as.element==="earth"){as.blocked=0;as.arrowInterval=Math.max(45,as.arrowInterval-15);as.needed+=2;as.pendingShots=[];
                // Wave 2 adds the bottom-wall cannons to the active pool — arrows can now come from any direction.
                if(as.wave===2)as.cannons.push(...ARENA_CANNONS.earth_bottom.map(([x,y,vx,vy])=>({x,y,vx,vy,side:"bottom"})));}
              if(as.element==="water"&&as.wave===2)spawnWaterWave2(g);
              if(as.element==="mind")spawnMindWave(g,as.wave);
              // Pause the action — show the Ready popup so the player explicitly chooses when to begin the next wave.
              // (Until they click Ready, phase isn't "running" so timers + entity logic are paused.)
              as.phase="ready";
              setArenaPopup({type:"ready",element:as.element,wave:as.wave,maxWave:as.maxWave});
            }
          };
          // Lifecycle gating: only tick the timer & game logic while "running". "ready"/"failed" wait on the React popup; "completing" runs the fanfare.
          if(as.completing>0){as.completing--;if(as.completing<=0)g.arenaState=null;}
          else if(as.phase==="running"){
            as.timer--;
            if(as.element==="air"){
              as.targets.forEach(t=>{if(t.hit)return;t.x+=t.vx;t.y+=t.vy||0;
                if(t.x<2*TILE||t.x>15*TILE)t.vx*=-1;
                if(t.y<2*TILE||t.y>9*TILE)t.vy*=-1;});
              if(as.score>=as.needed)finishWave();}
            if(as.element==="water"){
              const pCol=Math.floor((p.x+p.w/2)/TILE),pRow=Math.floor((p.y+p.h/2)/TILE);
              if(as.wave===1){
                // Whack-a-mole flow: spawn a target if there isn't one, tick its life, detect player on it.
                if(!as.target){
                  let candidates=[];
                  for(let r=1;r<g.map.rows-1;r++)for(let c=1;c<g.map.cols-1;c++){
                    if(g.map.data[r][c]!==41)continue; // only lava tiles
                    if(Math.hypot(c-pCol,r-pRow)<3)continue; // not too close to player
                    candidates.push([c,r]);
                  }
                  if(candidates.length){const[c,r]=candidates[Math.floor(Math.random()*candidates.length)];
                    as.target={col:c,row:r,life:as.targetLife};}
                }else{
                  as.target.life--;
                  if(as.target.col===pCol&&as.target.row===pRow){
                    as.score++;playSFX("pickup");
                    for(let k=0;k<14;k++)addPart(g,as.target.col*TILE+16+(Math.random()-0.5)*20,as.target.row*TILE+16+(Math.random()-0.5)*20,C.gold,1);
                    as.target=null;
                    if(as.score>=as.needed)finishWave();
                  }else if(as.target.life<=0){as.target=null;}
                }
              }
              if(as.wave===2&&as.allies){
                // Heal-the-wounded — each ally's HP drains. Channel-heal them (handled in the spell block).
                // If any ally dies, the wave fails. All allies fully healed → win.
                as.allies.forEach(a=>{if(a.healed)return;
                  a.drainTimer--;
                  if(a.drainTimer<=0){a.drainTimer=540;a.hp--;}
                  if(a.hp<=0){a.hp=0;
                    // Fail wave — student dies. Show the failure popup; the player can reset and try again.
                    if(as.phase==="running"){as.phase="failed";addN(g,`Lost ${["Cae","Vel","Bryn"][a.id]||"a student"}!`,a.x,a.y-30,C.miss);playSFX("damage");setArenaPopup({type:"failed",element:as.element,wave:as.wave,maxWave:as.maxWave,reason:"ally_lost"});}}
                });
                if(as.score>=as.needed)finishWave();
              }
              // Lava burn — wave 1: skip if on the active gold tile (the safe spot). Wave 2: always burns on lava.
              const pTile=g.map.data[pRow]?.[pCol];
              const onActive=as.wave===1&&as.target&&as.target.col===pCol&&as.target.row===pRow;
              // Lava damage: 2 HP every 46 frames (~0.77s) → ~2.6 HP/s. Was 2/30f (4 HP/s); -35% per request.
              if(pTile===41&&!onActive&&g.tick%46===0){p.hp-=2;addPart(g,p.x+12,p.y+p.h,"#ff4400",3);}
            }
            if(as.element==="fire"){
              const allWeb=g.webs.every(w=>!w.alive);const allSpider=g.enemies.every(e=>!e.alive);
              if(allWeb&&allSpider)finishWave();}
            if(as.element==="earth"){
              // Telegraph: at each spawn tick, pick a random cannon and schedule its shot CANNON_TELEGRAPH frames out (~1.7s of build-up).
              if(g.tick%as.arrowInterval===0&&as.cannons.length){
                const idx=Math.floor(Math.random()*as.cannons.length);
                as.pendingShots.push({cannonIdx:idx,ticks:CANNON_TELEGRAPH});}
              // Tick pending shots; when ticks hit 0, actually fire from the cannon mouth.
              as.pendingShots=as.pendingShots.filter(ps=>{ps.ticks--;
                if(ps.ticks<=0){const c=as.cannons[ps.cannonIdx];
                  // Spawn arrow just inside the wall (offset by the velocity direction so it's visibly leaving the cannon).
                  // life=220 frames at vx=3 → travels ~660px, plenty to cross the full 576px-wide arena even diagonally.
                  g.arrows.push({x:c.x+16+c.vx*4,y:c.y+16+c.vy*4,vx:c.vx,vy:c.vy,life:220,damage:1});
                  return false;}
                return true;});
              if(as.blocked>=as.needed)finishWave();}
            if(as.element==="mind"){
              // Carried orb follows above Kote's head. Detect overlap with pads.
              const carried=as.carriedOrbId!=null?as.orbs.find(o=>o.id===as.carriedOrbId):null;
              if(carried){carried.x=p.x+p.w/2-12;carried.y=p.y-18;}
              // Pad overlap — when standing within ~half a tile of a pad center while carrying a matching orb, place it.
              if(carried){
                for(const pd of as.pads){if(pd.filled)continue;
                  const px=pd.col*TILE+16,py=pd.row*TILE+16;
                  if(Math.hypot(p.x+p.w/2-px,p.y+p.h/2-py)<TILE*0.7){
                    if(pd.color===carried.color){
                      pd.filled=true;carried.placed=true;carried.carried=false;
                      carried.x=px-12;carried.y=py-12;as.carriedOrbId=null;as.score++;
                      playSFX("pickup");addN(g,`+1`,px,py-18,C.gold);
                      for(let k=0;k<10;k++)addPart(g,px,py,MIND_ORB_COLORS[pd.color],2);
                    }else{
                      // Wrong color — bounce orb back to a fresh spawn, keep wave going.
                      const sp=mindOrbSpawn();carried.x=sp.x;carried.y=sp.y;carried.carried=false;as.carriedOrbId=null;
                      addN(g,"Wrong pad!",px,py-18,C.miss);playSFX("miss");
                    }
                    break;
                  }
                }
              }
              if(as.score>=as.needed)finishWave();
            }
            // Wave fail — show retry popup, lock arena in "failed" until the player clicks Reset.
            if(as.timer<=0){addN(g,"Time's up!",p.x,p.y-20,C.miss);as.phase="failed";setArenaPopup({type:"failed",element:as.element,wave:as.wave,maxWave:as.maxWave});}
          }}

        // Arena exit back to training grounds (south door). Saves the current wave number so re-entry
        // resumes at the same wave — completed waves stay completed. The wave's progress within that
        // wave (score, etc.) is NOT saved; you start that wave fresh on re-entry.
        if(g.area?.startsWith("arena_")&&p.y>=(g.map.rows-1)*TILE-4){
          const el=g.area.replace("arena_","");
          if(g.arenaState){g.arenaResume=g.arenaResume||{};g.arenaResume[el]=g.arenaState.wave;}
          g.area="training_"+el;g.inHall=el;
          const hm=mkTrainingGround(el);g.map=hm;p.x=9*TILE;p.y=2*TILE+8;p.facing="down";g.cam={x:0,y:0};
          g.enemies=[];g.arrows=[];g.spellProjectiles=[];g.shields=[];g.webs=[];g.arenaState=null;clearMoveKeys();}

        // Hallway: Space talks to nearest student (positions match tile-50/51/52 markers in mkHallway)
        if(g.area?.startsWith("hallway_")&&keys[" "]){
          const studentPos=[[3,6],[10,11],[4,16]];
          const el=g.inHall;
          studentPos.forEach(([sc,sr],si)=>{
            const sD=Math.hypot(sc*TILE-p.x,sr*TILE-p.y);
            if(sD<TILE*1.5&&HALL_STUDENTS[el]?.[si]){setGameDlg(HALL_STUDENTS[el][si]);}});
          keys[" "]=false;}
        // Exam hall auto-trigger: approach Wicksworth → fire WICKSWORTH_APPROACH in the gameplay
        // dialogue overlay (no cut-away). When that dialogue closes, the gameDlg onComplete handler
        // promotes to the exam screen. Gated on examIntroDone so it only fires once.
        if(g.area==="exam_hall"&&!g.quests.examDone&&!g.quests.examIntroDone&&!gameDlg){
          const wD=Math.hypot(9*TILE-p.x,2*TILE-p.y);
          if(wD<TILE*2.2){g.quests.examIntroDone=true;setGameDlg(WICKSWORTH_APPROACH);}
        }
        if(keys[" "]){
          if(isCave){const tD=Math.hypot(3*TILE-p.x,9*TILE-p.y);if(tD<TILE*1.5)setShowRiddle(true);}
          // Wicksworth in the hub — skeptical chat (re-talkable until the boss arc fires)
          if(g.area==="hall_hub"&&!g.quests.wicksworthRevealed){
            const wD=Math.hypot(NPC_WICKSWORTH_HUB.x-p.x,NPC_WICKSWORTH_HUB.y-p.y);
            if(wD<TILE*1.7){setGameDlg(WICKSWORTH_SKEPTICAL);}
          }
          // Hut books — open nearest book within 1.5 tiles
          if(isHut){
            let nearest=null,nD=TILE*1.5;
            HUT_BOOKS.forEach(b=>{const d=Math.hypot(b.x*TILE+16-p.x-p.w/2,b.y*TILE+16-p.y-p.h/2);if(d<nD){nD=d;nearest=b;}});
            if(nearest)setGameDlg(nearest.content);
          }
          // Old Man Waldus — priority dialogue chain: first meeting → hat hint (if hat obtained, one-shot) → departure (if staff carried, one-shot) → rotating wisdom
          if(g.area==="farm"&&!isHut&&Math.hypot(NPC_WALDUS.x-p.x,NPC_WALDUS.y-p.y)<60){
            const hasStaff=p.questItems.some(q=>q.id==="staff_ticket");
            // Trigger order: hat hint > departure send-off > random wisdom line. WALDUS_FIRST is no
            // longer used. ANY talk marks waldusMet — that's the flag the "!" marker reads to hide.
            // Without this, players who triggered the gated dialogues (hat/staff) would never satisfy
            // waldusMet and the marker would ping forever.
            g.quests.waldusMet=true;
            if(p.hasWizardHat&&!g.quests.waldusHatHint){g.quests.waldusHatHint=true;setGameDlg(WALDUS_HAT_HINT);}
            else if(hasStaff&&!g.quests.waldusDepart){g.quests.waldusDepart=true;setGameDlg(WALDUS_DEPART);}
            else setGameDlg(WALDUS_LINES[Math.floor(Math.random()*WALDUS_LINES.length)]);
          }
          if(g.area==="forest"&&!isCave){
            if(!g.quests.ravenTalked&&Math.hypot(NPC_RAVEN.x-p.x,NPC_RAVEN.y-p.y)<60){g.quests.ravenTalked=true;setGameDlg(RAVEN_DLG);}
            if(!g.quests.faeTreeSeen&&Math.hypot(NPC_FAE.x-p.x,NPC_FAE.y-p.y)<60){g.quests.faeTreeSeen=true;setGameDlg(FAE_TREE_DLG);}
            if(!g.quests.chestSeen&&Math.hypot(LOCKED_CHEST.x-p.x,LOCKED_CHEST.y-p.y)<50){g.quests.chestSeen=true;setGameDlg(CHEST_DLG);}
            if(g.quests.banditsClear&&!g.quests.dodgeLearned&&Math.hypot(NPC_DODGE.x-p.x,NPC_DODGE.y-p.y)<60){g.quests.dodgeLearned=true;p.canDodge=true;setGameDlg(DODGE_DLG);}
            if(!g.quests.herbGiven&&Math.hypot(NPC_TRAV.x-p.x,NPC_TRAV.y-p.y)<50)setGameDlg(TRAVELER_DLG);}
          if(isMaze&&g.mazeRoom===2&&!g.quests.studentTalked){const sD=Math.hypot(10*TILE-p.x,8*TILE-p.y);if(sD<60){g.quests.studentTalked=true;setGameDlg(LOST_STUDENT_DLG);}}
          if(g.inRiddleRoom){const tD=Math.hypot(6*TILE-p.x,6*TILE-p.y);if(tD<TILE*2)setShowTreeRiddle(true);}
          keys[" "]=false;}

        // Pickups and triggers
        if(isCave&&g.caveState.complete&&!g.caveState.hatTaken){const hD=Math.hypot((CAVE.cols-2)*TILE-p.x,3*TILE-p.y);if(hD<TILE){g.caveState.hatTaken=true;addI(p,"wizard_hat");playSFX("reward");}}
        if(g.area==="forest"&&!g.fairyRingTriggered&&!isCave){const fD=Math.hypot(FRC.x-p.x,FRC.y-p.y);if(fD<TILE*1.5){g.fairyRingTriggered=true;setGameDlg(FAIRY_DLG);}}
        if(g.area==="forest"&&!isCave){const ffD=Math.hypot(FIREFLY_C.x-p.x,FIREFLY_C.y-p.y);if(ffD<60&&g.tick%20===0){if(p.hp<p.maxHp)p.hp=Math.min(p.maxHp,p.hp+1);if(p.mana<p.maxMana)p.mana=Math.min(p.maxMana,p.mana+1);}}

        // === TRANSITIONS ===
        if(g.area==="farm"&&!isHut){const dD=Math.hypot(10*TILE-p.x,5*TILE-p.y);
          if(dD<TILE&&(keys["ArrowUp"]||keys["w"])){g.savedPos={x:p.x,y:p.y};g.inHut=true;g.map=HUT;p.x=3*TILE;p.y=5*TILE;p.facing="up";g.cam={x:0,y:0};g.enemies=[];}}
        // Hut south door — require the player to actively press south, mirroring the farm→hut entry. Without the key gate,
        // the just-spawned player at y=(HUT.rows-2)*TILE immediately re-triggers and bounces back out.
        if(isHut&&Math.abs(p.x-3*TILE)<TILE&&p.y>=(HUT.rows-2)*TILE&&(keys["ArrowDown"]||keys["s"]||keys["S"])){
          g.inHut=false;g.map=FARM;p.x=10*TILE;p.y=6*TILE;p.facing="down";g.cam={x:0,y:0};g.carrots=g.farmCarrots||mkCarrots();clearMoveKeys();}
        if(g.area==="forest"&&g.caveBoulderOpen&&!isCave&&!isHut){const eD=Math.hypot(BOULDER.x+16-p.x-p.w/2,BOULDER.y+16-p.y-p.h/2);
          if(eD<TILE*0.8){g.savedPos={x:p.x,y:p.y};g.inCave=true;g.area="cave";g.map=CAVE;p.x=1*TILE;p.y=10*TILE;p.facing="up";g.cam={x:0,y:0};g.enemies=[];g.arrows=[];clearMoveKeys();}}
        // Cave south exit — spawn 2 tiles SOUTH of the boulder so the held key + spawn-near-boulder doesn't ping-pong the player back into the cave next frame.
        if(isCave&&Math.abs(p.x-1*TILE)<TILE&&Math.abs(p.y-(CAVE.rows-2)*TILE)<TILE&&(keys["ArrowDown"]||keys["s"]||keys["S"])){
          g.inCave=false;g.area="forest";g.map=FOREST;p.x=BOULDER.x;p.y=BOULDER.y+2*TILE;p.facing="down";g.cam={x:0,y:0};g.enemies=g.forestEnemies||mkEnemies();clearMoveKeys();}
        if(g.area==="farm"&&!isHut&&p.x>=(FARM.cols-1)*TILE-2&&!g.transitioning){
          // Major narrative threshold — Kote leaving home for the first time. Fade adds weight.
          g.farmCarrots=[...g.carrots];
          doFade(g,"Into the Entana Forest...",()=>{g.area="forest";g.map=FOREST;g.enemies=g.forestEnemies||mkEnemies();g.stones=g.forestStones||mkStones();g.pickups=g.forestPickups||mkPickups();g.carrots=[];p.x=2*TILE;p.y=20*TILE;p.facing="right";g.cam={x:0,y:0};});
        }
        if(g.area==="forest"&&!isCave&&p.x<=1){g.forestEnemies=[...g.enemies];g.forestStones=[...g.stones];g.forestPickups=[...g.pickups];g.area="farm";g.map=FARM;g.carrots=g.farmCarrots||mkCarrots();g.enemies=[];g.stones=[];g.pickups=[];p.x=(FARM.cols-2)*TILE;p.y=14*TILE;p.facing="left";g.cam={x:0,y:0};}
        if(g.area==="forest"&&!isCave&&p.x>=(FOREST.cols-1)*TILE-2){g.forestEnemies=[...g.enemies];g.forestStones=[...g.stones];g.forestPickups=[...g.pickups];
          g.inMaze=true;g.mazeRoom=0;g.mazeSecret=0;g.transitioning=false;g.area="maze";
          const mm=mkMazeMap(0);g.map=mm;g.enemies=mkMazeEnemies(0);g.arrows=[];p.x=10*TILE;p.y=13*TILE;p.facing="up";g.cam={x:0,y:0};}
        // Maze exits
        if((isMaze||g.inRiddleRoom)&&!g.transitioning){
          if(p.y<=TILE+4){mazeT(g,"up");}else if(p.y>=(map.rows-1)*TILE-4){mazeT(g,"down");}
          else if(p.x<=2){mazeT(g,"left");}else if(p.x>=(map.cols-1)*TILE-4){mazeT(g,"right");}}
        // Garden
        if(isGarden&&p.x<=2&&!g.transitioning){doFade(g,"Back into the maze...",()=>{g.inGarden=false;g.inMaze=true;g.area="maze";g.mazeRoom=5;
          const m=mkMazeMap(5);g.map=m;g.enemies=mkMazeEnemies(5);g.arrows=[];p.x=10*TILE;p.y=8*TILE;p.facing="left";g.cam={x:0,y:0};});}
        if(isGarden&&p.x>=(map.cols-2)*TILE&&!g.quests.gargoylePassed){g.quests.gargoylePassed=true;p.x-=TILE;setGameDlg(GARGOYLE_DLG);}
        if(isGarden&&g.quests.gargoylePassed&&p.x>=(map.cols-2)*TILE){
          g.inGarden=false;g.area="courtyard";g.map=COURTYARD;p.x=2*TILE;p.y=7*TILE;p.facing="right";g.cam={x:0,y:0};g.enemies=[];}
        // Courtyard proximity triggers (auto-fire, one-shot each)
        if(g.area==="courtyard"){
          if(!g.quests.courtyardDlgDone){
            const prD=Math.hypot(7*TILE-p.x,8*TILE-p.y);
            if(prD<TILE*1.7){g.quests.courtyardDlgDone=true;setGameDlg(PROCTOR_GREET);}}
          if(g.quests.courtyardDlgDone&&!g.quests.marcusTalked&&!g.quests.duelChoice){
            const mD=Math.hypot(13*TILE-p.x,9*TILE-p.y);
            if(mD<TILE*1.7){g.quests.marcusTalked=true;setGameDlg(MARCUS_CONFRONT);}}
          // East door → exam hall. Fade adds weight to the academy threshold.
          if(p.x>=(COURTYARD.cols-1)*TILE-4&&!g.transitioning){
            doFade(g,"Into the Exam Hall...",()=>{g.area="exam_hall";g.map=EXAM_HALL;p.x=2*TILE;p.y=5*TILE;p.facing="right";g.cam={x:0,y:0};g.enemies=[];g.arrows=[];clearMoveKeys();});
          }
        }
        // Exam hall transitions
        if(g.area==="exam_hall"){
          // West door → courtyard
          if(p.x<=2){g.area="courtyard";g.map=COURTYARD;p.x=(COURTYARD.cols-2)*TILE-4;p.y=7*TILE;p.facing="left";g.cam={x:0,y:0};g.enemies=[];g.arrows=[];clearMoveKeys();}
          // North door → hub (open both before and after exam, so player can travel back from hub)
          else if(p.y<=4&&p.x>=7*TILE&&p.x<=10*TILE&&g.quests.examDone){
            g.area="hall_hub";g.map=HALL_HUB;p.x=6*TILE;p.y=(HALL_HUB.rows-2)*TILE-4;p.facing="up";g.cam={x:0,y:0};g.enemies=[];g.arrows=[];clearMoveKeys();}
        }
        // Smedryk cinematic trigger — when player enters hub with all 5 arenas done, fire the Wicksworth reveal chain.
        if(g.area==="hall_hub"&&g.quests.bossPending&&!g.quests.wicksworthRevealed&&!g.cinematicStage&&!gameDlg){
          g.cinematicStage="wicks";clearMoveKeys();setGameDlg(WICKSWORTH_REVEAL);
        }
        // Hub → elemental hallways (arches branch out by direction). HARD blocked during the Smedryk fight —
        // gated on cinematicStage rather than a separate flag so the two can't drift out of sync.
        const bossLocked=g.cinematicStage==="fight";
        if(bossLocked&&g.area==="hall_hub"){
          // Player tried to walk into an arch/door during the fight — buzz them with a notification.
          const tryingToLeave=p.y<=4||p.y>=(map.rows-1)*TILE-4||p.x<=2||p.x>=(map.cols-1)*TILE-2;
          if(tryingToLeave&&g.tick%45===0)addN(g,"The barrier holds you in!",p.x,p.y-20,"#aa6acc");
        }
        if(g.area==="hall_hub"&&!bossLocked){
          if(p.y<=2&&p.x>=10*TILE&&p.x<=14*TILE){enterHallway(g,"mind");}
          else if(p.x>=(map.cols-1)*TILE-2&&p.y<10*TILE){enterHallway(g,"air");}
          else if(p.x>=(map.cols-1)*TILE-2&&p.y>=12*TILE){enterHallway(g,"fire");}
          else if(p.y>=(map.rows-1)*TILE-2&&p.x>=10*TILE&&p.x<=14*TILE){enterHallway(g,"water");}
          else if(p.x<=2&&p.y>=8*TILE&&p.y<=12*TILE){enterHallway(g,"earth");}
          // South-west door → back to exam hall
          else if(p.y>=(map.rows-1)*TILE-4&&p.x>=4*TILE&&p.x<=7*TILE){
            g.area="exam_hall";g.map=EXAM_HALL;p.x=8*TILE;p.y=2*TILE+8;p.facing="down";g.cam={x:0,y:0};g.enemies=[];g.arrows=[];g.inHall=null;clearMoveKeys();}
        }
        // Hallway ↔ hub / training — must read g.map (live), not the stale local `map` captured at frame start,
        // because an earlier transition this same frame (e.g. hub→hallway) already swapped g.map under us.
        if(g.area?.startsWith("hallway_")){
          const el=g.area.replace("hallway_","");
          if(p.y>=(g.map.rows-1)*TILE-4){
            // South door → hub (drop near matching arch so back-and-forth feels coherent)
            g.inHall=null;g.area="hall_hub";g.map=HALL_HUB;p.x=12*TILE;p.y=10*TILE;p.facing="down";g.cam={x:0,y:0};clearMoveKeys();
          }else if(p.y<=4){
            enterTrainingGround(g,el);
          }
        }
        // Training ↔ hallway / arena (same reason for g.map)
        if(g.area?.startsWith("training_")){
          const el=g.area.replace("training_","");
          if(p.y>=(g.map.rows-1)*TILE-4){
            // South door → hallway
            g.area="hallway_"+el;g.inHall=el;
            const hm=mkHallway(el);g.map=hm;p.x=7*TILE;p.y=2*TILE+8;p.facing="down";g.cam={x:0,y:0};g.enemies=[];g.arrows=[];g.spellProjectiles=[];g.shields=[];clearMoveKeys();
          }else if(p.y<=4&&p.x>=7*TILE&&p.x<=11*TILE){
            // North arch → arena
            enterArena(g,el);
          }
        }
      }

      // Always update — except mana regen, which is gated on !paused so opening the menu / dialogue
      // mid-boss-fight doesn't let the player passively refill their mana pool.
      if(!paused&&g.tick%40===0&&p.mana<p.maxMana)p.mana=Math.min(p.maxMana,p.mana+0.5);
      if(p.invTimer>0)p.invTimer--;
      if(g.mindBeams)g.mindBeams=g.mindBeams.filter(mb=>{mb.life--;return mb.life>0;});
      // Enemies
      if(!paused){
        g.enemies.forEach(e=>{if(!e.alive)return;if(e.staggerTimer>0){e.staggerTimer--;return;}if(e.flashTimer>0)e.flashTimer--;
          const d=EDEFS[e.type];const dist=Math.hypot(e.x-p.x,e.y-p.y);
          if(dist<(e.aggroRange||110)){e.chasing=true;const a=Math.atan2(p.y-e.y,p.x-e.x);
            if(!(d.ranged&&dist<70)){const nx=e.x+Math.cos(a)*d.speed,ny=e.y+Math.sin(a)*d.speed;if(pass(map,nx,ny,d.w,d.h)){e.x=nx;e.y=ny;}}
            if(d.ranged){e.shootTimer--;if(e.shootTimer<=0){e.shootTimer=d.shootCD;const aa=Math.atan2(p.y-e.y,p.x-e.x);g.arrows.push({x:e.x+d.w/2,y:e.y+d.h/2,vx:Math.cos(aa)*3,vy:Math.sin(aa)*3,life:80,damage:d.damage});}}
            if(d.boss&&dist<(d.slamR||80)){e.slamTimer--;if(e.slamTimer<=0){e.slamTimer=d.slamCD;if(p.invTimer<=0){p.hp-=d.damage;p.invTimer=40;playSFX("damage");
              const a2=Math.atan2(p.y-e.y,p.x-e.x);safeM(map,p,p.x+Math.cos(a2)*40,p.y+Math.sin(a2)*40,false);}}}
          }else{e.chasing=false;e.moveTimer--;if(e.moveTimer<=0){e.dir=Math.random()*Math.PI*2;e.moveTimer=50+Math.random()*70;}
            const nx=e.x+Math.cos(e.dir)*d.speed*0.35,ny=e.y+Math.sin(e.dir)*d.speed*0.35;if(pass(map,nx,ny,d.w,d.h)){e.x=nx;e.y=ny;}
            if(Math.hypot(e.x-e.homeX,e.y-e.homeY)>90)e.dir=Math.atan2(e.homeY-e.y,e.homeX-e.x);}
          if(!d.boss&&p.invTimer<=0&&dist<20){p.hp-=d.damage;p.invTimer=40;playSFX("damage");const a=Math.atan2(p.y-e.y,p.x-e.x);safeM(map,p,p.x+Math.cos(a)*20,p.y+Math.sin(a)*20,false);}
          // Smedryk phase 2 — under 50% HP, periodically summon cinder spawns to harass the player.
          if(e.type==="smedryk"){
            // Ember aura — Phase 2+ engulfs Smedryk in flame; standing too close burns the player.
            // Forces the player to switch to ranged spells (Air Bolt) instead of melee/Fire fan.
            if(e.phase>=2){
              const auraR=e.phase>=3?95:72;
              const auraDmg=e.phase>=3?3:2;
              const auraTick=e.phase>=3?24:30;
              const pDist=Math.hypot(e.x+d.w/2-(p.x+p.w/2),e.y+d.h/2-(p.y+p.h/2));
              if(pDist<auraR&&p.invTimer<=0&&g.tick%auraTick===0){
                p.hp-=auraDmg;p.invTimer=20;
                for(let k=0;k<5;k++)addPart(g,p.x+12,p.y+12,"#ff6622",2);
                addN(g,`-${auraDmg}`,p.x,p.y-12,"#ff4400");
              }
            }
            if(e.phase===1&&e.hp<=e.maxHp/2){e.phase=2;
              addN(g,"Smedryk roars!",e.x,e.y-20,"#ff4400");
              for(let k=0;k<20;k++)addPart(g,e.x+d.w/2,e.y+d.h/2,"#ff6622",2);
              g.shake={frames:18,amount:9};
              setTimeout(()=>addN(g,"Wicksworth: \"Push him, Kote — I have her at the south stair!\"",p.x,p.y-40,"#ffaa44"),400);
            }
            if(e.phase<3&&e.hp<=e.maxHp*0.23){
              e.phase=3;e.fireWallCD=60;
              addN(g,"\"BURN WITH ME, HALF-BLOOD!\"",e.x,e.y-26,"#ff2200");
              for(let k=0;k<40;k++)addPart(g,e.x+d.w/2+(Math.random()-0.5)*20,e.y+d.h/2+(Math.random()-0.5)*30,"#ff4422",3);
              playSFX("damage");
              g.shake={frames:24,amount:13}; // bigger shake for enrage
              setTimeout(()=>addN(g,"Wicksworth: \"He's cornered — FINISH HIM!\"",p.x,p.y-40,"#ffaa44"),500);
            }
            // Cinder behaviour — cap at 5 alive, with a 35-frame cooldown that ONLY starts after the player has
            // wiped out all 5. He can keep replacing fallen cinders up to the cap, but once cleared he must wait.
            const cinderCount=g.enemies.filter(en=>en.type==="cinder_spawn"&&en.alive).length;
            if((e.lastCinderCount||0)>0&&cinderCount===0)e.cinderCD=35; // all just destroyed → start the breather
            e.lastCinderCount=cinderCount;
            if(e.cinderCD>0)e.cinderCD--;
            const canSpawnCinder=cinderCount<5&&e.cinderCD<=0;
            const spawnCinder=()=>{
              const cd=EDEFS.cinder_spawn;const sa=Math.random()*Math.PI*2;
              g.enemies.push({id:g.enemies.length,type:"cinder_spawn",x:e.x+Math.cos(sa)*40,y:e.y+Math.sin(sa)*40,w:cd.w,h:cd.h,
                hp:cd.hp,maxHp:cd.hp,alive:true,dir:0,moveTimer:30,flashTimer:0,staggerTimer:0,chasing:true,
                homeX:e.x,homeY:e.y,aggroRange:400,shootTimer:0,slamTimer:0});
            };
            // Phase 2 — spawn every 180 frames (3s)
            if(e.phase===2&&g.tick%180===0&&canSpawnCinder)spawnCinder();
            // Phase 3 — spawn more often (120 frames)
            if(e.phase===3&&g.tick%120===0&&canSpawnCinder)spawnCinder();
            // Fire wall scheduling — spawns a fresh wall every ~120 frames (2s). Wall has its own telegraph + active lifecycle.
            if(e.phase===3){
              e.fireWallCD--;
              if(e.fireWallCD<=0){e.fireWallCD=130;
                // Random orientation: horizontal (full-width row) or vertical (full-height column).
                // Position picked from the interior of the hub (avoid walls).
                if(!g.fireWalls)g.fireWalls=[];
                const horiz=Math.random()<0.5;
                const pos=horiz?(2+Math.floor(Math.random()*(HALL_HUB.rows-4))):(2+Math.floor(Math.random()*(HALL_HUB.cols-4)));
                g.fireWalls.push({horiz,pos,telegraph:30,active:0});
                playSFX("hit");
              }
            }
          }});
        // Fire-wall lifecycle — telegraph counts down to 0, then ACTIVE for 10 frames (damages on overlap), then removed.
        if(g.fireWalls&&g.fireWalls.length){
          g.fireWalls=g.fireWalls.filter(fw=>{
            if(fw.telegraph>0){fw.telegraph--;if(fw.telegraph<=0)fw.active=60;} // 1-second searing wall — player must commit to one side
            else if(fw.active>0){
              if(fw.active===60)g.shake={frames:14,amount:9}; // quick punch when wall ignites
              fw.active--;
              // Damage check: is player intersecting the wall this frame?
              if(p.invTimer<=0){const inWall=fw.horiz?
                (p.y+p.h>=fw.pos*TILE&&p.y<=(fw.pos+1)*TILE):
                (p.x+p.w>=fw.pos*TILE&&p.x<=(fw.pos+1)*TILE);
                if(inWall){p.hp-=8;p.invTimer=40;playSFX("damage");
                  for(let k=0;k<10;k++)addPart(g,p.x+12,p.y+12,"#ff4400",3);
                }
              }
              if(fw.active<=0)return false;
            }
            return true;
          });
        }
        // Smedryk death → fire victory cinematic, set stage so onComplete advances to ch1complete
        if(g.cinematicStage==="fight"){const smed=g.enemies.find(e=>e.type==="smedryk");
          if(smed&&!smed.alive){
            g.cinematicStage="victory";g.bossBarrier=false;
            // Clear remaining cinders + any in-flight fire walls so the battle field is quiet for the dialogue
            g.enemies=g.enemies.filter(e=>e.type==="smedryk");g.arrows=[];g.fireWalls=[];
            for(let k=0;k<40;k++)addPart(g,smed.x+19,smed.y+23,"#ff3300",2);
            playSFX("reward");setTimeout(()=>setGameDlg(SMEDRYK_VICTORY),300);
            // Loot drop: Amulet of Firestone — auto-equips since the amulet slot was empty before.
            if(p.equipment&&!p.equipment.amulet){
              p.equipment.amulet="amulet_firestone";
              g.notifs.push({text:"✦ Amulet of Cinders acquired ✦",x:p.x,y:p.y-40,life:300,color:C.gold});
              g.notifs.push({text:"Fire spells cost 20% less mana",x:p.x,y:p.y-22,life:300,color:"#ff8844"});
            }
            // Auto-save the Book 1 completion. cinematicStage is nulled out by saveGame's snapshot rules,
            // so a load drops the player back in the hub post-fight with the smedrykDefeated flag set.
            g.quests.smedrykDefeated=true;
            saveGame(g);
          }}
        g.arrows=g.arrows.filter(ar=>{ar.x+=ar.vx;ar.y+=ar.vy;ar.life--;if(p.invTimer<=0&&Math.hypot(ar.x-p.x-p.w/2,ar.y-p.y-p.h/2)<16){p.hp-=ar.damage;p.invTimer=30;playSFX("damage");return false;}return ar.life>0;});
        if(isCave)g.caveFish.forEach(f=>{if(f.caught)return;f.x+=f.vx;if(f.x<3*TILE||f.x>12*TILE)f.vx*=-1;});
        if(g.area==="forest"&&!isCave)g.fireflies.forEach(f=>{f.x+=f.vx;f.y+=f.vy;f.phase+=0.03;if(Math.abs(f.x-FIREFLY_C.x)>70)f.vx*=-1;if(Math.abs(f.y-FIREFLY_C.y)>70)f.vy*=-1;});
      }

      if(p.xp>=p.xpToNext){p.xp-=p.xpToNext;p.level++;p.xpToNext=Math.floor(p.xpToNext*1.5);p.maxHp+=5;p.hp=p.maxHp;p.maxMana+=5;p.mana=p.maxMana;addN(g,`LEVEL UP! Lv.${p.level}`,p.x,p.y-20);playSFX("levelup");}
      if(p.hp<=0&&!showDeath){p.hp=0;setShowDeath(true);playSFX("death");}

      g.particles=g.particles.filter(pt=>{pt.x+=pt.vx;pt.y+=pt.vy;pt.life--;return pt.life>0;});
      g.notifs=g.notifs.filter(n=>{n.y-=0.4;n.life--;return n.life>0;});
      const tCx=p.x-GW/2,tCy=p.y-VH/2;g.cam.x+=(tCx-g.cam.x)*0.1;g.cam.y+=(tCy-g.cam.y)*0.1;
      const mw=map.cols*TILE,mh=map.rows*TILE;
      if(mw<=GW)g.cam.x=(mw-GW)/2;else g.cam.x=Math.max(0,Math.min(mw-GW,g.cam.x));
      if(mh<=VH)g.cam.y=(mh-VH)/2;else g.cam.y=Math.max(0,Math.min(mh-VH,g.cam.y));

      // === RENDER ===
      // Camera shake — add a random pixel jitter to the rendering offset for `shake.frames` frames.
      // Triggered on damage, boss roar, fire wall fire, etc.
      let shakeX=0,shakeY=0;
      if(g.shake&&g.shake.frames>0){
        const t=g.shake.frames/Math.max(1,g.shake.amount); // decay envelope
        shakeX=(Math.random()-0.5)*g.shake.amount*t*0.7;
        shakeY=(Math.random()-0.5)*g.shake.amount*t*0.7;
        g.shake.frames--;
      }
      // Rising-edge detection on invTimer → trigger a tiny camera kick on damage. No flash.
      if(p.invTimer>0&&(g.lastInvTimer||0)===0){
        g.shake={frames:Math.max(g.shake?.frames||0,5),amount:Math.max(g.shake?.amount||0,2)};
        // Mind arena: getting hit shakes the carried orb loose. Drops at player's feet, no re-pickup-spawn,
        // so the Shadow Rat actively disrupts a sorting run rather than just chipping HP.
        if(g.area==="arena_mind"&&g.arenaState?.carriedOrbId!=null){
          const carried=g.arenaState.orbs.find(o=>o.id===g.arenaState.carriedOrbId);
          if(carried){carried.carried=false;carried.x=p.x+(Math.random()-0.5)*16;carried.y=p.y+24;}
          g.arenaState.carriedOrbId=null;
          addN(g,"Orb dropped!",p.x,p.y-20,C.miss);
        }
      }
      g.lastInvTimer=p.invTimer;
      const cx=g.cam.x+shakeX,cy=g.cam.y+shakeY;
      const sc=Math.max(0,Math.floor(cx/TILE)-1),ec=Math.min(map.cols,Math.ceil((cx+GW)/TILE)+1);
      const sr=Math.max(0,Math.floor(cy/TILE)-1),er=Math.min(map.rows,Math.ceil((cy+VH)/TILE)+1);

      // Background
      const bgCol=isHut?"#1a1a1a":isCave?C.cvBg:isHall?"#1a1a2a":isAcademy?"#2a2a3a":isGarden?"#1a4a12":isMaze?"#0a1a0a":"#1a3a12";
      ctx.fillStyle=bgCol;ctx.fillRect(0,0,GW,GH);

      // Tile rendering
      for(let r=sr;r<er;r++)for(let c=sc;c<ec;c++){
        const tx=c*TILE-cx,ty=r*TILE-cy,t=map.data[r]?.[c]??1;
        // Generic tile rendering
        if(t===0){ctx.fillStyle=(r+c)%3===0?C.g2:(r+c)%3===1?C.g1:C.g3;ctx.fillRect(tx,ty,TILE,TILE);}
        else if(t===1){
          if(isMaze||isGarden||g.inRiddleRoom){ctx.fillStyle=C.hedge;ctx.fillRect(tx,ty,TILE,TILE);ctx.fillStyle=C.hedgeLight;ctx.beginPath();ctx.arc(tx+16,ty+12,12,0,Math.PI*2);ctx.fill();}
          else if(isAcademy||isHall){ctx.fillStyle="#3a3a4a";ctx.fillRect(tx,ty,TILE,TILE);ctx.fillStyle="#2a2a3a";ctx.fillRect(tx,ty,TILE,2);}
          else if(isHut){ctx.fillStyle=C.hWall;ctx.fillRect(tx,ty,TILE,TILE);}
          else if(isCave){ctx.fillStyle=C.cvW;ctx.fillRect(tx,ty,TILE,TILE);}
          else{ctx.fillStyle=(r+c)%2===0?C.g1:C.g2;ctx.fillRect(tx,ty,TILE,TILE);ctx.fillStyle=C.trunk;ctx.fillRect(tx+12,ty+16,8,16);ctx.fillStyle=C.tree;ctx.beginPath();ctx.arc(tx+16,ty+12,13,0,Math.PI*2);ctx.fill();ctx.fillStyle=C.tL;ctx.beginPath();ctx.arc(tx+13,ty+9,7,0,Math.PI*2);ctx.fill();}}
        else if(t===2){ctx.fillStyle=C.water;ctx.fillRect(tx,ty,TILE,TILE);}
        else if(t===3){ctx.fillStyle=isGarden?C.gardenPath:isMaze?"#7a6a4a":C.path;ctx.fillRect(tx,ty,TILE,TILE);}
        else if(t===4){ctx.fillStyle=C.wall;ctx.fillRect(tx,ty,TILE,TILE);}
        else if(t===5){ctx.fillStyle=isCave?C.brick:C.roof;ctx.fillRect(tx,ty,TILE,TILE);}
        else if(t===6){ctx.fillStyle=C.wall;ctx.fillRect(tx,ty,TILE,TILE);ctx.fillStyle="#2a1a0a";ctx.fillRect(tx+8,ty+6,16,26);}
        else if(t===7){ctx.fillStyle=C.dirt;ctx.fillRect(tx,ty,TILE,TILE);}
        else if(t===8){ctx.fillStyle=isGarden?C.garden:C.g1;ctx.fillRect(tx,ty,TILE,TILE);ctx.fillStyle=C.gardenFlower;ctx.beginPath();ctx.arc(tx+16,ty+16,6,0,Math.PI*2);ctx.fill();}
        else if(t===9){ctx.fillStyle=C.hFloor;ctx.fillRect(tx,ty,TILE,TILE);ctx.fillStyle="#2a1a0a";ctx.fillRect(tx+6,ty,20,TILE);}
        else if(t===10){ctx.fillStyle=C.hFloor;ctx.fillRect(tx,ty,TILE,TILE);ctx.fillStyle=C.bed;ctx.fillRect(tx+2,ty+2,28,28);}
        else if(t===11){ctx.fillStyle=C.hFloor;ctx.fillRect(tx,ty,TILE,TILE);ctx.fillStyle="#6a5a3a";ctx.fillRect(tx+4,ty+6,24,22);}
        else if(t===12){ctx.fillStyle=C.hFloor;ctx.fillRect(tx,ty,TILE,TILE);ctx.fillStyle=C.shelf;ctx.fillRect(tx+2,ty+2,28,28);}
        else if(t===20){// Courtyard/hall stone floor
          const hallEl=g.inHall;
          if(hallEl==="mind"){ctx.fillStyle=(r+c)%2===0?"#3a3048":"#342a42";}
          else if(hallEl==="air"){ctx.fillStyle=(r+c)%2===0?"#d0dde6":"#c4d4e0";}
          else if(hallEl==="fire"){ctx.fillStyle=(r+c)%2===0?"#4a2a1a":"#3a1a0a";}
          else if(hallEl==="water"){ctx.fillStyle=(r+c)%2===0?"#2a3a4a":"#1a2a3a";}
          else if(hallEl==="earth"){ctx.fillStyle=(r+c)%2===0?"#4a4a2a":"#3a3a1a";}
          else{ctx.fillStyle=(r+c)%2===0?"#4a4a42":"#3a3a32";}
          ctx.fillRect(tx,ty,TILE,TILE);}
        // Hall decorations
        else if(t>=31&&t<=40){ctx.fillStyle=(r+c)%2===0?"#3a3048":"#342a42";ctx.fillRect(tx,ty,TILE,TILE);
          const decCol={31:C.mindPurple,32:C.mindLight,33:C.airLight,34:"#e0eef8",35:C.fireRed,36:C.fireLight,37:C.waterBlue,38:C.waterLight,39:C.earthBrown,40:C.earthLight}[t]||"#888";
          ctx.fillStyle=decCol;ctx.beginPath();ctx.arc(tx+16,ty+16,10,0,Math.PI*2);ctx.fill();
          ctx.fillStyle=`${decCol}44`;ctx.beginPath();ctx.arc(tx+16,ty+16,16,0,Math.PI*2);ctx.fill();}
        // Arena tiles
        else if(t===41){// Hot coals
          ctx.fillStyle="#3a1a0a";ctx.fillRect(tx,ty,TILE,TILE);
          ctx.fillStyle=`rgba(255,${80+Math.sin(g.tick*0.08+c+r)*40|0},0,${0.4+Math.sin(g.tick*0.1+c)*0.2})`;
          ctx.fillRect(tx+4,ty+4,TILE-8,TILE-8);}
        else if(t===42){// Web tile
          ctx.fillStyle="#3a3a3a";ctx.fillRect(tx,ty,TILE,TILE);}
        else if(t>=50&&t<=53){// Student NPCs in hallway
          const hallEl2=g.inHall||g.area?.replace("arena_","")||"mind";
          const sCols={mind:C.mindPurple,air:"#88aacc",fire:"#cc6644",water:"#4488aa",earth:"#8a7a4a"};
          ctx.fillStyle=(r+c)%2===0?"#4a4a42":"#3a3a32";ctx.fillRect(tx,ty,TILE,TILE);
          ctx.fillStyle=C.npcSkin;ctx.beginPath();ctx.arc(tx+16,ty+8,7,0,Math.PI*2);ctx.fill();
          ctx.fillStyle=sCols[hallEl2]||"#666";ctx.fillRect(tx+6,ty+16,20,14);}
        // Cave special tiles
        if(isCave){
          if(t===3&&g.caveState.step<1){ctx.fillStyle=C.rFlower;ctx.beginPath();ctx.arc(tx+16,ty+14,7,0,Math.PI*2);ctx.fill();}
          if(t===4){ctx.fillStyle="#7744aa";ctx.beginPath();ctx.arc(tx+16,ty+16,5,0,Math.PI*2);ctx.fill();}
          if(t===6){ctx.fillStyle=C.tab;ctx.fillRect(tx+4,ty+4,24,24);}
          if(t===8&&!g.caveState.hatTaken){ctx.fillStyle=C.hGlow;ctx.beginPath();ctx.arc(tx+16,ty+12,14,0,Math.PI*2);ctx.fill();ctx.fillStyle=C.hat;ctx.fillRect(tx+6,ty+6,20,8);}}
      }

      // World objects (overworld only). Carrots are farm-only — drawn in the farm block below.
      if(g.area==="forest"&&!isCave&&!isHut){
        (g.pickups||[]).forEach(pk=>{if(pk.collected)return;const sx=pk.x-cx,sy=pk.y-cy;if(sx<-40||sx>GW+40)return;const bob=Math.sin(g.tick*0.06+pk.x)*3;
          ctx.fillStyle="rgba(136,255,136,0.15)";ctx.beginPath();ctx.arc(sx+16,sy+16+bob,12,0,Math.PI*2);ctx.fill();
          ctx.fillStyle=pk.item==="iron_club_pickup"?"#aaa":"#44aa44";ctx.beginPath();ctx.arc(sx+16,sy+16+bob,5,0,Math.PI*2);ctx.fill();});
        g.stones.forEach(s=>{if(s.collected)return;const sx=s.x-cx,sy=s.y-cy;if(sx<-40||sx>GW+40)return;const bob=Math.sin(g.tick*0.06+s.id)*3;
          ctx.fillStyle=C.sGlow;ctx.beginPath();ctx.arc(sx+16,sy+16+bob,14,0,Math.PI*2);ctx.fill();ctx.fillStyle=C.stone;ctx.save();ctx.translate(sx+16,sy+16+bob);ctx.rotate(g.tick*0.03);ctx.fillRect(-5,-5,10,10);ctx.restore();});
        // Forest NPCs and objects (condensed)
        if(!g.caveBoulderOpen){const bx=BOULDER.x-cx,by=BOULDER.y-cy;ctx.fillStyle="#777";ctx.beginPath();ctx.arc(bx+16,by+16,14,0,Math.PI*2);ctx.fill();}
        else{const bx=BOULDER.x-cx,by=BOULDER.y-cy;ctx.fillStyle="#3a3a2a";ctx.fillRect(bx+4,by+4,24,24);}
        FRMUSH.forEach(m=>{const mx=m.x-cx,my=m.y-cy;ctx.fillStyle=C.mush;ctx.fillRect(mx+13,my+18,6,8);ctx.fillStyle=C.mCap;ctx.beginPath();ctx.arc(mx+16,my+16,8,Math.PI,0);ctx.fill();});
        g.fireflies.forEach(f=>{const fx=f.x-cx,fy=f.y-cy;ctx.fillStyle=`rgba(204,255,136,${0.3+Math.sin(f.phase)*0.4})`;ctx.beginPath();ctx.arc(fx,fy,2,0,Math.PI*2);ctx.fill();});
        // Wounded Traveler — slumped, blood on tunic (only while still needing aid)
        if(!g.quests.herbGiven){const tx=NPC_TRAV.x-cx,ty=NPC_TRAV.y-cy;
          ctx.fillStyle="rgba(0,0,0,0.25)";ctx.beginPath();ctx.ellipse(tx+10,ty+22,10,3,0,0,Math.PI*2);ctx.fill();
          ctx.fillStyle="#a87850";ctx.fillRect(tx+3,ty+10,14,10);
          ctx.fillStyle="#7a2a1a";ctx.fillRect(tx+6,ty+13,8,3); // bloodstain
          ctx.fillStyle=C.npcSkin;ctx.beginPath();ctx.arc(tx+10,ty+6,6,0,Math.PI*2);ctx.fill();
          ctx.fillStyle="#5a3a1a";ctx.fillRect(tx+5,ty+1,10,3);} // hair
        // Raven — small black bird, blink-eye
        if(!g.quests.ravenTalked){const rx=NPC_RAVEN.x-cx,ry=NPC_RAVEN.y-cy,blink=Math.sin(g.tick*0.05)>0.95?0:1;
          ctx.fillStyle="#1a1a26";ctx.beginPath();ctx.ellipse(rx+10,ry+14,9,6,0,0,Math.PI*2);ctx.fill();
          ctx.fillStyle="#1a1a26";ctx.beginPath();ctx.arc(rx+15,ry+10,5,0,Math.PI*2);ctx.fill();
          ctx.fillStyle="#3a3346";ctx.fillRect(rx+17,ry+10,3,1.5);
          ctx.fillStyle="#ffaa44";if(blink)ctx.fillRect(rx+15,ry+9,1.5,1.5);}
        // Fae tree — old gnarled tree with glowing spiral carvings (always visible)
        const fx=NPC_FAE.x-cx,fy=NPC_FAE.y-cy;
        ctx.fillStyle="#3a2510";ctx.fillRect(fx+8,fy+10,16,30);
        ctx.fillStyle="#1a3a18";ctx.beginPath();ctx.arc(fx+16,fy+6,18,0,Math.PI*2);ctx.fill();
        ctx.fillStyle=`rgba(170,255,204,${0.4+Math.sin(g.tick*0.05)*0.2})`;
        for(let i=0;i<3;i++){const ang=g.tick*0.02+i*2.1;ctx.beginPath();ctx.arc(fx+16+Math.cos(ang)*4,fy+22+Math.sin(ang)*3,1.5,0,Math.PI*2);ctx.fill();}
        // Combat Master — armored figure, visible only after bandits cleared (he arrives then)
        if(g.quests.banditsClear&&!g.quests.dodgeLearned){const dx=NPC_DODGE.x-cx,dy=NPC_DODGE.y-cy;
          ctx.fillStyle="rgba(0,0,0,0.25)";ctx.beginPath();ctx.ellipse(dx+10,dy+30,10,3,0,0,Math.PI*2);ctx.fill();
          ctx.fillStyle="#4a4a4a";ctx.fillRect(dx+3,dy+12,14,16); // armor
          ctx.fillStyle="#6a6a6a";ctx.fillRect(dx+3,dy+12,14,3); // pauldron line
          ctx.fillStyle=C.npcSkin;ctx.beginPath();ctx.arc(dx+10,dy+6,6,0,Math.PI*2);ctx.fill();
          ctx.fillStyle="#aa3a2a";ctx.fillRect(dx+5,dy+0,10,4); // red headband
          ctx.fillStyle="#888";ctx.fillRect(dx+18,dy+6,2,22);} // sword
        // Locked Chest — wooden box with golden lock
        const cX=LOCKED_CHEST.x-cx,cY=LOCKED_CHEST.y-cy;
        ctx.fillStyle="rgba(0,0,0,0.3)";ctx.beginPath();ctx.ellipse(cX+16,cY+24,12,3,0,0,Math.PI*2);ctx.fill();
        ctx.fillStyle=C.chest;ctx.fillRect(cX+4,cY+8,24,16);
        ctx.fillStyle="#5a3a0a";ctx.fillRect(cX+4,cY+8,24,3); // top lid line
        ctx.fillStyle=C.chestLock;ctx.fillRect(cX+13,cY+14,6,5); // lock plate
        ctx.fillStyle="#222";ctx.fillRect(cX+15,cY+16,2,2); // keyhole
      }
      if(isHut){
        // Books — small leather spines with paper edges, drawn at each book's tile-coord position
        HUT_BOOKS.forEach(b=>{const bx=b.x*TILE-cx,by=b.y*TILE-cy;
          ctx.fillStyle="rgba(0,0,0,0.3)";ctx.fillRect(bx+7,by+19,18,4);
          ctx.fillStyle=b.spine;ctx.fillRect(bx+6,by+10,18,10);
          ctx.fillStyle=b.pages;ctx.fillRect(bx+8,by+11,14,8);
          ctx.fillStyle=b.spine;ctx.fillRect(bx+6,by+10,18,2);
        });
      }
      if(g.area==="farm"&&!isHut){
        // Only draw carrots while the player is actually OUT on the farm — otherwise the farm world-coords bleed into the hut view (and any other scene where leftover carrot data hasn't been cleared).
        (g.carrots||[]).forEach(c=>{if(c.collected)return;const sx=c.x-cx+8,sy=c.y-cy+4;ctx.fillStyle=C.cGreen;ctx.fillRect(sx+4,sy,3,8);ctx.fillStyle=C.carrot;ctx.beginPath();ctx.moveTo(sx+2,sy+8);ctx.lineTo(sx+10,sy+8);ctx.lineTo(sx+6,sy+24);ctx.closePath();ctx.fill();});
        // Old Man Waldus — straw hat, brown apron, leaning slightly (a bobbing idle)
        const wx=NPC_WALDUS.x-cx,wy=NPC_WALDUS.y-cy,bob=Math.sin(g.tick*0.04)*0.6;
        ctx.fillStyle="rgba(0,0,0,0.25)";ctx.beginPath();ctx.ellipse(wx+16,wy+30,10,3,0,0,Math.PI*2);ctx.fill();
        ctx.fillStyle="#a87850";ctx.fillRect(wx+5,wy+16+bob,22,14); // apron/torso
        ctx.fillStyle=C.npcSkin;ctx.beginPath();ctx.arc(wx+16,wy+8+bob,7,0,Math.PI*2);ctx.fill(); // head
        ctx.fillStyle="#dcc380";ctx.beginPath();ctx.ellipse(wx+16,wy+4+bob,12,3,0,0,Math.PI*2);ctx.fill(); // straw hat brim
        ctx.fillStyle="#c4a872";ctx.fillRect(wx+11,wy-1+bob,10,5); // hat crown
        ctx.fillStyle="#6a4a2a";ctx.fillRect(wx+5,wy+30,4,2);ctx.fillRect(wx+23,wy+30,4,2); // boots
      }
      // Maze special
      if(isMaze&&g.mazeRoom===5&&g.mazeSecret===0&&!g.inRiddleRoom){const rx=(map.cols-1)*TILE-cx,ry=8*TILE-cy;
        ctx.fillStyle=`rgba(180,220,120,${0.12+Math.sin(g.tick*0.03)*0.06})`;ctx.beginPath();ctx.arc(rx,ry,50,0,Math.PI*2);ctx.fill();
        ctx.fillStyle="#ccddaa";ctx.font="10px 'Palatino Linotype',serif";ctx.textAlign="center";ctx.fillText("Gardens →",rx-4,ry+50);ctx.textAlign="left";}
      if(isMaze&&g.mazeRoom===2&&!g.quests.studentTalked){const sx=10*TILE-cx,sy=8*TILE-cy;ctx.fillStyle=C.npcSkin;ctx.beginPath();ctx.arc(sx+16,sy+8,8,0,Math.PI*2);ctx.fill();ctx.fillStyle="#4466aa";ctx.fillRect(sx+6,sy+16,20,16);}
      if(g.inRiddleRoom){const atx=6*TILE-cx,aty=5*TILE-cy;ctx.fillStyle="#3a1a0a";ctx.fillRect(atx-4,aty-10,40,60);ctx.fillStyle="#1a4a0a";ctx.beginPath();ctx.arc(atx+16,aty-20,35,0,Math.PI*2);ctx.fill();}
      if(isGarden){const gx=(map.cols-2)*TILE-cx,gy=7*TILE-cy;ctx.fillStyle=C.gargoyle;ctx.fillRect(gx+4,gy-8,24,40);ctx.fillStyle=g.quests.gargoylePassed?"#444":"#ff6644";ctx.fillRect(gx+12,gy,3,3);ctx.fillRect(gx+20,gy,3,3);}
      // Hall hub arch labels — completed arenas get a gold checkmark and brighter label, so the player
      // can see at-a-glance which halls they've cleared without opening the pause menu.
      if(g.area==="hall_hub"){ctx.font="11px 'Palatino Linotype',serif";ctx.textAlign="center";
        const labels=[{x:12,y:1,t:"🧠 Mind",c:C.mindPurple,el:"mind"},{x:map.cols-2,y:5,t:"💨 Air",c:C.airLight,el:"air"},
          {x:map.cols-2,y:14,t:"🔥 Fire",c:C.fireLight,el:"fire"},{x:12,y:map.rows-2,t:"💧 Water",c:C.waterLight,el:"water"},{x:1,y:10,t:"🪨 Earth",c:C.earthLight,el:"earth"}];
        labels.forEach(l=>{
          const won=!!g.quests.arenaWon?.[l.el];
          const lx=l.x*TILE-cx+16,ly=l.y*TILE-cy+20;
          if(won){
            // Soft gold glow halo behind the label so it pops
            const pulse=0.18+Math.sin(g.tick*0.05+l.x)*0.06;
            ctx.fillStyle=`rgba(255,215,0,${pulse})`;
            ctx.beginPath();ctx.arc(lx,ly-4,22,0,Math.PI*2);ctx.fill();
          }
          ctx.fillStyle=won?C.gold:l.c;
          ctx.fillText(l.t+(won?" ✓":""),lx,ly);
        });
        ctx.textAlign="left";
        // Bottom-of-screen progress tracker — only shown in the hub, where the player most needs the count.
        const wins=Object.values(g.quests.arenaWon||{}).filter(Boolean).length;
        // Bump well clear of the controls-hint bar that sits at the bottom edge of the canvas/container.
        ctx.fillStyle="rgba(0,0,0,0.6)";ctx.fillRect(GW/2-110,VH-58,220,22);
        ctx.fillStyle=wins===5?C.gold:"#ddd";ctx.font="bold 11px 'Palatino Linotype',serif";ctx.textAlign="center";
        // Banner reads differently depending on game state:
        //   • Smedryk fight active → "Defeat Smedryk"
        //   • Boss arc pending or fight done → original "all halls mastered" / "developing the foundations"
        const bannerText=g.cinematicStage==="fight"?"✦ Defeat Smedryk ✦"
          :wins===5?"✦ All halls mastered — seek Wicksworth ✦"
          :`Developing the foundations: ${wins} / 5`;
        ctx.fillText(bannerText,GW/2,VH-43);
        ctx.textAlign="left";
      }
      if(isCave)g.caveFish.forEach(f=>{if(f.caught)return;const fx=f.x-cx,fy=f.y-cy;ctx.fillStyle=C.fish;ctx.fillRect(fx,fy+2,14,8);});

      // Player halo — soft warm radial glow under Kote so he reads as the lit center of the scene.
      // Indoors (cave, hut) gets a brighter halo since the background is darker.
      {const hcx=p.x+p.w/2-cx,hcy=p.y+p.h/2-cy;
        const indoors=isCave||isHut;
        const halo=ctx.createRadialGradient(hcx,hcy,4,hcx,hcy,indoors?100:64);
        halo.addColorStop(0,indoors?"rgba(255,235,180,0.32)":"rgba(255,240,210,0.18)");
        halo.addColorStop(0.5,"rgba(255,235,180,0.08)");
        halo.addColorStop(1,"rgba(255,235,180,0)");
        ctx.fillStyle=halo;ctx.fillRect(0,0,GW,VH);}
      // Y-sorted entities
      const dl=[];
      g.enemies.forEach(e=>{if(!e.alive)return;dl.push({y:e.y+(e.h||20),draw:()=>{
        const d=EDEFS[e.type],ex=e.x-cx,ey=e.y-cy;if(ex<-50||ex>GW+50)return;
        ctx.fillStyle="rgba(0,0,0,0.2)";ctx.beginPath();ctx.ellipse(ex+d.w/2,ey+d.h,d.w/2,4,0,0,Math.PI*2);ctx.fill();
        ctx.fillStyle=e.flashTimer>0?"#fff":d.color;
        if(e.type==="smedryk"){
          // Smedryk — hulking armored figure, ember-tinted aura, flickering flames at his feet
          const flick=Math.sin(g.tick*0.2)*2;
          ctx.fillStyle=`rgba(255,80,0,${0.2+Math.sin(g.tick*0.1)*0.1})`;ctx.beginPath();ctx.arc(ex+d.w/2,ey+d.h-2,d.w/2+6+flick,0,Math.PI*2);ctx.fill();
          ctx.fillStyle=e.flashTimer>0?"#fff":"#2a0a0a";ctx.fillRect(ex,ey+8,d.w,d.h-8); // armored torso
          ctx.fillStyle=e.flashTimer>0?"#fff":"#6a1a0a";ctx.fillRect(ex+2,ey+10,d.w-4,8); // chest plate
          ctx.fillStyle=e.flashTimer>0?"#fff":"#c4a872";ctx.beginPath();ctx.arc(ex+d.w/2,ey+4,9,0,Math.PI*2);ctx.fill(); // burned skull-helmet
          ctx.fillStyle="#ff3300";ctx.fillRect(ex+d.w/2-6,ey+2,3,3);ctx.fillRect(ex+d.w/2+3,ey+2,3,3); // glowing eyes
          // Aura visual — matches damage radius so the player has a clear "danger zone" to stay outside of.
          if(e.phase>=2){
            const auraR=e.phase>=3?95:72;
            const pulse=Math.sin(g.tick*0.15)*0.1;
            // Outer ring — soft glow
            ctx.fillStyle=`rgba(255,${e.phase>=3?60:120},0,${0.18+pulse})`;
            ctx.beginPath();ctx.arc(ex+d.w/2,ey+d.h/2,auraR,0,Math.PI*2);ctx.fill();
            // Mid ring — danger zone marker
            ctx.strokeStyle=`rgba(255,${e.phase>=3?80:160},20,${0.5+pulse})`;ctx.lineWidth=2;
            ctx.beginPath();ctx.arc(ex+d.w/2,ey+d.h/2,auraR,0,Math.PI*2);ctx.stroke();ctx.lineWidth=1;
          }
        }
        else if(e.type==="cinder_spawn"){
          const flick=Math.sin(g.tick*0.3+e.id)*1;
          ctx.fillStyle=`rgba(255,100,0,${0.5+Math.sin(g.tick*0.2+e.id)*0.2})`;ctx.beginPath();ctx.arc(ex+9,ey+9,12+flick,0,Math.PI*2);ctx.fill();
          ctx.fillStyle="#ff3300";ctx.beginPath();ctx.arc(ex+9,ey+9,6,0,Math.PI*2);ctx.fill();
          ctx.fillStyle="#ffcc00";ctx.beginPath();ctx.arc(ex+9,ey+9,3,0,Math.PI*2);ctx.fill();
        }
        else if(d.boss){ctx.fillRect(ex,ey,d.w,d.h);ctx.fillStyle="#2a5a1a";ctx.beginPath();ctx.arc(ex+d.w/2,ey-10,22,0,Math.PI*2);ctx.fill();}
        else if(e.type==="spider"){ctx.beginPath();ctx.ellipse(ex+d.w/2,ey+d.h/2,d.w/2,d.h/2,0,0,Math.PI*2);ctx.fill();}
        else if(e.type==="student_duelist"){ctx.fillRect(ex+3,ey,d.w-6,d.h);ctx.fillStyle="#ddb896";ctx.beginPath();ctx.arc(ex+d.w/2,ey-2,8,0,Math.PI*2);ctx.fill();
          ctx.fillStyle="#ff6644";ctx.fillRect(ex+d.w,ey+8,8,4);} // fire hand
        else{ctx.fillRect(ex+3,ey,d.w-6,d.h||20);ctx.fillStyle=C.eEye;ctx.fillRect(ex+6,ey+4,3,3);ctx.fillRect(ex+(d.w||20)-10,ey+4,3,3);}
        if(e.hp<e.maxHp){const bw=Math.max(d.w,30);ctx.fillStyle="#222";ctx.fillRect(ex-2,ey-8,bw+4,4);ctx.fillStyle=e.chasing?"#ff4444":C.hp;ctx.fillRect(ex-2,ey-8,(bw+4)*(e.hp/e.maxHp),4);
          if(d.boss&&e.type==="treant"){ctx.fillStyle="#ddd";ctx.font="8px monospace";ctx.textAlign="center";ctx.fillText("CORRUPTED TREANT",ex+d.w/2,ey-12);ctx.textAlign="left";}
          if(e.type==="smedryk"){ctx.fillStyle="#ff8844";ctx.font="bold 9px monospace";ctx.textAlign="center";ctx.fillText(`SMEDRYK · PHASE ${e.phase}`,ex+d.w/2,ey-12);ctx.textAlign="left";}
          if(e.type==="student_duelist"){ctx.fillStyle="#ddd";ctx.font="9px monospace";ctx.textAlign="center";ctx.fillText("MARCUS",ex+d.w/2,ey-12);ctx.textAlign="left";}}
      }});});

      // Player
      dl.push({y:p.y+p.h,draw:()=>{
        const px=p.x-cx,py=p.y-cy;if(p.invTimer>0&&g.tick%4<2)return;if(p.dodgeTimer>0)ctx.globalAlpha=0.5;
        ctx.fillStyle="rgba(0,0,0,0.25)";ctx.beginPath();ctx.ellipse(px+p.w/2,py+p.h+1,9,3.5,0,0,Math.PI*2);ctx.fill();
        const ls=p.moving?Math.sin(p.anim*0.8)*3:0;ctx.fillStyle=C.pRobe;ctx.fillRect(px+3,py+14,p.w-6,p.h-14);
        ctx.fillStyle="#3a5a8a";ctx.fillRect(px+5,py+p.h-5,5,5+ls);ctx.fillRect(px+p.w-10,py+p.h-5,5,5-ls);
        ctx.fillStyle=C.pSkin;ctx.beginPath();ctx.arc(px+p.w/2,py+8,8,0,Math.PI*2);ctx.fill();
        ctx.fillStyle=C.pHair;ctx.beginPath();ctx.arc(px+p.w/2,py+5,8,Math.PI,Math.PI*2);ctx.fill();
        if(p.hasWizardHat){ctx.fillStyle=C.hat;ctx.fillRect(px+4,py-6,p.w-8,6);ctx.fillRect(px+7,py-14,p.w-14,10);}
        // Kote's eyes — scarlet (Mira's color, half-fae trait). Outline removed per playtest.
        // Plot-relevant: Aldric clocks it in the intro ("you have her eyes"), Wicksworth confirms later.
        const drawEye=(ex,ey)=>{ctx.fillStyle="#dd5577";ctx.fillRect(ex|0,ey|0,2,2);};
        if(p.facing==="down"){drawEye(px+7,py+8);drawEye(px+p.w-9,py+8);}
        else if(p.facing==="left")drawEye(px+3,py+8);
        else if(p.facing==="right")drawEye(px+p.w-5,py+8);
        const ss=p.facing==="left"?-1:1,sX=ss>0?px+p.w:px-3;
        if(p.meleeSwing>0){const swA=(1-p.meleeSwing/10)*Math.PI*0.8-Math.PI*0.4,swL=p.weapon.type==="heavy"?30:26;
          ctx.strokeStyle=p.weapon.type==="heavy"?"#aaa":C.gold;ctx.lineWidth=p.weapon.type==="heavy"?4:3;
          ctx.beginPath();ctx.moveTo(sX,py+10);ctx.lineTo(sX+Math.cos(swA)*swL*ss,py+10+Math.sin(swA)*swL);ctx.stroke();ctx.lineWidth=1;
        }else{ctx.fillStyle=p.weapon.type==="heavy"?"#888":C.gold;ctx.fillRect(sX,py+2,p.weapon.type==="heavy"?4:2.5,p.weapon.type==="heavy"?32:28);}
        if(p.hasBook){const bkX=ss>0?px-6:px+p.w+1;ctx.fillStyle=C.book;ctx.fillRect(bkX,py+12,7,10);ctx.fillStyle=C.bookGlow;ctx.beginPath();ctx.arc(bkX+3,py+17,6,0,Math.PI*2);ctx.fill();}
        if(p.castTimer>0){ctx.fillStyle=`rgba(136,204,255,${p.castTimer/18*0.5})`;ctx.beginPath();ctx.arc(sX+1,py+2,5+p.castTimer/3,0,Math.PI*2);ctx.fill();}
        if(p.faePulse>0){ctx.fillStyle=`rgba(170,255,204,${p.faePulse/20*0.3})`;ctx.beginPath();ctx.arc(px+p.w/2,py+10,14+p.faePulse/2,0,Math.PI*2);ctx.fill();}
        ctx.globalAlpha=1;
      }});
      dl.sort((a,b)=>a.y-b.y);dl.forEach(d=>d.draw());

      // Interactable "!" markers — gathered per-area from current quest state, drawn only when player is in range
      const bangs=[];
      if(g.area==="courtyard"){
        if(!g.quests.courtyardDlgDone)bangs.push([7*TILE+16,8*TILE]);
        if(!g.quests.marcusTalked&&!g.quests.duelChoice)bangs.push([13*TILE+16,9*TILE]);
      }
      if(g.area==="exam_hall"&&!g.quests.examDone)bangs.push([9*TILE+16,2*TILE]);
      if(g.area?.startsWith("hallway_")){[[3,6],[10,11],[4,16]].forEach(([sc,sr])=>bangs.push([sc*TILE+16,sr*TILE]));}
      if(g.area?.startsWith("training_")){const el=g.area.replace("training_","");if(!g.quests.hallVisited[el])bangs.push([9*TILE+16,8*TILE]);}
      if(g.area==="farm"&&!isHut)bangs.push([NPC_WALDUS.x+16,NPC_WALDUS.y]);
      if(isHut)HUT_BOOKS.forEach(b=>bangs.push([b.x*TILE+16,b.y*TILE+4]));
      if(g.area==="hall_hub"&&!g.quests.wicksworthRevealed)bangs.push([NPC_WICKSWORTH_HUB.x+16,NPC_WICKSWORTH_HUB.y]);
      if(g.area==="forest"&&!isCave&&!isHut){
        if(!g.quests.herbGiven)bangs.push([NPC_TRAV.x+10,NPC_TRAV.y]);
        if(!g.quests.ravenTalked)bangs.push([NPC_RAVEN.x+10,NPC_RAVEN.y]);
        if(!g.quests.faeTreeSeen)bangs.push([NPC_FAE.x+16,NPC_FAE.y]);
        if(g.quests.banditsClear&&!g.quests.dodgeLearned)bangs.push([NPC_DODGE.x+10,NPC_DODGE.y]);
        if(!g.quests.chestSeen)bangs.push([LOCKED_CHEST.x+16,LOCKED_CHEST.y]);
      }
      if(isMaze&&g.mazeRoom===2&&!g.quests.studentTalked)bangs.push([10*TILE+16,8*TILE]);
      if(g.inRiddleRoom)bangs.push([6*TILE+16,5*TILE]);
      if(isCave&&!g.caveState.complete)bangs.push([3*TILE+16,9*TILE]);
      // "!" markers — gentle bob, original behavior. Hidden during any overlay (dialogue/pause/etc.)
      // so we don't clutter conversations with floating exclamation points.
      if(!paused)bangs.forEach(([bx,by])=>{
        const d=Math.hypot(p.x+p.w/2-bx,p.y+p.h/2-by);if(d>110)return;
        const sx=bx-cx,sy=by-cy-6+Math.sin(g.tick*0.13)*2;
        ctx.font="bold 18px 'Palatino Linotype',serif";ctx.textAlign="center";
        ctx.fillStyle="#000";for(let dx=-1;dx<=1;dx++)for(let dy=-1;dy<=1;dy++)if(dx||dy)ctx.fillText("!",sx+dx,sy+dy);
        ctx.fillStyle="#ffe066";ctx.fillText("!",sx,sy);
        ctx.textAlign="left";
      });

      g.arrows.forEach(ar=>{const ax=ar.x-cx,ay=ar.y-cy;ctx.fillStyle=C.arrow;ctx.save();ctx.translate(ax,ay);ctx.rotate(Math.atan2(ar.vy,ar.vx));ctx.fillRect(-8,-1,16,2);ctx.restore();});
      // Spell projectiles
      g.spellProjectiles.forEach(sp=>{const sx=sp.x-cx,sy=sp.y-cy;
        if(sp.type==="air"){
          ctx.fillStyle="rgba(200,230,255,0.35)";ctx.beginPath();ctx.arc(sx,sy,10,0,Math.PI*2);ctx.fill();
          ctx.fillStyle="rgba(136,204,255,0.85)";ctx.beginPath();ctx.arc(sx,sy,6,0,Math.PI*2);ctx.fill();
          ctx.strokeStyle="#0a0a18";ctx.lineWidth=2;ctx.beginPath();ctx.arc(sx,sy,6.5,0,Math.PI*2);ctx.stroke();ctx.lineWidth=1;}
        if(sp.type==="fire"){ctx.fillStyle="rgba(255,100,30,0.8)";ctx.beginPath();ctx.arc(sx,sy,5,0,Math.PI*2);ctx.fill();ctx.fillStyle="rgba(255,200,50,0.4)";ctx.beginPath();ctx.arc(sx,sy,8,0,Math.PI*2);ctx.fill();}});
      // Smedryk Phase 3 fire walls — telegraph draws a dim red preview, active draws a bright spanning curtain of flame.
      if(g.fireWalls&&g.fireWalls.length){
        g.fireWalls.forEach(fw=>{
          // Compute pixel rect: horizontal walls span full width at row `pos`, vertical span full height at col `pos`.
          const rx=fw.horiz?(1*TILE-cx):(fw.pos*TILE-cx);
          const ry=fw.horiz?(fw.pos*TILE-cy):(1*TILE-cy);
          const rw=fw.horiz?((HALL_HUB.cols-2)*TILE):TILE;
          const rh=fw.horiz?TILE:((HALL_HUB.rows-2)*TILE);
          if(fw.telegraph>0){
            // Telegraph — pulsing dim red, gets brighter as it counts down toward firing
            const intensity=1-(fw.telegraph/30);
            ctx.fillStyle=`rgba(255,40,0,${0.15+intensity*0.4})`;ctx.fillRect(rx,ry,rw,rh);
            ctx.strokeStyle=`rgba(255,200,80,${0.4+intensity*0.5})`;ctx.lineWidth=2;
            ctx.strokeRect(rx,ry,rw,rh);ctx.lineWidth=1;
          }else if(fw.active>0){
            // Active wall — bright fire, flickers
            const flick=Math.sin(g.tick*0.7+fw.pos)*0.15;
            ctx.fillStyle=`rgba(255,${100+Math.round(flick*60)+60},20,0.92)`;ctx.fillRect(rx,ry,rw,rh);
            ctx.fillStyle=`rgba(255,240,160,0.7)`;
            if(fw.horiz)ctx.fillRect(rx,ry+10,rw,12); // bright core line
            else ctx.fillRect(rx+10,ry,12,rh);
          }
        });
      }
      // Mind beams — purple shimmer from Kote to whatever he just pulled/pushed
      (g.mindBeams||[]).forEach(mb=>{const a=mb.life/mb.maxLife;
        const x1=mb.fx-cx,y1=mb.fy-cy,x2=mb.tx-cx,y2=mb.ty-cy;
        ctx.strokeStyle=`rgba(170,110,220,${a*0.5})`;ctx.lineWidth=6;
        ctx.beginPath();ctx.moveTo(x1,y1);ctx.lineTo(x2,y2);ctx.stroke();
        ctx.strokeStyle=`rgba(220,180,255,${a*0.9})`;ctx.lineWidth=2;
        ctx.beginPath();ctx.moveTo(x1,y1);ctx.lineTo(x2,y2);ctx.stroke();
        // Sparkle particles along the beam
        for(let s=0;s<3;s++){const t=Math.random();const sx=x1+(x2-x1)*t,sy=y1+(y2-y1)*t;
          ctx.fillStyle=`rgba(255,230,255,${a*0.8})`;ctx.beginPath();ctx.arc(sx,sy,1.5,0,Math.PI*2);ctx.fill();}
        ctx.lineWidth=1;});
      // Shields
      g.shields.forEach(sh=>{const sx=sh.x-cx,sy=sh.y-cy;ctx.fillStyle=`rgba(138,122,74,${0.4+Math.sin(g.tick*0.1)*0.1})`;ctx.fillRect(sx,sy,sh.w,sh.h);
        ctx.fillStyle="rgba(100,90,50,0.6)";ctx.fillRect(sx+2,sy+2,sh.w-4,sh.h-4);});
      // Webs
      (g.webs||[]).forEach(w=>{if(!w.alive)return;const wx=w.x-cx,wy=w.y-cy;
        ctx.strokeStyle="rgba(200,200,200,0.5)";ctx.lineWidth=1;
        for(let i=0;i<4;i++){ctx.beginPath();ctx.moveTo(wx+16,wy+16);ctx.lineTo(wx+Math.cos(i*Math.PI/2)*16+16,wy+Math.sin(i*Math.PI/2)*16+16);ctx.stroke();}
        ctx.fillStyle="rgba(220,220,220,0.15)";ctx.beginPath();ctx.arc(wx+16,wy+16,14,0,Math.PI*2);ctx.fill();ctx.lineWidth=1;});
      // Water channeling visual
      if(p.channeling){const px2=p.x-cx+p.w/2,py2=p.y-cy+p.h/2;
        ctx.fillStyle=`rgba(74,154,204,${0.15+Math.sin(g.tick*0.08)*0.1})`;ctx.beginPath();ctx.arc(px2,py2,18+Math.sin(g.tick*0.1)*4,0,Math.PI*2);ctx.fill();}
      // Arena targets (air)
      if(g.arenaState?.element==="air"&&g.arenaState.targets){g.arenaState.targets.forEach(t=>{if(t.hit)return;
        const tx2=t.x-cx,ty2=t.y-cy;ctx.fillStyle="#ffcc44";ctx.beginPath();ctx.arc(tx2+10,ty2+10,10,0,Math.PI*2);ctx.fill();
        ctx.fillStyle="#ff4444";ctx.beginPath();ctx.arc(tx2+10,ty2+10,4,0,Math.PI*2);ctx.fill();});}
      // Earth arena cannons — stone mounts on the walls. Cannons about to fire glow brighter as their telegraph ticks down.
      if(g.arenaState?.element==="earth"&&g.arenaState.cannons){
        // Map cannon idx → highest urgency (lowest ticks) so we can color the closest-to-firing brightest.
        const urgency={};
        (g.arenaState.pendingShots||[]).forEach(ps=>{
          const u=1-(ps.ticks/CANNON_TELEGRAPH); // 0→1 as it counts down
          if(!(ps.cannonIdx in urgency)||u>urgency[ps.cannonIdx])urgency[ps.cannonIdx]=u;
        });
        g.arenaState.cannons.forEach((c,i)=>{
          const sx=c.x-cx,sy=c.y-cy,u=urgency[i]||0;
          // Base mount — dark stone recess set into the wall, with a short barrel pointing into the room.
          ctx.fillStyle="#1a1a1a";ctx.fillRect(sx+8,sy+8,16,16);
          ctx.fillStyle="#3a3a3a";ctx.fillRect(sx+10,sy+10,12,12);
          // Barrel — rectangle aligned with the cannon's velocity
          ctx.fillStyle="#5a5a5a";
          if(c.vx>0)ctx.fillRect(sx+18,sy+14,10,4);       // left wall, points right
          else if(c.vx<0)ctx.fillRect(sx+4,sy+14,10,4);   // right wall, points left
          else if(c.vy>0)ctx.fillRect(sx+14,sy+18,4,10);  // top wall, points down
          else ctx.fillRect(sx+14,sy+4,4,10);             // bottom wall, points up
          // Telegraph glow — pulses orange→red as it counts down
          if(u>0){const r=10+u*8,a=0.3+u*0.6;
            ctx.fillStyle=`rgba(255,${Math.round(180-u*140)},40,${a})`;
            ctx.beginPath();ctx.arc(sx+16,sy+16,r,0,Math.PI*2);ctx.fill();
            // Inner core gets nearly white at the moment of fire
            if(u>0.7){ctx.fillStyle=`rgba(255,255,200,${(u-0.7)/0.3*0.8})`;
              ctx.beginPath();ctx.arc(sx+16,sy+16,4,0,Math.PI*2);ctx.fill();}}
        });
      }
      // Water whack-a-mole target — gold-glowing safe tile with a pie-style countdown arc on top.
      if(g.arenaState?.element==="water"&&g.arenaState.target){
        const t=g.arenaState.target,sx=t.col*TILE-cx,sy=t.row*TILE-cy;
        const lifePct=Math.max(0,t.life/g.arenaState.targetLife);
        const pulse=Math.sin(g.tick*0.18)*0.12;
        // Outer soft halo
        ctx.fillStyle=`rgba(255,215,0,${0.18+pulse})`;
        ctx.beginPath();ctx.arc(sx+16,sy+16,20,0,Math.PI*2);ctx.fill();
        // Safe-tile fill overlay (gold-tinted floor on top of the lava)
        ctx.fillStyle=`rgba(255,230,140,${0.55+pulse*0.2})`;ctx.fillRect(sx+2,sy+2,28,28);
        // Pie countdown — drains clockwise from 12 o'clock. Color shifts orange→red as it gets urgent.
        const angStart=-Math.PI/2;
        const angEnd=angStart+lifePct*Math.PI*2;
        const r=255;
        const gColor=Math.round(80+lifePct*140);  // 220 at full life, 80 when nearly gone
        const bColor=Math.round(lifePct*60);
        ctx.fillStyle=`rgba(${r},${gColor},${bColor},0.85)`;
        ctx.beginPath();ctx.moveTo(sx+16,sy+16);ctx.arc(sx+16,sy+16,13,angStart,angEnd);ctx.closePath();ctx.fill();
        // Pie border ring (always full circle, marks the tile)
        ctx.strokeStyle="rgba(0,0,0,0.55)";ctx.lineWidth=2;
        ctx.beginPath();ctx.arc(sx+16,sy+16,13,0,Math.PI*2);ctx.stroke();ctx.lineWidth=1;
      }
      // Water wave 2 — wounded students on safe islands. Each has a heal-bar above them, a soft blue
      // aura while still hurt, and a green flash when fully healed.
      if(g.arenaState?.element==="water"&&g.arenaState.wave===2&&g.arenaState.allies){
        g.arenaState.allies.forEach(a=>{const ax=a.x-cx,ay=a.y-cy;
          // Island already rendered as floor (tile 20); draw a soft "aura" ring under the ally so it pops vs the lava context.
          const pulse=0.18+Math.sin(g.tick*0.1+a.id)*0.05;
          ctx.fillStyle=a.healed?`rgba(120,255,180,${pulse+0.1})`:`rgba(140,200,240,${pulse})`;
          ctx.beginPath();ctx.arc(ax,ay+4,18,0,Math.PI*2);ctx.fill();
          // Student sprite — slumped if hurt, upright + arms-up if healed
          const slump=a.healed?0:Math.sin(g.tick*0.08+a.id)*1.5;
          ctx.fillStyle="rgba(0,0,0,0.3)";ctx.beginPath();ctx.ellipse(ax,ay+10,9,2.5,0,0,Math.PI*2);ctx.fill();
          ctx.fillStyle=C.npcSkin;ctx.beginPath();ctx.arc(ax,ay-10+slump,6,0,Math.PI*2);ctx.fill(); // head
          ctx.fillStyle=a.healed?"#88ccff":"#4a6a8a";ctx.fillRect(ax-7,ay-2+slump,14,12); // robe
          // Heal bar (only while not healed)
          if(!a.healed){
            const bw=22,bh=4,bx=ax-bw/2,by=ay-22;
            ctx.fillStyle="rgba(0,0,0,0.6)";ctx.fillRect(bx-1,by-1,bw+2,bh+2);
            const hp=Math.max(0,a.hp)/a.maxHp;
            ctx.fillStyle=hp>0.5?"#88ffaa":hp>0.25?"#ffcc44":"#ff5544";
            ctx.fillRect(bx,by,bw*hp,bh);
            // Heal-needed label
            ctx.fillStyle="#fff";ctx.font="bold 9px monospace";ctx.textAlign="center";
            ctx.fillText(`${Math.max(0,a.hp)}/${a.maxHp}`,ax,by-3);ctx.textAlign="left";
          }else{
            // "SAFE" label above the healed student
            ctx.fillStyle=C.gold;ctx.font="bold 10px 'Palatino Linotype',serif";ctx.textAlign="center";
            ctx.fillText("✦ SAFE",ax,ay-20);ctx.textAlign="left";
          }
        });
      }
      // Mind arena — pads (glowing circles on floor) + orbs (floating colored spheres).
      // Carried orb's x/y is updated per frame to sit above Kote's head, so we just draw at whatever coords it has.
      if(g.arenaState?.element==="mind"){
        const as=g.arenaState;
        // Pads first (on floor)
        as.pads.forEach(pd=>{const px=pd.col*TILE+16-cx,py=pd.row*TILE+16-cy;
          const col=MIND_ORB_COLORS[pd.color]||"#888";const pulse=Math.sin(g.tick*0.1)*0.12;
          // Outer halo
          ctx.fillStyle=col+"33";ctx.beginPath();ctx.arc(px,py,20,0,Math.PI*2);ctx.fill();
          // Inner ring
          ctx.fillStyle=pd.filled?col:col+"77";ctx.beginPath();ctx.arc(px,py,12,0,Math.PI*2);ctx.fill();
          // Border
          ctx.strokeStyle=pd.filled?"#fff":col;ctx.lineWidth=pd.filled?2:1.5;
          ctx.beginPath();ctx.arc(px,py,13,0,Math.PI*2);ctx.stroke();ctx.lineWidth=1;
          if(pd.filled){ctx.fillStyle=`rgba(255,255,255,${0.18+pulse*0.5})`;ctx.beginPath();ctx.arc(px,py,16,0,Math.PI*2);ctx.fill();}
        });
        // Orbs — placed orbs sit centered on their pad, free orbs float
        as.orbs.forEach(o=>{const ox=o.x-cx+12,oy=o.y-cy+12;
          const col=MIND_ORB_COLORS[o.color]||"#888";
          // Glow halo (bigger when carried)
          const haloR=o.carried?16:o.placed?9:13;
          ctx.fillStyle=col+"55";ctx.beginPath();ctx.arc(ox,oy,haloR,0,Math.PI*2);ctx.fill();
          // Solid core
          ctx.fillStyle=col;ctx.beginPath();ctx.arc(ox,oy,o.placed?5:7,0,Math.PI*2);ctx.fill();
          // Highlight dot
          ctx.fillStyle="rgba(255,255,255,0.65)";ctx.beginPath();ctx.arc(ox-2,oy-2,2,0,Math.PI*2);ctx.fill();
        });
      }
      // Speedrun timer — top-right of canvas, toggleable via Options in the pause menu. Mono font
      // for clean digit width. Stays below the HUD bar; doesn't collide with the boss bar (which is
      // centered) or the area-name pill (bottom-right).
      if(showTimerCached){
        const t=formatRunTime(g.runActiveMs||0);
        ctx.fillStyle="rgba(0,0,0,0.78)";ctx.fillRect(GW-100,6,94,20);
        ctx.fillStyle="#ddd";ctx.font="bold 12px monospace";ctx.textAlign="right";
        ctx.fillText(t,GW-12,20);ctx.textAlign="left";
      }
      // Arena UI — wave + progress + fanfare. Made larger + clearer per tester feedback.
      if(g.arenaState){const as=g.arenaState;
        // Backing panel — wider, more opaque, gold border for contrast against the busy arena floor
        ctx.fillStyle="rgba(0,0,0,0.85)";ctx.fillRect(4,4,300,60);
        ctx.strokeStyle="rgba(255,215,0,0.4)";ctx.lineWidth=1;ctx.strokeRect(4,4,300,60);
        ctx.fillStyle=C.gold;ctx.font="bold 13px 'Palatino Linotype',serif";
        ctx.fillText(`WAVE ${as.wave} / ${as.maxWave}   ⏱ ${Math.ceil(as.timer/60)}s`,10,22);
        // Per-element progress numerator + bar
        let cur=0,max=1,label="";
        if(as.element==="air"){cur=as.score;max=as.needed;label=`Targets ${cur}/${max}`;}
        if(as.element==="water"){cur=as.score;max=as.needed;label=as.wave===2?`Saved ${cur}/${max}`:`Tiles ${cur}/${max}`;}
        if(as.element==="fire"){const wA=g.webs.filter(w=>w.alive).length;const sA=g.enemies.filter(e=>e.alive).length;cur=g.webs.length-wA+g.enemies.length-sA;max=g.webs.length+g.enemies.length;label=`Webs ${wA} · Spiders ${sA}`;}
        if(as.element==="earth"){cur=as.blocked;max=as.needed;label=`Blocked ${cur}/${max}`;}
        if(as.element==="mind"){cur=as.score;max=as.needed;label=`Sorted ${cur}/${max}`;}
        ctx.fillStyle="#fff";ctx.font="bold 12px 'Palatino Linotype',serif";ctx.fillText(label,10,40);
        ctx.fillStyle="#222";ctx.fillRect(10,49,280,8);
        ctx.fillStyle=C.gold;ctx.fillRect(10,49,280*Math.min(1,cur/max),8);
        // Completion fanfare overlay
        if(as.completing>0){const flash=Math.sin((120-as.completing)*0.15)*0.25+0.25;
          ctx.fillStyle=`rgba(255,215,0,${flash})`;ctx.fillRect(0,0,GW,VH);
          ctx.fillStyle=C.gold;ctx.font="bold 38px 'Palatino Linotype',serif";ctx.textAlign="center";
          ctx.fillText("ARENA MASTERED",GW/2,VH/2-6);
          ctx.font="13px 'Palatino Linotype',serif";ctx.fillStyle="#fff";
          ctx.fillText("Exit south when you're ready.",GW/2,VH/2+18);
          ctx.textAlign="left";}}
      // Smedryk boss bar — fullscreen-top HP indicator during the fight. Way more legible than
      // the small floating "PHASE X" label, especially mid-combat when the camera is shaking.
      if(g.cinematicStage==="fight"){
        const smed=g.enemies.find(e=>e.type==="smedryk"&&e.alive);
        if(smed){
          const hpPct=Math.max(0,smed.hp/smed.maxHp);
          // by=42 keeps the entire panel (name plate sits 22px above the bar) clear of the HUD's bottom edge.
          const bw=480,bh=14,bx=GW/2-bw/2,by=42;
          // Backing panel + name plate
          ctx.fillStyle="rgba(0,0,0,0.78)";ctx.fillRect(bx-12,by-22,bw+24,bh+38);
          ctx.fillStyle="#ff8844";ctx.font="bold 13px 'Palatino Linotype',serif";ctx.textAlign="center";
          ctx.fillText(`SMEDRYK · THE PYRE MARSHAL · Phase ${smed.phase}`,GW/2,by-6);
          // HP bar frame
          ctx.fillStyle="#1a0a06";ctx.fillRect(bx-2,by-2,bw+4,bh+4);
          ctx.fillStyle="#2a1208";ctx.fillRect(bx,by,bw,bh);
          // HP fill — color shifts as phases escalate
          const fillCol=smed.phase===3?"#ff2200":smed.phase===2?"#ff5522":"#cc3a1a";
          ctx.fillStyle=fillCol;ctx.fillRect(bx,by,bw*hpPct,bh);
          // Inner highlight on the bar for that "this is intense" feel
          ctx.fillStyle="rgba(255,200,160,0.25)";ctx.fillRect(bx,by,bw*hpPct,bh/3);
          // Phase threshold ticks at 50% (phase 2) and 23% (phase 3 / enrage)
          ctx.fillStyle="rgba(0,0,0,0.55)";ctx.fillRect(bx+bw*0.5,by,1,bh);ctx.fillRect(bx+bw*0.23,by,1,bh);
          ctx.textAlign="left";
        }
      }
      // Courtyard decorations
      if(g.area==="courtyard"){
        // Statue (a bit further north, out of the main walking lane)
        const stx=10*TILE-cx,sty=3*TILE-cy;ctx.fillStyle="#7a7a7a";ctx.fillRect(stx+8,sty+10,16,22);ctx.fillRect(stx+4,sty+28,24,6);
        ctx.fillStyle="#8a8a8a";ctx.beginPath();ctx.arc(stx+16,sty+6,8,0,Math.PI*2);ctx.fill();ctx.fillStyle=C.gold;ctx.fillRect(stx+22,sty+10,3,16);
        // Student NPCs (decorative crowd along the north edge)
        [[5,5],[9,5],[11,5],[15,5],[17,6]].forEach(([sx,sy])=>{const nx=sx*TILE-cx,ny=sy*TILE-cy;
          ctx.fillStyle=C.npcSkin;ctx.beginPath();ctx.arc(nx+16,ny+8,7,0,Math.PI*2);ctx.fill();
          ctx.fillStyle=["#4466aa","#aa4444","#44aa44","#aa8844","#8844aa"][sx%5];ctx.fillRect(nx+6,ny+16,20,14);});
        // Proctor (greets you mid-courtyard, green robes)
        const prx=7*TILE-cx,pry=8*TILE-cy;ctx.fillStyle=C.npcSkin;ctx.beginPath();ctx.arc(prx+16,pry+6,9,0,Math.PI*2);ctx.fill();
        ctx.fillStyle="#336644";ctx.fillRect(prx+4,pry+16,24,18);
        // Marcus (the smug duelist — disappears once the duel/peaceful choice resolves)
        if(!g.quests.duelChoice){const mx=13*TILE-cx,my=9*TILE-cy;
          ctx.fillStyle=C.npcSkin;ctx.beginPath();ctx.arc(mx+16,my+6,8,0,Math.PI*2);ctx.fill();
          ctx.fillStyle="#aa3a1a";ctx.fillRect(mx+4,my+16,24,18);
          // Fire flicker in his hand (faint, hints at his element)
          ctx.fillStyle=`rgba(255,${120+Math.sin(g.tick*0.15)*40|0},40,0.7)`;
          ctx.beginPath();ctx.arc(mx+28,my+22,3+Math.sin(g.tick*0.2)*1,0,Math.PI*2);ctx.fill();}
        // East door hint
        ctx.font="10px 'Palatino Linotype',serif";ctx.textAlign="center";ctx.fillStyle="#aaa";
        ctx.fillText("Exam Hall →",(COURTYARD.cols-2)*TILE+16-cx,5*TILE-cy);ctx.textAlign="left";}
      // Training ground: proctor in middle, arena arch label at the north door
      if(g.area?.startsWith("training_")){
        const el=g.area.replace("training_","");
        const proctorCol={mind:C.mindPurple,air:"#88aacc",fire:"#cc6644",water:"#4488aa",earth:"#8a7a4a"}[el]||"#888";
        const prx=9*TILE-cx,pry=8*TILE-cy;
        ctx.fillStyle=C.npcSkin;ctx.beginPath();ctx.arc(prx+16,pry+6,9,0,Math.PI*2);ctx.fill();
        ctx.fillStyle=proctorCol;ctx.fillRect(prx+4,pry+16,24,18);
        ctx.font="11px 'Palatino Linotype',serif";ctx.textAlign="center";ctx.fillStyle="#aaa";
        ctx.fillText("↑ Arena",8.5*TILE+16-cx,1.4*TILE-cy);
        ctx.fillText("↓ Hallway",8.5*TILE+16-cx,(g.map.rows-1.2)*TILE-cy);ctx.textAlign="left";}
      // Exam hall: Wicksworth at the front with floating candles
      if(g.area==="exam_hall"){
        const wx=9*TILE-cx,wy=2*TILE-cy;
        ctx.fillStyle=C.npcSkin;ctx.beginPath();ctx.arc(wx+16,wy+6,9,0,Math.PI*2);ctx.fill();
        ctx.fillStyle="#5a3a8a";ctx.fillRect(wx+4,wy+16,24,18);
        ctx.fillStyle="#3a1a6a";ctx.beginPath();ctx.moveTo(wx+8,wy);ctx.lineTo(wx+24,wy);ctx.lineTo(wx+16,wy-14);ctx.closePath();ctx.fill();
        for(let i=0;i<4;i++){const fx=(3+i*4)*TILE+16-cx,fy=5*TILE-cy+Math.sin(g.tick*0.04+i)*4;
          ctx.fillStyle=`rgba(255,200,100,${0.6+Math.sin(g.tick*0.08+i)*0.2})`;ctx.beginPath();ctx.arc(fx,fy,4,0,Math.PI*2);ctx.fill();}
        ctx.font="10px 'Palatino Linotype',serif";ctx.textAlign="center";ctx.fillStyle="#aaa";
        ctx.fillText("← Courtyard",1.4*TILE-cx,5.5*TILE-cy);
        if(g.quests.examDone)ctx.fillText("↑ The Five Halls",8.5*TILE+16-cx,1.4*TILE-cy);
        ctx.textAlign="left";}
      // Hub: hint that south goes back to the exam hall + Wicksworth (gone after the boss arc fires)
      if(g.area==="hall_hub"){
        ctx.font="10px 'Palatino Linotype',serif";ctx.textAlign="center";ctx.fillStyle="#aaa";
        ctx.fillText("↓ Exam Hall",5.5*TILE+16-cx,(HALL_HUB.rows-1.5)*TILE-cy);ctx.textAlign="left";
        // Boss barrier — Wicksworth's shimmering seal over every arch + the exam-hall door.
        if(g.cinematicStage==="fight"){
          const archPositions=[
            {x:12*TILE,y:0*TILE,w:3*TILE,h:1*TILE},      // Mind (top center)
            {x:(HALL_HUB.cols-1)*TILE,y:5*TILE,w:1*TILE,h:2*TILE}, // Air (right top)
            {x:(HALL_HUB.cols-1)*TILE,y:13*TILE,w:1*TILE,h:2*TILE}, // Fire (right bottom)
            {x:12*TILE,y:(HALL_HUB.rows-1)*TILE,w:3*TILE,h:1*TILE}, // Water (bottom center)
            {x:0*TILE,y:9*TILE,w:1*TILE,h:3*TILE},        // Earth (left)
            {x:5*TILE,y:(HALL_HUB.rows-1)*TILE,w:2*TILE,h:1*TILE},  // Exam Hall return (south-west)
          ];
          const pulse=Math.sin(g.tick*0.12)*0.15;
          archPositions.forEach(a=>{
            const sx=a.x-cx,sy=a.y-cy;
            // Outer shimmer
            ctx.fillStyle=`rgba(170,106,204,${0.35+pulse})`;ctx.fillRect(sx-2,sy-2,a.w+4,a.h+4);
            // Inner brighter glow
            ctx.fillStyle=`rgba(220,180,255,${0.55+pulse})`;ctx.fillRect(sx+2,sy+2,a.w-4,a.h-4);
            // Hex-rune-style cross-hatch lines
            ctx.strokeStyle=`rgba(255,230,255,${0.7+pulse})`;ctx.lineWidth=1;
            for(let i=0;i<3;i++){ctx.beginPath();
              ctx.moveTo(sx+(a.w/3)*i+4,sy);ctx.lineTo(sx+(a.w/3)*i+4,sy+a.h);
              ctx.stroke();}
          });
        }
        // Wicksworth lingering near the rotunda — pointy purple hat, skeptical posture
        if(!g.quests.wicksworthRevealed){const wx=NPC_WICKSWORTH_HUB.x-cx,wy=NPC_WICKSWORTH_HUB.y-cy;
          ctx.fillStyle="rgba(0,0,0,0.25)";ctx.beginPath();ctx.ellipse(wx+16,wy+30,10,3,0,0,Math.PI*2);ctx.fill();
          ctx.fillStyle="#5a3a8a";ctx.fillRect(wx+4,wy+16,24,18); // purple robe
          ctx.fillStyle=C.npcSkin;ctx.beginPath();ctx.arc(wx+16,wy+6,9,0,Math.PI*2);ctx.fill(); // head
          ctx.fillStyle="#3a1a6a";ctx.beginPath();ctx.moveTo(wx+8,wy);ctx.lineTo(wx+24,wy);ctx.lineTo(wx+16,wy-14);ctx.closePath();ctx.fill(); // pointy hat
          ctx.fillStyle="#ffaa44";ctx.fillRect(wx+11,wy-4,10,2); // hat band
        }}

      // Fog
      if(g.area==="forest"&&!isCave&&!isHut&&!g.quests.treantKilled){
        const fogCX=TREANT_POS.x+20,fogCY=TREANT_POS.y+22,distToFog=Math.hypot(p.x-fogCX,p.y-fogCY),fogRange=14*TILE;
        if(distToFog<fogRange){const fogStr=Math.min(0.92,0.92*(1-distToFog/fogRange));
          ctx.fillStyle=`rgba(8,8,18,${fogStr})`;ctx.fillRect(0,0,GW,GH);
          const fogR=80+40*(distToFog/fogRange);ctx.save();ctx.globalCompositeOperation="destination-out";
          const fg=ctx.createRadialGradient(p.x-cx+p.w/2,p.y-cy+p.h/2,fogR*0.3,p.x-cx+p.w/2,p.y-cy+p.h/2,fogR);
          fg.addColorStop(0,"rgba(0,0,0,1)");fg.addColorStop(1,"rgba(0,0,0,0)");ctx.fillStyle=fg;ctx.fillRect(0,0,GW,GH);ctx.restore();}}

      // Per-area palette tint — subtle color wash that gives each scene a distinct mood without changing tile art.
      const AREA_TINTS={farm:"rgba(255,230,130,0.07)",forest:"rgba(140,200,180,0.05)",cave:"rgba(120,100,200,0.08)",
        maze:"rgba(80,140,80,0.06)",garden:"rgba(255,180,200,0.05)",courtyard:"rgba(200,210,240,0.05)",
        exam_hall:"rgba(180,140,220,0.07)",hall_hub:"rgba(220,200,100,0.05)"};
      const tint=isHut?"rgba(255,170,100,0.1)":AREA_TINTS[g.area];
      if(tint){ctx.fillStyle=tint;ctx.fillRect(0,0,GW,VH);}
      g.particles.forEach(pt=>{ctx.globalAlpha=pt.life/pt.maxLife;ctx.fillStyle=pt.color;ctx.fillRect(pt.x-cx,pt.y-cy,pt.size,pt.size);});ctx.globalAlpha=1;
      ctx.textAlign="center";ctx.font="bold 13px 'Palatino Linotype',serif";
      g.notifs.forEach(n=>{ctx.globalAlpha=Math.min(1,n.life/25);ctx.fillStyle="#000";ctx.fillText(n.text,n.x-cx+1,n.y-cy+1);ctx.fillStyle=n.color||C.gold;ctx.fillText(n.text,n.x-cx,n.y-cy);});ctx.globalAlpha=1;ctx.textAlign="left";

      // Area label
      const hallwayNames={mind:"🧠 Hall of Mind",air:"💨 Hall of Air",fire:"🔥 Hall of Fire",water:"💧 Hall of Water",earth:"🪨 Hall of Earth"};
      const trainingNames={mind:"🧠 Mind Training Grounds",air:"💨 Air Training Grounds",fire:"🔥 Fire Training Grounds",water:"💧 Water Training Grounds",earth:"🪨 Earth Training Grounds"};
      const arenaNames={mind:"🧠 Mind Arena",air:"💨 Air Arena",fire:"🔥 Fire Arena",water:"💧 Water Arena",earth:"🪨 Earth Arena"};
      const areaName=isHut?"🏠 Kote's Hut":isCave?"⛏ Secret Cave":g.inRiddleRoom?"🌳 Ancient Clearing":isMaze?`🌿 Entana Maze`:isGarden?"🌺 Gardens":
        g.area==="hall_hub"?"🏛 The Five Halls":
        g.area?.startsWith("hallway_")?hallwayNames[g.area.replace("hallway_","")]||"Hall":
        g.area?.startsWith("training_")?trainingNames[g.area.replace("training_","")]||"Training Grounds":
        g.area?.startsWith("arena_")?arenaNames[g.area.replace("arena_","")]||"Arena":
        g.area==="exam_hall"?"📜 Wicksworth's Exam Hall":
        g.area==="courtyard"?"🏰 Courtyard":g.area==="farm"?"☘ Kote's Farm":"🌲 Entana Forests";
      ctx.fillStyle="rgba(0,0,0,0.45)";ctx.fillRect(GW-220,VH-22,214,18);ctx.fillStyle="#bbb";ctx.font="11px 'Palatino Linotype',serif";ctx.fillText(areaName,GW-216,VH-9);

      setHud({hp:p.hp,maxHp:p.maxHp,mana:p.mana,maxMana:p.maxMana,xp:p.xp,xpToNext:p.xpToNext,level:p.level,hasBook:p.hasBook,equipped:p.equippedSpells,area:g.area,arenaPhase:g.arenaState?.phase});
      setInvD({consumables:[...p.consumables],quest:[...p.questItems]});
      animRef.current=requestAnimationFrame(loop);
    };

    function mazeT(g,dir){
      if(g.transitioning)return;const room=MAZE_ROOMS[g.mazeRoom];const p=g.player;
      // Room 0 south door → back out into the forest (lets the player retreat after entering the maze)
      if(g.mazeRoom===0&&dir==="down"&&g.mazeSecret===0&&!g.inRiddleRoom){
        doFade(g,"Back out of the maze...",()=>{
          g.inMaze=false;g.area="forest";g.map=FOREST;
          g.enemies=g.forestEnemies||mkEnemies();g.stones=g.forestStones||mkStones();g.pickups=g.forestPickups||mkPickups();
          g.arrows=[];g.spellProjectiles=[];g.shields=[];
          p.x=(FOREST.cols-2)*TILE;p.y=20*TILE;p.facing="left";g.cam={x:0,y:0};
        });return;}
      if(g.mazeSecret===1&&!g.inRiddleRoom){
        if(dir==="down"){g.mazeSecret=0;doFade(g,"Back to the crossroads...",()=>{const m=mkMazeMap(5);g.map=m;g.enemies=mkMazeEnemies(5);g.arrows=[];p.x=10*TILE;p.y=4*TILE;p.facing="down";g.cam={x:0,y:0};});return;}
        if(dir==="left"){g.mazeSecret=2;g.inRiddleRoom=true;doFade(g,"An ancient presence...",()=>{const m=mkRiddleMap();g.map=m;g.enemies=[];g.arrows=[];p.x=6*TILE;p.y=12*TILE;p.facing="up";g.cam={x:0,y:0};});return;}
        doFade(g,"The trees all look the same...",()=>{g.mazeRoom=0;g.mazeSecret=0;const m=mkMazeMap(0);g.map=m;g.enemies=mkMazeEnemies(0);g.arrows=[];p.x=10*TILE;p.y=13*TILE;p.facing="up";g.cam={x:0,y:0};
          playSFX("wrongpath");g.notifs.push({text:"Wrong path... back to the start",x:p.x,y:p.y-16,life:135,color:C.miss});});return;}
      if(g.inRiddleRoom){
        if(dir==="down"){g.inRiddleRoom=false;g.mazeSecret=1;doFade(g,"Returning...",()=>{const m=mkMazeMap("s0");g.map=m;g.enemies=mkMazeEnemies("s0");g.arrows=[];p.x=10*TILE;p.y=4*TILE;p.facing="down";g.cam={x:0,y:0};});return;}
        doFade(g,"The trees all look the same...",()=>{g.mazeRoom=0;g.mazeSecret=0;g.inRiddleRoom=false;g.inMaze=true;const m=mkMazeMap(0);g.map=m;g.enemies=mkMazeEnemies(0);g.arrows=[];p.x=10*TILE;p.y=13*TILE;p.facing="up";g.cam={x:0,y:0};
          playSFX("wrongpath");g.notifs.push({text:"Wrong path... back to the start",x:p.x,y:p.y-16,life:135,color:C.miss});});return;}
      if(g.mazeRoom===5&&dir==="up"&&g.mazeSecret===0){g.mazeSecret=1;doFade(g,"The path narrows...",()=>{const m=mkMazeMap("s0");g.map=m;g.enemies=mkMazeEnemies("s0");g.arrows=[];p.x=10*TILE;p.y=13*TILE;p.facing="up";g.cam={x:0,y:0};});return;}
      if(dir===room.correct){const next=g.mazeRoom+1;
        if(next>=MAZE_ROOMS.length){doFade(g,"The trees part...",()=>{g.inMaze=false;g.inGarden=true;g.area="garden";const m=mkGardenMap();g.map=m;g.enemies=[];g.arrows=[];p.x=2*TILE;p.y=7*TILE;p.facing="right";g.cam={x:0,y:0};});}
        else{doFade(g,"Deeper into the maze...",()=>{g.mazeRoom=next;const m=mkMazeMap(next);g.map=m;g.enemies=mkMazeEnemies(next);g.arrows=[];p.x=10*TILE;p.y=13*TILE;p.facing="up";g.cam={x:0,y:0};});}
      }else{doFade(g,"The trees all look the same...",()=>{g.mazeRoom=0;g.mazeSecret=0;const m=mkMazeMap(0);g.map=m;g.enemies=mkMazeEnemies(0);g.arrows=[];p.x=10*TILE;p.y=13*TILE;p.facing="up";g.cam={x:0,y:0};
        playSFX("wrongpath");g.notifs.push({text:"Wrong path... back to the start",x:p.x,y:p.y-16,life:135,color:C.miss});});}}

    animRef.current=requestAnimationFrame(loop);return()=>{if(animRef.current)cancelAnimationFrame(animRef.current);};
  },[phase,paused]);

  const startGame=useCallback((ch=0)=>{initGame(ch);},[initGame]);

  // Book 1 complete — Smedryk defeated, Council now hunts Kote directly.
  if(phase==="ch1complete")return(<div style={{width:GW,height:GH,background:"linear-gradient(180deg,#0a0a1e,#2a1a1e 55%,#3a1208)",display:"flex",flexDirection:"column",alignItems:"center",justifyContent:"center",fontFamily:"'Palatino Linotype',serif",color:C.gold,userSelect:"none",padding:40,textAlign:"center"}}>
    <div style={{fontSize:14,color:"#aaa",letterSpacing:6,marginBottom:16,textTransform:"uppercase"}}>End of Book One</div>
    <div style={{fontSize:42,marginBottom:24,textShadow:"0 0 20px rgba(255,160,40,0.5)"}}>The Pyre Marshal Falls</div>
    <div style={{fontSize:14,color:"#ccc",maxWidth:560,lineHeight:1.7,marginBottom:18,fontStyle:"italic"}}>
      Smedryk is no more. The first of the Five Heads has been broken in the very halls he came to burn.
    </div>
    <div style={{fontSize:14,color:"#ccc",maxWidth:560,lineHeight:1.7,marginBottom:18,fontStyle:"italic"}}>
      Wicksworth tends the rotunda. Word will travel before the candles relight. By morning, the remaining four will know the half-blood's name.
    </div>
    <div style={{fontSize:14,color:"#ccc",maxWidth:560,lineHeight:1.7,marginBottom:30,fontStyle:"italic"}}>
      Sixteen years of hiding are over. Whatever comes next, Kote will not face it alone — but he will face it.
    </div>
    <div style={{fontSize:11,color:"#777",letterSpacing:4,textTransform:"uppercase"}}>Book Two awaits.</div>
  </div>);

  return(
    <div style={{width:GW,height:GH,position:"relative",background:"#000",overflow:"hidden",userSelect:"none"}} tabIndex={0}>
      {phase==="title"&&<Title onStart={()=>{clearSave();
        // If they've seen the intro before, skip straight into gameplay. First-timers get the full cinematic.
        if(hasSeenIntro())startGame(0);else setPhase("intro");
      }} onContinue={(save)=>{loadFromSave(save);}} />}
      {phase==="intro"&&<Intro onComplete={()=>{markIntroSeen();startGame(0);}} />}
      {phase==="peaceful_dlg"&&<div style={{width:GW,height:GH,position:"relative",background:"linear-gradient(180deg,#2a2a3e,#1a1a2e)"}}>
        <TypeDlg lines={PEACEFUL_DLG} onComplete={()=>setPhase("gameplay")} /></div>}
      {phase==="exam"&&<ExamScreen onComplete={()=>{
        const g=gameRef.current;g.quests.examDone=true;
        setGameDlg(HALL_INTRO);g.area="hall_hub";g.map=HALL_HUB;g.enemies=[];g.arrows=[];
        g.player.x=6*TILE;g.player.y=18*TILE;g.player.facing="up";g.cam={x:0,y:0};
        // Auto-save: exam complete is a clean checkpoint — player just got to the academy hub.
        saveGame(g);
        setPhase("hall_explore");}} />}
      {(phase==="gameplay"||phase==="duel"||phase==="hall_explore"||phase==="choice")&&(<>
        <HUD p={hud} weapon={weapon} />
        <canvas ref={canvasRef} width={GW} height={VH} style={{display:"block",marginTop:HUD_H}} />
        {showInv&&<InvOverlay inv={invD.consumables} quest={invD.quest} weapon={weapon}
          spells={gameRef.current?.player?.unlockedSpells||["mind_l1"]}
          equipped={gameRef.current?.player?.equippedSpells||["mind_l1",null]}
          equipment={gameRef.current?.player?.equipment||DEFAULT_EQUIPMENT}
          onUse={useItem} onEquip={equipSpell} onClose={()=>setShowInv(false)} />}
        {showRiddle&&<RiddleOv onClose={()=>setShowRiddle(false)} />}
        {showPause&&<PauseMenu onResume={()=>setShowPause(false)} onReset={doReset}
          onInventory={()=>{setShowPause(false);setShowInv(true);}}
          onSave={()=>{const g=gameRef.current;if(!g)return false;return saveGame(g);}}
          onChapter={ch=>{setShowPause(false);switchTrack(null);clearSave();startGame(ch);}} />}
        {showDeath&&<DeathScreen onContinue={doRespawn} />}
        {showTreeRiddle&&<RiddleInput onCorrect={()=>{setShowTreeRiddle(false);const g=gameRef.current;if(g&&!g.quests.bookObtained){g.quests.bookObtained=true;addI(g.player,"book_of_knowledge");playSFX("reward");setGameDlg(BOOK_DLG);}}} onClose={()=>setShowTreeRiddle(false)} />}
        {phase==="choice"&&<ChoiceScreen onDuel={()=>{const g=gameRef.current;g.quests.duelChoice="duel";g.area="courtyard";g.map=COURTYARD;g.enemies=mkDuelEnemy();g.player.x=8*TILE;g.player.y=10*TILE;g.player.facing="right";g.cam={x:0,y:0};
          setGameDlg(DUEL_INTRO);setPhase("duel");}}
          onPeaceful={()=>{const g=gameRef.current;g.quests.duelChoice="peaceful";setPhase("peaceful_dlg");}} />}
        {arenaPopup&&<ArenaPopup popup={arenaPopup}
          onReady={()=>{const g=gameRef.current;if(g?.arenaState){g.arenaState.phase="running";g.player.hp=g.player.maxHp;g.player.mana=g.player.maxMana;}setArenaPopup(null);clearMoveKeys();}}
          onReset={()=>{resetArenaWave();clearMoveKeys();}}
          onInventory={()=>{setShowInv(true);}}
          onExit={()=>{const g=gameRef.current;if(!g)return;
            // Bail out: drop arena state, kick player back to the training grounds south door.
            const el=(g.area||"").replace("arena_","");
            g.arenaState=null;g.area="training_"+el;g.inHall=el;
            const hm=mkTrainingGround(el);g.map=hm;g.player.x=9*TILE;g.player.y=(hm.rows-4)*TILE;g.player.facing="down";g.cam={x:0,y:0};
            g.enemies=[];g.arrows=[];g.spellProjectiles=[];g.shields=[];g.webs=[];
            setArenaPopup(null);clearMoveKeys();}} />}
        {/* Quick-reset button — visible during any arena's running wave so the player doesn't have to fail to retry. */}
        {hud.area?.startsWith("arena_")&&hud.arenaPhase==="running"&&!arenaPopup&&
          <div onClick={resetArenaWave} style={{position:"absolute",top:HUD_H+8,right:10,zIndex:18,padding:"6px 14px",border:`1px solid ${C.gold}`,color:C.gold,background:"rgba(8,8,18,0.85)",cursor:"pointer",fontSize:12,fontFamily:"'Palatino Linotype',serif",borderRadius:4,letterSpacing:2,textTransform:"uppercase",userSelect:"none"}}
            onMouseEnter={e=>{e.target.style.background="rgba(255,215,0,0.18)";}}onMouseLeave={e=>{e.target.style.background="rgba(8,8,18,0.85)";}}
          >↺ Reset Wave</div>}
        {fadeText&&<FadeOverlay text={fadeText} />}
        {gameDlg&&<TypeDlg lines={gameDlg}
          onLineChange={(idx)=>{
            // Per-line side effects baked into the dialogue line itself. Today: spell unlock on the
            // element-response narrator beat — fires the reward SFX + a floating "✦ SPELL UNLOCKED ✦"
            // notification right when the elemental decoration "responds" to Kote, not at dialogue end.
            const line=gameDlg?.[idx];
            if(line?.unlocksSpell){
              const g=gameRef.current;if(!g)return;const p=g.player;
              if(!p.unlockedSpells.includes(line.unlocksSpell)){
                p.unlockedSpells.push(line.unlocksSpell);
                if(!p.equippedSpells[1]&&line.unlocksSpell!==p.equippedSpells[0])p.equippedSpells[1]=line.unlocksSpell;
                playSFX("reward");
                const sp=SPELLS[line.unlocksSpell];
                if(sp)g.notifs.push({text:`✦ ${sp.name.toUpperCase()} UNLOCKED ✦`,x:p.x,y:p.y-30,life:240,color:C.gold});
              }
            }
          }}
          onComplete={()=>{setGameDlg(null);
          const g=gameRef.current;
          // Marcus confrontation closed → fire the choice screen
          if(g?.area==="courtyard"&&g?.quests?.marcusTalked&&!g?.quests?.duelChoice){setPhase("choice");}
          // Wicksworth's in-hall greeting closed → cut away to the exam screen (Q1).
          if(g?.area==="exam_hall"&&g?.quests?.examIntroDone&&!g?.quests?.examDone){setPhase("exam");}
          // Duel win → return to walkable courtyard (player walks east to exam hall)
          if(phase==="duel"&&g?.enemies?.every(e=>!e.alive)){setPhase("gameplay");}
          // Smedryk cinematic chain: Wicksworth reveal → arrival → spawn boss → (fight) → victory → ch1complete
          if(g?.cinematicStage==="wicks"){g.cinematicStage="arrival";setTimeout(()=>setGameDlg(SMEDRYK_ARRIVAL),200);}
          else if(g?.cinematicStage==="arrival"){
            g.cinematicStage="fight";g.quests.wicksworthRevealed=true;g.quests.bossPending=false;g.bossBarrier=true;
            // Snapshot consumables BEFORE the fight starts — restored on respawn so trying-again
            // doesn't punish the player by burning through their potions on each death.
            g.bossInvSnapshot=g.player.consumables.map(c=>({...c}));
            // Spawn Smedryk in the hub at the south arch — drops in dramatically
            const d=EDEFS.smedryk;
            g.enemies=[{id:0,type:"smedryk",x:12*TILE,y:17*TILE,w:d.w,h:d.h,hp:d.hp,maxHp:d.hp,alive:true,
              dir:Math.PI*1.5,moveTimer:30,flashTimer:0,staggerTimer:0,chasing:true,homeX:12*TILE,homeY:17*TILE,
              aggroRange:400,shootTimer:30,slamTimer:60,phase:1,
              // Cinder spawn cooldown + count tracker — MUST be initialized to numbers, not undefined.
              // The cinder-spawn check uses `cinderCD<=0` which evaluates undefined as false (NaN),
              // so first-playthrough cinders never spawned. Respawn worked because doRespawn re-set these to 0.
              cinderCD:0,lastCinderCount:0}];
            playSFX("damage");
          }
          else if(g?.cinematicStage==="victory"){g.cinematicStage=null;setPhase("ch1complete");}
        }} />}
        <div style={{position:"absolute",bottom:4,left:10,color:"rgba(255,255,255,0.22)",fontSize:10,fontFamily:"monospace"}}>
          WASD Move · E/Q Spells · F Melee · I Inventory · Shift Dodge · M Mute · P Pause</div>
      </>)}
      <style>{`@keyframes fadeInOut{0%{opacity:0}20%{opacity:1}80%{opacity:1}100%{opacity:0}}`}</style>
    </div>);
}