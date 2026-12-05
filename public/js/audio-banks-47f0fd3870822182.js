const makotoLines={"start":["/js/makoto-voice/6520956ab5f8d6fd/cn_019.mp3"],"faceEnemy":["/js/makoto-voice/4f6a187b0ec6989d/cn_020.mp3"],"select":["/js/makoto-voice/b51e039a0f0e59c0/cn_021.mp3","/js/makoto-voice/f97e8ee04dc41f66/cn_022.mp3"],"place":["/js/makoto-voice/2b330f9d0a91e129/cn_023.mp3","/js/makoto-voice/6bf959cb14def3e6/cn_024.mp3"],"skill1":["/js/makoto-voice/2a1dc2ffedf8a54a/cn_025.mp3"],"skill2":["/js/makoto-voice/07c4ff94f6a2fc31/cn_026.mp3"],"skill3":["/js/makoto-voice/2225b7846137a11f/cn_027.mp3"],"skill4":["/js/makoto-voice/e5bdf185c78d1a89/cn_028.mp3"],"resultFour":["/js/makoto-voice/7ef229c6835454d4/cn_029.mp3"],"resultThree":["/js/makoto-voice/77c8ea40d94a3278/cn_030.mp3"],"resultTwo":["/js/makoto-voice/bf5ac6e7ac79827d/cn_031.mp3"],"resultLose":["/js/makoto-voice/6e4110775d46e9d3/cn_032.mp3"]};
const WIS='char_1035_wisdel', PERSONA='char_4217_makoto', switchSounds={"cast": "/js/battle-sound/b_char_atkboost-switch-bab95b95aeebc698.mp3", "fire": "/js/battle-sound/p_atk_dkmrcaygnfr_s-switch-2fc62d2056de13b3.mp3", "hit": "/js/battle-sound/p_imp_dkmrcaygn_s-switch-e1c932ef1486b549.mp3", "blast": "/js/battle-sound/p_imp_dkmrcaynmb-switch-eba518eb209f64e0.mp3", "change": "/js/battle-sound/p_skill_pskptldr-switch-fe3ee9fd4a431627.mp3", "dark": "/js/battle-sound/p_skill_pskptldrflda-switch-c7dd898eb3a539d5.mp3", "light": "/js/battle-sound/p_skill_pskptldrfldh-switch-df5175debe034e57.mp3"};
const KAL='char_1052_kalts2', kalClips={"normal": "/js/kal-audio/p_atk_khlrftcrfr_n-trio-ea563cddfa21491d.mp3", "damageShot": "/js/kal-audio/p_atk_khlrftcrdfr_h-trio-d9e78cd008ff9253.mp3", "healShot": "/js/kal-audio/p_atk_khlrftcrhfr_h-trio-982719baec97f5d3.mp3", "damageHit": "/js/kal-audio/p_imp_khlrftcrd_h-trio-d28756cb448c020a.mp3", "healHit": "/js/kal-audio/p_imp_khlrftcrh_h-trio-bb70b3d5ed57a341.mp3", "transportShot": "/js/kal-audio/p_atk_khlrftcrfr_s-trio-34d99377424d4128.mp3", "depart": "/js/kal-audio/p_atk_khlrftcrfls-trio-e2a3fb81c0dbfd2f.mp3", "land": "/js/kal-audio/p_imp_khlrftcrfls-trio-9ca50efdd904c541.mp3", "cast2": "/js/kal-audio/p_skill_khlrftcr_h-trio-1253cf63c1d2b7f4.mp3", "cast3": "/js/kal-audio/p_skill_khlrftcr_s-trio-fcbc90c8457977ec.mp3"};
const wolfClips={"launch": "/js/wolf-sounds/453fb0487f1d573c/p_atk_whtolfdrksltr_s.mp3", "arrive": "/js/wolf-sounds/7bc0a72c3253328a/p_imp_whtolfdrksltr_s.mp3", "bite": "/js/wolf-sounds/0570fbe138672ce7/p_imp_whtolfdrkslfnl_s.mp3", "mark": "/js/wolf-sounds/2425d9c1f8352f23/p_imp_whtolfdrkslfnlmrk.mp3"};
import {packUnit, packEvent, warmPack} from '/js/packSkillAudio-10afcabbb3387e.js';
import {baseCharId} from '/js/assets.js';
// Audio manager (Web Audio): BGM per phase, UI SFX, per-unit battle SFX, operator battle voice. Never throws.
//
// Sources: data/assets.json → audio (docs/ASSETS.md):
//   bgm { lobby, prep, combat, combatAlts?: [ {intro?, loop}, … ], boss: { intro?, loop } },
//   bossBgm { [bossId]: { intro?, loop } },
//   voice { [charId]: { start, faceEnemy, select, place, skill1…skill4, squad, squadFirst, result*, gacha } },
//   voiceJp / voiceEn / voiceKr / voiceNative { [charId]: { …the same slots } } (日本語 / English / 한국어 / the
//   operator's own-language dub; settings 语音语言 and the per-operator override; see voiceLine / VOICE_TREES),
//   sfx.ui { click, buy, sell, refresh, freeze, levelup, merge, equip, ready, timer, yourTurn, … },
//   sfx.battle { deploy, tokenDeploy, charDie, tokenDie?, enemyDie, enemyHit, heal, killCoin, … },
//   sfx.units { [charId|tokenId|enemyId]: { attack?, hit?, skill?, die?, born?, mix?: { [role]: { p?, vol? } } } }.
//
// - The AudioContext is created on the first user gesture (pointerdown/keydown/touchend), so browsers
//   never block or warn; everything requested before that is remembered (BGM) or dropped (SFX).
// - Channels: master → { bgm, sfx, voice } gains; volumes from settings (0..1) + mute. Tab hidden ⇒ suspend.
// - BGM: `intro` then `loop` (1 s crossfade); switching tracks fades out/in (0.8 s). The same loop URL
//   keeps playing across phases (prep and combat share a track). While the music is silent — muted, or the BGM volume
//   at 0 — no track is downloaded (≈ 14 MB a match): the wanted one is remembered, another one playing stops, and the
//   track the screen wants then starts once the music is audible again (`setVolumes`; host bandwidth, layer 0).
// - 开战 BGM: `bgm.combatAlts` are the mode's own battle tracks (塞壬唱片 骑士之日 / 无畏者). The track is fixed per
//   round, not drawn: 无畏者 through rounds 1–7 and 骑士之日 from round 8 on (`combatTrackFor`, the official
//   schedule), so every client of a match hears the same one, a fight never switches track halfway through and the
//   联防 that follows a 作战 keeps its round's track.
// - 干员战斗语音 (`audio.voice`, user request): an operator says the official line of the moment it is in —
//   行动出发 start, 行动开始 faceEnemy, 部署 place, 作战中1-4 skillN and the settlement's 结算 result* (battle-only),
//   and 选中干员 select whenever the player taps an operator — in the prep, the shop and the hand too (the owner's
//   request of 2026-10-08 「添加一下干员点击上去的语气一样的语音」, which lifts 2026-10-03's 「整备阶段不需要干员语音」 for
//   this line only). Voices are seconds long and a battle deploys eight
//   operators, then fires dozens of skills, so they run on their own channel (own gain, settings 干员语音) through
//   VoiceGate: one line at a time, a global gap, a per-unit per-slot cooldown, and a higher-priority line taking the
//   channel over — the official scheduling of `audio_data.json battleVoice.voiceTypeOptions` (a tap's 选中 line skips
//   the gap: VOICE_TAP_SLOTS). Dubs: 中文 `audio.voice` (default), 日本語 `audio.voiceJp`, English `audio.voiceEn`,
//   한국어 `audio.voiceKr` and the operator's own-language dub `audio.voiceNative` (settings 语音语言, the 本土语言
//   switch and the per-operator override; not tied to the interface language). A line the chosen tree or the host
//   lacks falls back to the Chinese file of the same name (voiceLine).
// - Battle SFX from `b.ev` tuples (`handleBattleEvents`): attack / hit use their official bank's maxSoundAllowed,
//   popOldest, and the played file's minPitch / maxPitch / delay (audio_data.json, #680). Aliases share a pool; distinct
//   banks sharing a file do not. [ASSUMED] The remake's MAX_VOICES ceiling, 160 ms per-unit cooldown and 45 ms per-URL
//   gap remain on top to guard high game speeds; sounds without pool metadata keep the legacy two-copy cap.
//   A `['skill', id, 1]` that arrives before its
//   unit is known is held and played once the unit is tracked (`pendingSkill`): a unit that casts inside its own deploy
//   tick emits that first cue before its `['spawn', unitInfo]`, and dropping it left the one cast silent while every
//   later one played (GitHub PR #292 by @LimitlessHPPK).
// - Impact sounds (user playtest #4 item 6): a 'dmg' plays the `hit` sound of the unit whose hostile attack ('atk' on a
//   unit of the other side) aimed at the target — once, within IMPACT_WINDOW_MS, and only for phys / arts / true damage.
//   A heal "attack" ('atk' of a healer on an ally, chain heals) never makes the healer the author of the next damage
//   on that ally (纯烬艾雅法拉's heals made every later hit on a healed ally ring her impact sound), element gauge fills
//   and DoTs play none, and a chain bounce ('chain' / 'chainHeal': its first id is the previous target) plays no attack
//   sound of that target. An operator's attack / hit sound that is a skill-mode file of its own (official names end in
//   `_n` for the normal attack, `_d` / `_h` / `_s` for its skill modes — the manifest picked 纯烬艾雅法拉's S3 impact
//   p_imp_gtshpbrnch_s as her `hit`) never plays for a normal attack (normalAttackSfx).
// - The attack sound of the RUNNING skill (`attacks`, 技能1 / 2 / 3 = `_d` / `_h` / `_s`): an operator whose every attack
//   belongs to a skill mode has no normal attack bank at all — 司霆惊蛰 (解放者: she only attacks while a skill runs) was
//   completely silent when she attacked (report 「三技能攻击没有音效」). The manifest then carries that mode's own file
//   per skill index (`attacks`, tools/assets/audio.mjs pickModeAttacks) and it plays while the skill is active, from the
//   `['skill', id, 1]` / `0` events; a unit with a normal bank too (能天使 S2 过载模式, 史尔特尔 S2) keeps that bank
//   outside the skill. Being the official file of that very skill, it is not the normalAttackSfx case above.
// - …and its impact (`hits`): a mode's swing is not always the whole difference — 赤刃明霄陈 S3's slashes swing
//   p_atk_hljdswd_s AND land p_imp_hljdswd_s, while her normal attack uses p_atk_hljdswd_n / p_imp_hljdswd_n
//   (report 「开启三技能后斩击音效应该和普通攻击不一样」). Same mechanism and the same window: the `hit` of an attack
//   aimed while the skill ran — the attacker's state travels with `lastAttacker`.
// - The official bank mix of a unit's own attack / hit / die / born sound (`mix`, tools/assets/audio.mjs bankMix; community
//   report #30): it plays with chance `p` — 猎狗pro / 深池侦察犬's attack bank is 80 % silence, so they bark on about one
//   attack in five (never replaced by the generic enemy sound) — at its base gain × `vol`, capped at 1: an official volume
//   below 1 is quieter (妖怪's 0.7), none is louder than before (unitGain).
// - Deaths/deployments follow the official per-class defaults (unitSoundClass): only operators play the
//   operator-knocked-down sound; summons use the token sounds; a summon used up by its own effect (fx `consumed`,
//   香槟炸弹) plays its impact sound instead of a death sound.
// - A prep piece that plays its Start clip again (render/units.js land(), PR #416: the round start's replay of the own
//   board, a purchase, a move onto or across the board) makes its battle deploy sound once (`deployCue`): the same file
//   and gain through the SFX channel's volume and mute, in its own voices (LAND_VOICES) instead of the battle limiter —
//   a full pool hands the oldest landing's voice to the newest, so every piece of the chain is heard.
// - Buffers are fetched once and cached (LRU); failed fetch/decode ⇒ silent (logged once as a warning). A cosmetic
//   plugin's sound that fails (DESIGN §32 P1a) is reported (`onFailed`, main.js: the cosmetic layers — its entry falls
//   back to the art beneath it) and the entry the manifest names then plays instead, once: the BGM track, the voice line
//   of the same slot, the same UI / battle / unit sound, the bond cue (`fellBack`). When the manifest changes under the music (a room's
//   set arriving, a personal plugin switched — main.js), the screen's track plays again if its URLs changed
//   (`refreshBgm`; the same loop keeps playing).
//
// `bgmKeyFor(route, pub)` picks the track for the current screen/phase (main.js calls `audio.install()`,
// which follows the store).

import { sanitizeVoiceOverrides, voiceLangFor, VOICE_LANGS, VOICE_TREES, VOICE_PICKS } from '/js/voicePrefs.js';
export { VOICE_TREES } from '/js/voicePrefs.js';
import { installLeakMusic } from '/js/leakMusic.js';
import { PHASE, UF } from '/client-shared/constants.js';
import { mediaUrl } from '/js/media.js';
import { unhashedUrl } from '/client-shared/assetPaths.js';

const MAX_VOICES = 8;
// [ASSUMED] Remake anti-spam intervals, retained at high game speeds; not official audio pool parameters (#680).
const UNIT_COOLDOWN_MS = 160;
const URL_GAP_MS = 45;
const MAX_PER_URL = 2;
// [ASSUMED] Bound decoding/delayed attack requests independently of playing voices (#680 review). Stalled URLs
// keep one decode subscriber across field changes; only the latest request per bank/unit waits for that decode.
const POOL_PENDING_MAX = 64;
const POOL_DECODE_MAX_MS = 2500; // [ASSUMED] Older undecoded attacks are obsolete, like the impact attribution window.
/**
 * 漏怪: the original Arknights exit alarm (`sfx.battle.leak`, `battle/b_ui/b_ui_alarmenter`) runs **1.44 s**, and the
 * official bank is a one-shot: `battle.ON_ENEMY_REACHED_EXIT` carries `maxSoundAllowed: 1` with `popOldest: true` on the
 * `Battle_UI_Important` mixer, i.e. **never two at once** (a new escape replaces the one still ringing). We keep the
 * "never two at once" half and leave the rest of the cue alone: leaks closer together than the cue is long are the same
 * disaster and share one alarm, so a line that breaks costs one clear ring per 1.5 s instead of a stutter of restarts.
 * (The SFX limiter still applies on top.)
 */
const LEAK_SFX_GAP_MS = 1500;
const LOW_MEM_AUDIO = typeof navigator !== 'undefined' && (/Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent) || (Number(navigator.deviceMemory) > 0 && Number(navigator.deviceMemory) <= 4));
const BUFFER_CACHE = LOW_MEM_AUDIO ? 72 : 120;
/** Decoded-PCM budget of the buffer cache beside its entry count: a voice line decodes to 0.4–1.3 MB (see _buffer). */
const BUFFER_BYTES = (LOW_MEM_AUDIO ? 18 : 32) * 1024 * 1024;
/**
 * An idle buffer above this much PCM is a music track (≈ 44 s of 48 kHz stereo; a voice line is 0.4–1.3 MB): when the
 * budget is over, such tracks leave first, before the LRU walk would flush the small sounds older than them (_trimBuffers).
 * [ASSUMED] The line (a quarter of the budget) is a remake choice, no official counterpart.
 */
const BIG_BUFFER = BUFFER_BYTES / 4;
/** Decoded PCM bytes of an AudioBuffer (float32 per channel). */
const pcmBytes = (buf) => (buf?.length || 0) * (buf?.numberOfChannels || 1) * 4;
/** The URL scheme of the player's own lobby track (setLobbyTrack): never fetched, the bytes come from this browser. */
export const LOCAL_BGM = 'local-bgm:';
const XFADE_S = 1;
const FADE_S = 0.8;
/** Voice: shortest gap between two lines, and the crossfade of a higher-priority line taking the channel (official 0.1 s). */
const VOICE_GAP_MS = 1200;
const VOICE_XFADE_S = 0.1;
/** 'atk' projectile kinds whose first id is the previous bounce target (sim ai.js), not the attacker. */
const CHAIN_KINDS = new Set(['chain', 'chainHeal']);
/** 'dmg' types that are an attack's impact (element gauge fills / 元素伤害 carry the element's name instead). */
const IMPACT_TYPES = new Set(['phys', 'arts', 'true']);
/** A 'dmg' later than this (real ms) after the attack aimed at the target is not that attack's impact. */
const IMPACT_WINDOW_MS = 2500;
/** Casts held for a unit that is not tracked yet (`pendingSkill`): a hold per unit of a field, never more than this. */
const PENDING_SKILL_MAX = 64;
/**
 * Prep landing sounds (deployCue, PR #416) at once: their own pool, apart from the battle limiter. A landing over the cap
 * takes the oldest landing's voice (it fades out in LAND_STEAL_S) instead of being dropped — 192 of the 210 operators
 * land with the same 1.41 s b_char_set and the round start lands one every 50 ms, so the battle rule (≤ 2 copies of a
 * file, the rest dropped) left all but the first two silent. 3: at the replay's 50 ms rhythm every copy still rings for
 * 150 ms before it is taken over — b_char_set's attack, its loudest part, lies in its first 100 ms, and b_char_tokenset
 * (0.5 s) has 95 % of its energy in 150 ms — while three copies sum at most one more than the battle's two; a fourth would
 * add ~2.5 dB of level to a dense chain and no further attack. [ASSUMED] (no source gives the official cap: its born bank
 * allows any number of copies).
 */
export const LAND_VOICES = 3;
/** Seconds a landing sound taken over by a newer one fades out (a hard stop clicks). */
const LAND_STEAL_S = 0.03;
/** Official operator sound files of a skill mode: `…_d` / `…_h` / `…_s` (+ digits) — the normal attack's end in `_n`. */
const SKILL_MODE_FILE = /_(d|h|s)\d*\.mp3$/i;

// ---- pure helpers (unit-tested) -----------------------------------------------------------------------

// The 0.3.3 engine puts a slash's resolved damage before its named area effect in
// the same event batch. A stored slash uses the redeploying ally as its caster.
function silverAshSlash(events, end, caster, units) {
  let hit = false;
  for (let i = end - 1; i >= 0; i--) {
    const prev = events[i];
    if (!Array.isArray(prev)) continue;
    const [type, id] = prev;
    if (type === 'dmg' && prev[3] === 'phys' && prev[2] > 0 && units.get(id)?.side === 'enemy') hit = true;
    if (type === 'skill' && id === caster && prev[2]) return { inherited: false, hit };
    if (type === 'deploy' && id === caster) return { inherited: true, hit };
    if (type === 'fx' && id === 'aoe' && prev[4]?.id === caster && prev[4]?.skill === 'svash2') {
      return { inherited: true, hit }; // a second stored charge on the same redeploy
    }
    if (type === 'atk' || type === 'skill' || type === 'deploy') break;
  }
  const source = units.get(caster);
  return { inherited: source?.def !== 'char_1045_svash2' || source.skillIndex !== 1, hit: false };
}

// Resolve the equipped slot before its generic sound. A skin with only normal attacks still shares
// the operator's registered skill-mode attack. The fallback is always for the same battle event.
// Only fill empty slots. Keep the version's overrides, mixes and language-specific casts.
const additional = {"char_003_kalts":{"skills":{"2":"/custom-audio/ops1205/0cf02db74580b6b0/p_skill_mon3trburst.mp3"}},"char_010_chen":{"hits":{"0":"/custom-audio/ops1205/e0568f7b788ddbfe/p_imp_blunt_h.mp3"},"skills":{"1":"/custom-audio/ops1205/860ae9e56994cba9/p_skill_chixiaobadao.mp3","2":"/custom-audio/battle/812de4c47071959b/b_char_atkboost.mp3"}},"char_017_huang":{"attacks":{"0":"/custom-audio/ops1205/9fde89ad07627462/p_atk_chainsaw_n.mp3"},"hits":{"0":"/custom-audio/ops1205/cdf4f162a0c793a3/p_imp_chainsaw_n.mp3","1":"/custom-audio/ops1205/cdf4f162a0c793a3/p_imp_chainsaw_n.mp3","2":"/custom-audio/ops1205/cdf4f162a0c793a3/p_imp_chainsaw_n.mp3"}},"char_1012_skadi2@iteration#2":{"skills":{"0":"/custom-audio/ops1205/6cf1f5602c230e15/p_skill_samegoaldiffways.mp3","1":"/custom-audio/ops1205/d0bb968d68f2a814/p_skill_burningdarkness.mp3","2":"/custom-audio/ops1205/e090c1f291c9e679/p_skill_tidesurging.mp3"}},"char_1015_aglna2":{"hits":{"0":"/custom-audio/ops1205/63927cca6f6fbf5c/p_imp_arstrnstf_d.mp3","1":"/custom-audio/ops1205/3ebe91fb93ae7c89/p_imp_arstrnstf_h.mp3","2":"/custom-audio/ops1205/39f3b570505b5e47/p_imp_arstrnstf_s.mp3"}},"char_1016_agoat2":{"hits":{"0":"/custom-audio/ops1205/482e94f8349de984/p_imp_gtshpbrnch_d.mp3","1":"/custom-audio/ops1205/482e94f8349de984/p_imp_gtshpbrnch_d.mp3"},"skills":{"1":"/custom-audio/ops1205/b8397d9995990470/p_skill_gtshpbrnch_h.mp3"}},"char_1019_siege2":{"attacks":{"0":"/custom-audio/ops1205/491753f4e0c5cbb4/p_imp_sphkgjmphmr.mp3"},"skills":{"1":"/custom-audio/battle/812de4c47071959b/b_char_atkboost.mp3"}},"char_1020_reed2":{"hits":{"1":"/custom-audio/ops1205/313095626f367812/p_imp_firespear_d.mp3","2":"/custom-audio/ops1205/08af0e5986c322d4/p_imp_firespear_h.mp3"}},"char_1021_kroos2":{"hits":{"0":"/custom-audio/ops1205/12aac3b29c45c2e1/p_imp_crossbow_n.mp3","1":"/custom-audio/ops1205/4ee7e0db6259ab4d/p_imp_krossbow_h.mp3"}},"char_1027_greyy2":{"skills":{"0":"/custom-audio/battle/812de4c47071959b/b_char_atkboost.mp3"}},"char_1028_texas2":{"hits":{"2":"/custom-audio/ops1205/e3d0a7433c4c5c27/p_imp_reticentsword_s.mp3"}},"char_102_texas":{"hits":{"1":"/custom-audio/ops1205/bc05ab717916ea7a/p_imp_sword_n.mp3"},"skills":{"0":"/custom-audio/ops1205/cf88bd6d5c2f17bc/b_char_getcast.mp3","1":"/custom-audio/ops1205/fe21b539390e0cc6/p_skill_swordrain.mp3"}},"char_1031_slent2":{"hits":{"0":"/custom-audio/ops1205/4f6c199a0497c7be/p_imp_slbless_d.mp3","1":"/custom-audio/ops1205/aade285f7fe0e004/p_imp_slbless_h.mp3","2":"/custom-audio/ops1205/d8cc875ab708233f/p_imp_slbless_s.mp3"},"skills":{"0":"/custom-audio/battle/812de4c47071959b/b_char_atkboost.mp3","1":"/custom-audio/battle/812de4c47071959b/b_char_atkboost.mp3","2":"/custom-audio/battle/812de4c47071959b/b_char_atkboost.mp3"}},"char_1032_excu2@sanrio#2":{"attack":{"-1":"/custom-audio/battle/8505eaea53244a44/p_atk_shotgunx_n_sanrio_2.mp3"},"attacks":{"0":"/custom-audio/battle/fa23d987301812a1/p_atk_shotgunx_d_sanrio_2.mp3","1":"/custom-audio/battle/f1da580f1b87d231/p_atk_shotgunxfr_h_sanrio_2.mp3","2":"/custom-audio/battle/fa688483d96b8532/p_atk_shotgunx_s_sanrio_2.mp3"},"skills":{"0":"/custom-audio/battle/812de4c47071959b/b_char_atkboost.mp3","1":"/custom-audio/battle/812de4c47071959b/b_char_atkboost.mp3","2":"/custom-audio/battle/812de4c47071959b/b_char_atkboost.mp3"}},"char_1033_swire2":{"skills":{"2":"/custom-audio/battle/812de4c47071959b/b_char_atkboost.mp3"}},"char_1034_jesca2":{"hits":{"0":"/custom-audio/ops1205/932c34ce78a296a8/p_imp_pistolup_d.mp3","1":"/custom-audio/ops1205/932c34ce78a296a8/p_imp_pistolup_d.mp3"}},"char_1035_wisdel":{"attacks":{"0":"/custom-audio/ops1205/ae68cc32af401c05/p_atk_dkmrcaygnfr_d.mp3"},"hits":{"0":"/custom-audio/ops1205/28698bd3c9443032/p_imp_dkmrcaygn_d.mp3","1":"/custom-audio/ops1205/9bd85fe81d369250/p_imp_dkmrcaygn_h.mp3"}},"char_1036_fang2":{"attacks":{"0":"/custom-audio/ops1205/26434c0206ab7544/p_atk_spsquar_d.mp3"},"hits":{"0":"/custom-audio/ops1205/18acebe96d15b19f/p_imp_spsquar_d.mp3"}},"char_1037_amiya3":{"attacks":{"0":"/custom-audio/ops1205/fbdca75885c2e81b/p_atk_amdermicfr_n.mp3"},"hits":{"0":"/custom-audio/ops1205/73d5e8b6b173f33e/p_imp_amdermic_n.mp3"},"skills":{"0":"/custom-audio/battle/812de4c47071959b/b_char_atkboost.mp3"}},"char_1038_whitw2":{"hit":{"-1":"/custom-audio/ops1205/0f40880b304c6c98/p_imp_whtolfdrksl_d.mp3"},"hits":{"0":"/custom-audio/ops1205/0f40880b304c6c98/p_imp_whtolfdrksl_d.mp3","1":"/custom-audio/ops1205/7a0063c6bb934625/p_imp_whtolfdrksl_h.mp3","2":"/custom-audio/ops1205/0f40880b304c6c98/p_imp_whtolfdrksl_d.mp3"}},"char_1039_thorn2":{"attacks":{"0":"/custom-audio/ops1205/f1f0b58708b4939f/p_atk_trshldacys_d.mp3"},"hits":{"2":"/custom-audio/ops1205/749f8e030ec4fc28/p_imp_trshldacy_n.mp3"}},"char_103_angel":{"attacks":{"0":"/custom-audio/ops1205/1e32281b07b5b6d8/p_atk_smg_h.mp3"},"skills":{"1":"/custom-audio/battle/812de4c47071959b/b_char_atkboost.mp3","2":"/custom-audio/battle/812de4c47071959b/b_char_atkboost.mp3"}},"char_1040_blaze2":{"hits":{"0":"/custom-audio/ops1205/fa10a1369142d04b/p_imp_hcnsrfr_d.mp3","1":"/custom-audio/ops1205/461b67fa5174f08f/p_imp_hcnsrfr_h.mp3","2":"/custom-audio/ops1205/7832eee9e432f4e3/p_imp_hcnsrfr_s.mp3"},"skills":{"0":"/custom-audio/ops1205/ad0a84af1b27ffcd/p_atk_hcnsrfr_d.mp3"}},"char_1041_angel2":{"attacks":{"1":"/custom-audio/ops1205/20cb3a1f97196ccc/p_atk_tlsrhgn_n.mp3"},"hits":{"1":"/custom-audio/ops1205/21e50c5d2166db5d/p_imp_tlsrhgn_h.mp3"},"skills":{"0":"/custom-audio/battle/812de4c47071959b/b_char_atkboost.mp3","1":"/custom-audio/ops1205/11c248c5ce269bf0/p_atk_tlsrhgn_h.mp3","2":"/custom-audio/battle/812de4c47071959b/b_char_atkboost.mp3"}},"char_1042_phatm2":{"attacks":{"0":"/custom-audio/ops1205/4f8ffeb68adecce7/p_atk_oprdmgrc_d.mp3"},"hits":{"0":"/custom-audio/ops1205/6de4ca0c6f7ca20f/p_imp_oprdmgrc_d.mp3"}},"char_1045_svash2":{"skills":{"0":"/custom-audio/ops1205/5fa02d66b86c8e2a/p_atk_snwlprdg_d.mp3","1":"/custom-audio/ops1205/89307ae0bc0b07a2/p_skill_snwlprdg_h.mp3","2":"/custom-audio/ops1205/645e5f27150b17d3/p_skill_snwlprdg_s.mp3"}},"char_1046_sbell2":{"hits":{"0":"/custom-audio/ops1205/c7f8dff040a46568/p_imp_swlprdbl_n.mp3","1":"/custom-audio/ops1205/c7f8dff040a46568/p_imp_swlprdbl_n.mp3"},"skills":{"1":"/custom-audio/ops1205/cfa1c6f64b53a6cb/p_skill_swlprdbl_h.mp3"}},"char_1047_halo2":{"attacks":{"1":"/custom-audio/ops1205/bdb3aff9d242e4bb/p_atk_strbsvr_h.mp3"},"hits":{"0":"/custom-audio/ops1205/071bdbcd9898e363/p_imp_strbsvr_d.mp3","2":"/custom-audio/ops1205/3d680f6bc4ede2d1/p_imp_strbsvr_s.mp3"}},"char_1050_chen3":{"hits":{"1":"/custom-audio/ops1205/dd2a65148969fc8f/p_imp_hljdswd_h.mp3"}},"char_107_liskam":{"hits":{"1":"/custom-audio/ops1205/cc3f90073823d5bc/p_imp_lightning_n.mp3"},"skills":{"0":"/custom-audio/ops1205/665f728a27311214/b_char_addshield.mp3","1":"/custom-audio/battle/812de4c47071959b/b_char_atkboost.mp3"}},"char_108_silent":{"skills":{"0":"/custom-audio/ops1205/8769a933657da534/b_char_healboost.mp3","1":"/custom-audio/ops1205/e4c4a6757bc1cbb9/b_char_botready.mp3"}},"char_109_fmout":{"attack":{"-1":"/custom-audio/ops1205/e6a64129ae7e133a/p_atk_anmag_n.mp3"},"attacks":{"1":"/custom-audio/ops1205/b5aea7a233bda24e/p_aoe_nmag_h.mp3"},"skills":{"0":"/custom-audio/battle/812de4c47071959b/b_char_atkboost.mp3","1":"/custom-audio/battle/812de4c47071959b/b_char_atkboost.mp3"}},"char_112_siege":{"attacks":{"1":"/custom-audio/ops1205/d0a3b9d8cedce4d6/p_skill_jumphammer_2.mp3"},"skills":{"0":"/custom-audio/ops1205/cf88bd6d5c2f17bc/b_char_getcast.mp3"}},"char_113_cqbw":{"d12":{"2":"/custom-audio/ops1205/9a0f25f896a723e7/e_skill_wcountdown.mp3"},"hit":{"-1":"/custom-audio/ops1205/6c224f9162287327/p_imp_grenade3_n.mp3"},"hits":{"2":"/custom-audio/ops1205/40d5c9df3da637c8/e_skill_wc4explo.mp3"},"mine":{"1":"/custom-audio/ops1205/40d5c9df3da637c8/e_skill_wc4explo.mp3"}},"char_126_shotst":{"attacks":{"0":"/custom-audio/ops1205/0253576e66be3404/p_atk_arrow_h.mp3"},"hits":{"1":"/custom-audio/ops1205/0a882efaca4c92ce/p_imp_arrow_h.mp3"},"skills":{"1":"/custom-audio/battle/812de4c47071959b/b_char_atkboost.mp3"}},"char_127_estell":{"skills":{"0":"/custom-audio/battle/812de4c47071959b/b_char_atkboost.mp3","1":"/custom-audio/battle/812de4c47071959b/b_char_atkboost.mp3"}},"char_128_plosis":{"hits":{"1":"/custom-audio/ops1205/6c0b6f357b8d70ea/p_imp_heal_n.mp3"},"skills":{"0":"/custom-audio/ops1205/8769a933657da534/b_char_healboost.mp3","1":"/custom-audio/ops1205/8769a933657da534/b_char_healboost.mp3"}},"char_129_bluep":{"hit":{"-1":"/custom-audio/ops1205/12aac3b29c45c2e1/p_imp_crossbow_n.mp3"},"skills":{"1":"/custom-audio/battle/812de4c47071959b/b_char_atkboost.mp3"}},"char_133_mm":{"attacks":{"0":"/custom-audio/ops1205/e56205a9376ec8cf/p_atk_stunpistol_n.mp3","1":"/custom-audio/ops1205/e56205a9376ec8cf/p_atk_stunpistol_n.mp3"},"skills":{"1":"/custom-audio/battle/812de4c47071959b/b_char_atkboost.mp3"}},"char_134_ifrit":{"attacks":{"1":"/custom-audio/ops1205/8b165134903ac19d/p_skill_flameexplo_1.mp3"},"hits":{"1":"/custom-audio/ops1205/1cbd6eed1161c1ef/p_skill_flameexplo_3.mp3"},"skills":{"0":"/custom-audio/battle/812de4c47071959b/b_char_atkboost.mp3","2":"/custom-audio/battle/812de4c47071959b/b_char_atkboost.mp3"}},"char_135_halo":{"attack":{"-1":"/custom-audio/battle/0aede78647a7f664/p_atk_electricstick_n.mp3"},"attacks":{"0":"/custom-audio/ops1205/b827675552474bff/p_atk_electricstick_d.mp3","1":"/custom-audio/ops1205/c88ec29a2bb6fa01/p_atk_electricstick_h.mp3"},"hit":{"-1":"/custom-audio/battle/1e5b7def3bb63863/p_imp_electricstick_n.mp3"},"hits":{"0":"/custom-audio/ops1205/f2e5edd0a14010ce/p_imp_electricstick_d.mp3","1":"/custom-audio/ops1205/8a7f96770d664306/p_imp_electricstick_h.mp3"},"skills":{"1":"/custom-audio/battle/812de4c47071959b/b_char_atkboost.mp3"}},"char_136_hsguma":{"hits":{"2":"/custom-audio/ops1205/0a882efaca4c92ce/p_imp_arrow_h.mp3"},"skills":{"0":"/custom-audio/ops1205/788a628439ad7dc2/b_char_defboost.mp3","2":"/custom-audio/battle/812de4c47071959b/b_char_atkboost.mp3"}},"char_143_ghost":{"skills":{"0":"/custom-audio/battle/812de4c47071959b/b_char_atkboost.mp3","1":"/custom-audio/battle/812de4c47071959b/b_char_atkboost.mp3"}},"char_145_prove":{"hit":{"-1":"/custom-audio/ops1205/12aac3b29c45c2e1/p_imp_crossbow_n.mp3"},"skills":{"1":"/custom-audio/battle/812de4c47071959b/b_char_atkboost.mp3"}},"char_147_shining":{"hits":{"1":"/custom-audio/ops1205/665f728a27311214/b_char_addshield.mp3"},"skills":{"0":"/custom-audio/ops1205/8769a933657da534/b_char_healboost.mp3","2":"/custom-audio/ops1205/788a628439ad7dc2/b_char_defboost.mp3"}},"char_150_snakek":{"skills":{"0":"/custom-audio/ops1205/788a628439ad7dc2/b_char_defboost.mp3","1":"/custom-audio/ops1205/788a628439ad7dc2/b_char_defboost.mp3"}},"char_171_bldsk":{"skills":{"1":"/custom-audio/ops1205/8769a933657da534/b_char_healboost.mp3"}},"char_172_svrash":{"attacks":{"2":"/custom-audio/ops1205/844c8bab3b8bb1bb/p_atk_silver_n.mp3"},"hits":{"0":"/custom-audio/ops1205/daa87c63281d96b5/p_atk_hawk_h.mp3"},"skills":{"1":"/custom-audio/ops1205/788a628439ad7dc2/b_char_defboost.mp3","2":"/custom-audio/battle/812de4c47071959b/b_char_atkboost.mp3"}},"char_173_slchan":{"attacks":{"0":"/custom-audio/ops1205/d0d4eb16313e223a/p_atk_cowboy_h.mp3"},"hit":{"-1":"/custom-audio/ops1205/b7e5144c0a0fb7bc/p_imp_chain_n.mp3"},"hits":{"1":"/custom-audio/ops1205/9f2893c950cc14b1/p_imp_cowboy_h.mp3"},"skills":{"1":"/custom-audio/ops1205/d0d4eb16313e223a/p_atk_cowboy_h.mp3"}},"char_174_slbell":{"hit":{"-1":"/custom-audio/ops1205/902afa1986d73d13/p_imp_shakebell_n.mp3"},"hits":{"0":"/custom-audio/ops1205/902afa1986d73d13/p_imp_shakebell_n.mp3","1":"/custom-audio/ops1205/902afa1986d73d13/p_imp_shakebell_n.mp3"}},"char_179_cgbird":{"hits":{"1":"/custom-audio/ops1205/665f728a27311214/b_char_addshield.mp3"},"skills":{"0":"/custom-audio/ops1205/8769a933657da534/b_char_healboost.mp3","2":"/custom-audio/ops1205/88d9252946f87265/p_field_elefield_loop.mp3"},"loops":{"2":true}},"char_180_amgoat":{"attacks":{"1":"/custom-audio/ops1205/b0f5e8a206446ea5/p_atk_firemag_n.mp3"},"hit":{"-1":"/custom-audio/ops1205/badc6f2d1524e2f0/p_imp_firemag_n.mp3"},"hits":{"1":"/custom-audio/ops1205/f749e5d4e159852c/p_skill_firebuff.mp3"}},"char_180_amgoat@sanrio#2":{"attack":{"-1":"/custom-audio/battle/659703f5199d49d3/p_atk_firemag_n_sanrio_2.mp3"},"attacks":{"1":"/custom-audio/ops1205/7e00238ea8fc4642/p_atk_firemag_h_sanrio_2.mp3"},"skills":{"0":"/custom-audio/battle/812de4c47071959b/b_char_atkboost.mp3","2":"/custom-audio/battle/876a56d7bbfee415/p_skill_volcano_loop_sanrio_2.mp3"},"loops":{"2":true}},"char_181_flower":{"skills":{"0":"/custom-audio/ops1205/8769a933657da534/b_char_healboost.mp3","1":"/custom-audio/ops1205/8769a933657da534/b_char_healboost.mp3"}},"char_183_skgoat":{"hit":{"-1":"/custom-audio/ops1205/a2999f2e27d7de14/p_imp_darkmag_n.mp3"},"skills":{"0":"/custom-audio/battle/812de4c47071959b/b_char_atkboost.mp3","1":"/custom-audio/ops1205/04e1aa3ead936493/p_field_calcinosis.mp3"},"loops":{"1":true}},"char_185_frncat":{"skills":{"1":"/custom-audio/battle/812de4c47071959b/b_char_atkboost.mp3"}},"char_188_helage":{"attacks":{"0":"/custom-audio/ops1205/2867bbf504ce5b20/p_atk_falchion_h.mp3"},"hits":{"0":"/custom-audio/ops1205/d09112811deb09e3/p_imp_falchion_n.mp3"}},"char_193_frostl":{"hits":{"0":"/custom-audio/ops1205/79447444a20e1b57/p_imp_axe_h.mp3"}},"char_194_leto":{"skills":{"0":"/custom-audio/battle/812de4c47071959b/b_char_atkboost.mp3"}},"char_195_glassb":{"skills":{"0":"/custom-audio/battle/812de4c47071959b/b_char_atkboost.mp3"}},"char_196_sunbr":{"attacks":{"0":"/custom-audio/ops1205/acab2699f58bccba/p_atk_heal_n.mp3"},"skills":{"1":"/custom-audio/ops1205/8769a933657da534/b_char_healboost.mp3"}},"char_197_poca":{"hit":{"-1":"/custom-audio/ops1205/95858456d53e1eb2/p_imp_bound_n.mp3"},"hits":{"2":"/custom-audio/ops1205/ee871d966882f689/p_skill_bound3_hit.mp3"},"skills":{"0":"/custom-audio/battle/812de4c47071959b/b_char_atkboost.mp3"}},"char_198_blackd":{"skills":{"0":"/custom-audio/ops1205/cf88bd6d5c2f17bc/b_char_getcast.mp3","1":"/custom-audio/ops1205/f27a2361db2b93cb/b_char_tactboost.mp3"}},"char_2012_typhon":{"hits":{"1":"/custom-audio/ops1205/7fb5fb1c7f345b12/p_imp_mechaxbow_h.mp3"}},"char_2013_cerber":{"attacks":{"0":"/custom-audio/ops1205/ff2022c07dbfaf83/p_atk_axethrow_s.mp3"},"hit":{"-1":"/custom-audio/ops1205/e029d8f1b87a5f0d/p_imp_phydark_n.mp3"}},"char_2015_dusk":{"attacks":{"0":"/custom-audio/ops1205/0ca72f53fb777e9a/p_atk_ancientsword_d.mp3"}},"char_2023_ling":{"hits":{"0":"/custom-audio/ops1205/45773ac0bf0f9cf3/p_imp_lantern_s.mp3","1":"/custom-audio/ops1205/59744aac70fb19eb/p_skill_lantern.mp3","2":"/custom-audio/ops1205/45773ac0bf0f9cf3/p_imp_lantern_s.mp3"}},"char_2024_chyue":{"attacks":{"2":"/custom-audio/ops1205/3441e2a3cf2b55d2/p_atk_cypunch_n.mp3"},"hits":{"2":"/custom-audio/ops1205/d9ce7acb132bfa7c/p_imp_cypunch_n.mp3"}},"char_2025_shu":{"attacks":{"0":"/custom-audio/ops1205/d3597367c1e9d96e/p_atk_drgndfmr_d.mp3"},"skills":{"1":"/custom-audio/ops1205/646f42968aca3635/p_skill_drgndfmrt.mp3","2":"/custom-audio/ops1205/af6a6bbc774682fd/p_skill_drgndfmrhl.mp3"}},"char_2026_yu":{"skills":{"0":"/custom-audio/ops1205/788a628439ad7dc2/b_char_defboost.mp3"}},"char_2027_wang":{"attacks":{"1":"/custom-audio/ops1205/98011df97c0bd448/p_atk_stwctp_n.mp3"},"hits":{"1":"/custom-audio/ops1205/9889980940295bdb/p_imp_stwctp_n.mp3","2":"/custom-audio/ops1205/115ab31f08f55adc/p_imp_stwctp_s.mp3"},"skills":{"2":"/custom-audio/ops1205/5885e745fad6d6fe/p_skill_stwctp_s.mp3"}},"char_206_gnosis":{"attacks":{"0":"/custom-audio/ops1205/5df6e6e1f77cbcec/p_atk_iceprick_d.mp3"},"hits":{"0":"/custom-audio/ops1205/7d0a24911e673421/p_imp_iceprick_d.mp3","1":"/custom-audio/ops1205/9dd01d2f96241d84/p_imp_iceprick_h.mp3","2":"/custom-audio/ops1205/17bb3864afa29e03/p_imp_iceprick_s.mp3"}},"char_213_mostma":{"skills":{"0":"/custom-audio/battle/812de4c47071959b/b_char_atkboost.mp3"}},"char_215_mantic":{"attacks":{"1":"/custom-audio/ops1205/b1b253493a7886ae/p_imp_prick_h.mp3"},"skills":{"1":"/custom-audio/battle/812de4c47071959b/b_char_atkboost.mp3"}},"char_218_cuttle":{"attack":{"-1":"/custom-audio/battle/5bc232047e38a5e7/p_atk_inkgun_n.mp3"},"attacks":{"1":"/custom-audio/ops1205/fc0311be2e8f4ab1/p_atk_inkgun_h.mp3"},"hit":{"-1":"/custom-audio/battle/f10f50656ae40886/p_imp_inkgun_n.mp3"},"hits":{"1":"/custom-audio/battle/f10f50656ae40886/p_imp_inkgun_n.mp3"},"skills":{"0":"/custom-audio/battle/812de4c47071959b/b_char_atkboost.mp3","1":"/custom-audio/battle/812de4c47071959b/b_char_atkboost.mp3"}},"char_219_meteo":{"hit":{"-1":"/custom-audio/ops1205/95b80a65a004fa80/p_skill_radiocall_post.mp3"},"skills":{"1":"/custom-audio/battle/812de4c47071959b/b_char_atkboost.mp3"}},"char_222_bpipe":{"attacks":{"1":"/custom-audio/ops1205/121bd5c0d0e437c5/p_atk_gunlance_n.mp3"},"hits":{"1":"/custom-audio/ops1205/4d164cccf2891417/p_imp_gunlance_h.mp3"}},"char_230_savage":{"attack":{"-1":"/custom-audio/ops1205/4b17de26d2f66377/p_atk_axe_n.mp3"},"hits":{"0":"/custom-audio/ops1205/21cd6bab47f0f7c5/p_imp_hammer_h.mp3"},"skills":{"0":"/custom-audio/ops1205/4b17de26d2f66377/p_atk_axe_n.mp3"}},"char_237_gravel":{"skills":{"0":"/custom-audio/ops1205/788a628439ad7dc2/b_char_defboost.mp3","1":"/custom-audio/ops1205/788a628439ad7dc2/b_char_defboost.mp3"}},"char_245_cello":{"hits":{"0":"/custom-audio/ops1205/7f3d16625f2b0e6d/p_imp_shphrt_s_1.mp3","1":"/custom-audio/ops1205/7f3d16625f2b0e6d/p_imp_shphrt_s_1.mp3"}},"char_248_mgllan":{"hit":{"-1":"/custom-audio/ops1205/ad2baaef2699a31f/p_imp_icecamera_n.mp3"},"skills":{"0":"/custom-audio/ops1205/f27a2361db2b93cb/b_char_tactboost.mp3","1":"/custom-audio/ops1205/f27a2361db2b93cb/b_char_tactboost.mp3","2":"/custom-audio/ops1205/f27a2361db2b93cb/b_char_tactboost.mp3"}},"char_249_mlyss":{"attacks":{"0":"/custom-audio/ops1205/93ed3826bb8ccacc/p_atk_watermag_n.mp3"},"hits":{"0":"/custom-audio/ops1205/fd2e5b188a8ec513/p_imp_watermag_n.mp3","1":"/custom-audio/ops1205/21fa27e8e6ae7b65/p_imp_watermag_h.mp3","2":"/custom-audio/ops1205/2a2cf0dd679bf626/p_imp_watermag_s.mp3"}},"char_253_greyy":{"skills":{"0":"/custom-audio/battle/812de4c47071959b/b_char_atkboost.mp3","1":"/custom-audio/battle/812de4c47071959b/b_char_atkboost.mp3"}},"char_254_vodfox":{"hit":{"-1":"/custom-audio/ops1205/a6a687e6f0ea26a0/p_imp_charm2_n.mp3"}},"char_263_skadi":{"attacks":{"1":"/custom-audio/ops1205/42d01377b7a16560/p_atk_sword_n.mp3","2":"/custom-audio/ops1205/42d01377b7a16560/p_atk_sword_n.mp3"}},"char_264_f12yin":{"hits":{"0":"/custom-audio/ops1205/f150bd3d77a958bb/p_imp_tigerpunch_h.mp3","2":"/custom-audio/ops1205/665c74f143576044/p_imp_tigerpunch_n.mp3"}},"char_271_spikes":{"attack":{"-1":"/custom-audio/ops1205/1eb5cf64ebca5181/p_atk_magfar_n.mp3"},"attacks":{"0":"/custom-audio/ops1205/f4f72376267744a0/p_imp_magexplo_s.mp3"},"hit":{"-1":"/custom-audio/ops1205/cd2e2ff58f5c8108/p_imp_magfar_n.mp3"},"hits":{"1":"/custom-audio/ops1205/95757980215bb86f/p_atk_magfar_h.mp3"}},"char_274_astesi":{"skills":{"0":"/custom-audio/battle/812de4c47071959b/b_char_atkboost.mp3"}},"char_279_excu":{"attacks":{"0":"/custom-audio/ops1205/6efdd31bb8cc6d37/p_atk_shotgun_n.mp3"},"skills":{"0":"/custom-audio/battle/812de4c47071959b/b_char_atkboost.mp3","1":"/custom-audio/battle/812de4c47071959b/b_char_atkboost.mp3"}},"char_291_aglina":{"hits":{"1":"/custom-audio/ops1205/19c749e44c04740c/p_imp_aglinamag_n.mp3","2":"/custom-audio/ops1205/19c749e44c04740c/p_imp_aglinamag_n.mp3"}},"char_293_thorns":{"hits":{"1":"/custom-audio/ops1205/ef6f34a526e13283/p_imp_throwsabre_n.mp3"},"skills":{"0":"/custom-audio/battle/812de4c47071959b/b_char_atkboost.mp3"}},"char_294_ayer":{"attacks":{"0":"/custom-audio/ops1205/fdd298c91ca2e71c/p_skill_lightningchain_cast.mp3"},"hits":{"0":"/custom-audio/ops1205/4b7c9b039afd9ed2/p_skill_lightningchain_hit.mp3","1":"/custom-audio/ops1205/398c8e441ccde168/p_imp_knifethrow_h.mp3"},"skills":{"1":"/custom-audio/battle/812de4c47071959b/b_char_atkboost.mp3"}},"char_300_phenxi":{"hits":{"0":"/custom-audio/ops1205/20bdbefea6700068/p_imp_fireboom_n.mp3"}},"char_304_zebra":{"attack":{"-1":"/custom-audio/ops1205/a55fee21bf55aafa/p_atk_flail.mp3"},"hit":{"-1":"/custom-audio/ops1205/050a8aecb4794875/p_imp_flail.mp3"},"hits":{"0":"/custom-audio/ops1205/6c0b6f357b8d70ea/p_imp_heal_n.mp3"}},"char_306_leizi":{"hit":{"-1":"/custom-audio/ops1205/c6afcb5890e6b811/p_imp_elecmag_n.mp3"},"skills":{"0":"/custom-audio/battle/812de4c47071959b/b_char_atkboost.mp3","1":"/custom-audio/battle/812de4c47071959b/b_char_atkboost.mp3"}},"char_311_mudrok":{"hits":{"1":"/custom-audio/ops1205/6f5c4d217ebfd7f9/p_imp_bighammer_h.mp3"},"skills":{"0":"/custom-audio/ops1205/788a628439ad7dc2/b_char_defboost.mp3","2":"/custom-audio/battle/812de4c47071959b/b_char_atkboost.mp3"}},"char_322_lmlee":{"hits":{"2":"/custom-audio/ops1205/843d92d657be6020/p_imp_paper_s.mp3"}},"char_325_bison":{"skills":{"1":"/custom-audio/ops1205/788a628439ad7dc2/b_char_defboost.mp3"}},"char_328_cammou":{"skills":{"0":"/custom-audio/battle/812de4c47071959b/b_char_atkboost.mp3"}},"char_332_archet":{"attacks":{"0":"/custom-audio/ops1205/e3bfc7bc6f9c2e93/p_atk_archet_h_cast.mp3"},"hits":{"0":"/custom-audio/ops1205/056ea07227575aa4/p_atk_archet_h.mp3","1":"/custom-audio/ops1205/d2e0338030fd1d1d/p_skill_archet_shot.mp3"}},"char_333_sidero":{"attacks":{"1":"/custom-audio/ops1205/e96a582f0d758d6f/p_atk_blade_water.mp3"},"hits":{"1":"/custom-audio/ops1205/99456d88c9c9f1f7/p_imp_blade_water.mp3"},"skills":{"0":"/custom-audio/ops1205/8769a933657da534/b_char_healboost.mp3","1":"/custom-audio/battle/812de4c47071959b/b_char_atkboost.mp3"}},"char_337_utage":{"attacks":{"1":"/custom-audio/ops1205/42d01377b7a16560/p_atk_sword_n.mp3"}},"char_340_shwaz":{"attacks":{"0":"/custom-audio/ops1205/e22d3b089040a474/p_atk_militaryxbow_h.mp3"},"hits":{"0":"/custom-audio/ops1205/6faf82d5b71b1f80/p_imp_militaryxbow_h.mp3"}},"char_344_beewax":{"attacks":{"0":"/custom-audio/ops1205/14cc77546f87e0aa/p_imp_sandexplo_n.mp3"}},"char_345_folnic":{"attacks":{"1":"/custom-audio/ops1205/f52f43eb3f61bfa0/p_atk_milkcannon_n.mp3"}},"char_346_aosta":{"skills":{"0":"/custom-audio/battle/812de4c47071959b/b_char_atkboost.mp3"}},"char_347_jaksel":{"hit":{"-1":"/custom-audio/ops1205/ee8c0c5ed4389462/p_atk_punch_n.mp3"},"hits":{"1":"/custom-audio/ops1205/ee8c0c5ed4389462/p_atk_punch_n.mp3"},"skills":{"1":"/custom-audio/ops1205/f27a2361db2b93cb/b_char_tactboost.mp3"}},"char_348_ceylon":{"attack":{"-1":"/custom-audio/ops1205/060cd416de310ed9/p_atk_heal_water.mp3"},"attacks":{"0":"/custom-audio/ops1205/060cd416de310ed9/p_atk_heal_water.mp3"},"skills":{"1":"/custom-audio/ops1205/8769a933657da534/b_char_healboost.mp3"}},"char_350_surtr":{"attacks":{"0":"/custom-audio/ops1205/7467945d73be02c9/p_atk_firesword_n.mp3"},"hits":{"0":"/custom-audio/ops1205/13f435af55ee91a3/p_imp_firesword_d.mp3"}},"char_355_ethan":{"attack":{"-1":"/custom-audio/battle/c1d08b0908429e58/p_atk_yoyo_n.mp3"},"attacks":{"1":"/custom-audio/battle/d7a8904591831a8b/p_atk_yoyo_h.mp3"},"hit":{"-1":"/custom-audio/battle/cdd4f4e171aa19d2/p_imp_yoyo_n.mp3"},"hits":{"1":"/custom-audio/battle/c3ba066a428d0c4f/p_imp_yoyo_h.mp3"}},"char_358_lisa":{"hits":{"1":"/custom-audio/ops1205/597630f5c4508414/p_imp_magspell_h.mp3"}},"char_362_saga":{"skills":{"0":"/custom-audio/ops1205/cf88bd6d5c2f17bc/b_char_getcast.mp3"}},"char_367_swllow":{"attacks":{"0":"/custom-audio/ops1205/1137810810286174/p_atk_revxbow_h.mp3"},"hits":{"0":"/custom-audio/ops1205/1348a94bac3166b1/p_imp_revxbow_n.mp3"}},"char_373_lionhd":{"skills":{"0":"/custom-audio/battle/812de4c47071959b/b_char_atkboost.mp3","1":"/custom-audio/battle/812de4c47071959b/b_char_atkboost.mp3"}},"char_377_gdglow":{"hits":{"0":"/custom-audio/ops1205/0d2f77c26cabdb1f/p_imp_sparklight_d.mp3","1":"/custom-audio/ops1205/11d7751742d4aa49/p_imp_sparklight_h.mp3"}},"char_377_gdglow@sanrio#1":{"attack":{"-1":"/custom-audio/battle/96ceb289dd844485/p_atk_sparklight_n_sanrio_1.mp3"},"hit":{"-1":"/custom-audio/battle/c19a4bb4282f768e/p_imp_sparklight_n_sanrio_1.mp3"},"hits":{"0":"/custom-audio/battle/038249f6aefa306f/p_imp_sparklight_d_sanrio_1.mp3","1":"/custom-audio/battle/f545ee8e9a765b0e/p_imp_sparklight_h_sanrio_1.mp3"},"skills":{"0":"/custom-audio/battle/812de4c47071959b/b_char_atkboost.mp3","1":"/custom-audio/battle/812de4c47071959b/b_char_atkboost.mp3","2":"/custom-audio/battle/812de4c47071959b/b_char_atkboost.mp3"}},"char_381_bubble":{"skills":{"0":"/custom-audio/ops1205/788a628439ad7dc2/b_char_defboost.mp3","1":"/custom-audio/ops1205/788a628439ad7dc2/b_char_defboost.mp3"}},"char_388_mint":{"hits":{"0":"/custom-audio/ops1205/e0163910c5a487b3/p_imp_smallmaghit_n.mp3","1":"/custom-audio/ops1205/e0163910c5a487b3/p_imp_smallmaghit_n.mp3"}},"char_391_rosmon":{"attacks":{"1":"/custom-audio/ops1205/adbd9ee6d3324c0a/p_atk_shi4ord_n.mp3","2":"/custom-audio/ops1205/adbd9ee6d3324c0a/p_atk_shi4ord_n.mp3"},"hits":{"0":"/custom-audio/ops1205/f527b0c511b2dd1b/p_imp_shi4ord_h.mp3"}},"char_4004_pudd":{"attack":{"-1":"/custom-audio/ops1205/6606ec42a050547c/p_atk_elecsealmag_n.mp3"},"hit":{"-1":"/custom-audio/ops1205/ad15370ce6de9994/p_imp_elecsealmag_n.mp3"},"hits":{"1":"/custom-audio/ops1205/cd5b713dcc2089d2/p_atk_elecsealmag_h.mp3"},"skills":{"0":"/custom-audio/battle/812de4c47071959b/b_char_atkboost.mp3","1":"/custom-audio/battle/812de4c47071959b/b_char_atkboost.mp3"}},"char_4009_irene":{"attacks":{"0":"/custom-audio/ops1205/ae5e76de608281fe/p_imp_darkatana_d.mp3"},"hits":{"2":"/custom-audio/ops1205/e5d1a1a0842c8c3b/p_skill_darkgun_hit.mp3"}},"char_400_weedy":{"attacks":{"0":"/custom-audio/ops1205/19df12d5ffc2798b/p_atk_watercannon_h.mp3"},"hits":{"0":"/custom-audio/ops1205/ac957dba17c495fd/p_imp_watercannon_h.mp3","2":"/custom-audio/ops1205/cbf9a758cd9eed6c/p_imp_bigwatercannon.mp3"}},"char_4010_etlchi":{"attacks":{"0":"/custom-audio/ops1205/18d70a0724a8506b/p_atk_vmprsckl_d.mp3"},"hits":{"0":"/custom-audio/ops1205/27629896d1077938/p_imp_vmprsckl_d.mp3"}},"char_4011_lessng":{"attacks":{"0":"/custom-audio/ops1205/adffbd6c61731a6d/p_atk_shpbygrd_d.mp3"},"hits":{"0":"/custom-audio/ops1205/3f288fa6e66f00a5/p_imp_shpbygrd_d.mp3"},"skills":{"1":"/custom-audio/battle/812de4c47071959b/b_char_atkboost.mp3"}},"char_4013_kjera":{"hits":{"1":"/custom-audio/ops1205/fd63f3f5e3c871b9/p_imp_funnel_n.mp3"},"skills":{"0":"/custom-audio/battle/812de4c47071959b/b_char_atkboost.mp3","1":"/custom-audio/battle/812de4c47071959b/b_char_atkboost.mp3"}},"char_4016_kazema":{"attacks":{"0":"/custom-audio/ops1205/7d00c2ad420617a7/p_imp_brightensword_d.mp3"},"skills":{"1":"/custom-audio/battle/812de4c47071959b/b_char_atkboost.mp3"}},"char_4026_vulpis":{"attacks":{"0":"/custom-audio/ops1205/e3ad25a40dfda571/p_atk_fxssnom_d.mp3"},"hits":{"0":"/custom-audio/ops1205/6a6eaddd21d40815/p_imp_fxssnom_d.mp3"},"skills":{"1":"/custom-audio/ops1205/ff52fe0ab3d1b724/p_skill_fxssnomswdrn.mp3","2":"/custom-audio/battle/812de4c47071959b/b_char_atkboost.mp3"}},"char_4027_heyak":{"attacks":{"0":"/custom-audio/ops1205/464526bfd14250e8/p_atk_quetzstaff_d.mp3"},"hits":{"0":"/custom-audio/ops1205/832e7c284a282f92/p_imp_quetzstaff_d.mp3","1":"/custom-audio/ops1205/d4c1ef85364537c6/p_imp_quetzstaff_h.mp3"},"skills":{"1":"/custom-audio/battle/812de4c47071959b/b_char_atkboost.mp3","2":"/custom-audio/battle/812de4c47071959b/b_char_atkboost.mp3"}},"char_4031_liesel":{"attacks":{"0":"/custom-audio/ops1205/1a0b3596cb1868f0/p_atk_frnspstf_d.mp3"},"hits":{"0":"/custom-audio/ops1205/fb7b17fe7592804d/p_imp_frnspstf_d.mp3"}},"char_4036_forcer":{"attacks":{"0":"/custom-audio/ops1205/afa3f040c4fbdc46/p_atk_fgun_h.mp3"},"skills":{"1":"/custom-audio/ops1205/f27a2361db2b93cb/b_char_tactboost.mp3"}},"char_4037_demetr":{"attacks":{"0":"/custom-audio/ops1205/2bf51e47e496c187/p_atk_rdbrkncls_d.mp3"},"hits":{"0":"/custom-audio/ops1205/b4422369970a4e1a/p_imp_rdbrkncls_d.mp3","1":"/custom-audio/ops1205/e75b29184e9f6bd7/p_imp_rdbrkncls_h.mp3"}},"char_4039_horn":{"attacks":{"0":"/custom-audio/ops1205/d23ab2d6a4161c2e/p_atk_blackcannon_d.mp3","1":"/custom-audio/ops1205/eee7c86943ba44d1/p_imp_blackshield_n.mp3","2":"/custom-audio/ops1205/1b5b0ce910ffe339/p_atk_heavygun_n.mp3"},"hits":{"0":"/custom-audio/ops1205/e5d3237290daabe3/p_imp_blackcannon_d.mp3"}},"char_4040_rockr":{"skills":{"0":"/custom-audio/battle/812de4c47071959b/b_char_atkboost.mp3","1":"/custom-audio/battle/812de4c47071959b/b_char_atkboost.mp3"}},"char_4041_chnut":{"attacks":{"1":"/custom-audio/ops1205/33554a25e401c902/p_atk_staff_h.mp3"},"hits":{"1":"/custom-audio/ops1205/b3e2e4b0ac95b735/p_imp_staff_h.mp3"},"skills":{"1":"/custom-audio/ops1205/8769a933657da534/b_char_healboost.mp3"}},"char_4042_lumen":{"hits":{"1":"/custom-audio/ops1205/f015521ae468a8fb/p_imp_fishheal_h.mp3"}},"char_4046_ebnhlz":{"attacks":{"1":"/custom-audio/ops1205/6096f0b6954ddf2a/p_skill_darkholespell.mp3"},"hits":{"0":"/custom-audio/ops1205/a297babdeb347d3d/p_imp_darkhole_h.mp3","2":"/custom-audio/ops1205/728b2920db6d7fb7/p_imp_darkhole_s.mp3"}},"char_4047_pianst":{"attacks":{"0":"/custom-audio/ops1205/1628bf3bb0022658/p_imp_pianohit_h.mp3"},"skills":{"0":"/custom-audio/ops1205/788a628439ad7dc2/b_char_defboost.mp3"}},"char_4048_doroth":{"trap":{"0":"/custom-audio/ops1205/50526520e14e2fed/p_imp_sandtrap_d.mp3","1":"/custom-audio/ops1205/0acae08ea524f9e8/p_imp_sandtrap_h.mp3","2":"/custom-audio/ops1205/e3dc485d9610ce38/p_imp_sandtrap_s.mp3"}},"char_4051_akkord":{"attacks":{"0":"/custom-audio/ops1205/a68b6df4e40dc9f8/p_atk_mlysndv_d.mp3"},"hits":{"0":"/custom-audio/ops1205/40b6474373c1a7e9/p_imp_mlysndv_d.mp3"},"skills":{"1":"/custom-audio/battle/812de4c47071959b/b_char_atkboost.mp3"}},"char_4054_malist":{"attacks":{"1":"/custom-audio/ops1205/4b4ef8c8a8da8ef5/p_atk_staffcannon_h.mp3"},"skills":{"0":"/custom-audio/battle/812de4c47071959b/b_char_atkboost.mp3"}},"char_4055_bgsnow":{"attack":{"-1":"/custom-audio/battle/a9dabccf22c72c0e/p_atk_penarrow_d.mp3"},"hit":{"-1":"/custom-audio/ops1205/456b5c60db0d0ca1/p_imp_penarrow_d.mp3"},"hits":{"0":"/custom-audio/ops1205/456b5c60db0d0ca1/p_imp_penarrow_d.mp3","1":"/custom-audio/ops1205/75090da5357d2fd6/p_imp_penarrow_h.mp3","2":"/custom-audio/ops1205/5d0a178d93d0f427/p_imp_penarrow_s.mp3"}},"char_4056_titi":{"hits":{"0":"/custom-audio/ops1205/e64e934e600623da/p_imp_sdycrtl_d.mp3","2":"/custom-audio/ops1205/fd2d2f78f6be7ad3/p_imp_sdycrtl_s.mp3"}},"char_4058_pepe":{"attacks":{"0":"/custom-audio/ops1205/2794cb4ecdbae006/p_atk_ctmnyhmr_d.mp3"},"hits":{"0":"/custom-audio/ops1205/4fa79e6cb9326e43/p_imp_ctmnyhmr_d.mp3"}},"char_4064_mlynar":{"hits":{"0":"/custom-audio/ops1205/2799bb7d18caed97/p_imp_loyalsword_n.mp3"},"skills":{"0":"/custom-audio/battle/812de4c47071959b/b_char_atkboost.mp3","1":"/custom-audio/battle/812de4c47071959b/b_char_atkboost.mp3","2":"/custom-audio/battle/812de4c47071959b/b_char_atkboost.mp3"}},"char_4065_judge":{"attacks":{"2":"/custom-audio/ops1205/05a227da771811e9/p_atk_gavel_n.mp3"},"hits":{"0":"/custom-audio/ops1205/91fcb33c7d4e4e0c/p_imp_gavel_d.mp3"}},"char_4066_highmo":{"attacks":{"1":"/custom-audio/ops1205/0a39267ad20d51ec/p_atk_watersickle_h.mp3"},"hits":{"1":"/custom-audio/ops1205/761898fa06752109/p_imp_watersickle_h.mp3"},"skills":{"1":"/custom-audio/battle/812de4c47071959b/b_char_atkboost.mp3"}},"char_4078_bdhkgt":{"attack":{"-1":"/custom-audio/ops1205/703143a6543abbcf/p_atk_flywhl.mp3"},"hit":{"-1":"/custom-audio/ops1205/036af672ea6736ee/p_imp_flywhl_n.mp3"},"hits":{"0":"/custom-audio/ops1205/66e3173af98a0305/p_imp_flywhl_d.mp3"},"land":{"-1":"/custom-audio/ops1205/be19d2ffec21572a/p_imp_flywhl_h.mp3"},"skills":{"0":"/custom-audio/battle/812de4c47071959b/b_char_atkboost.mp3","1":"/custom-audio/ops1205/d4e76c69b14a249d/p_atk_flywhl_h.mp3"},"wheel":{"-1":"/custom-audio/ops1205/ed2613271a4d144c/p_atk_flywhlstay.mp3"}},"char_4079_haini":{"attacks":{"0":"/custom-audio/ops1205/5f056fc6d54da6ab/p_atk_tchnlgywr_d.mp3"},"hits":{"0":"/custom-audio/ops1205/4e7d57ee86bf3c95/p_imp_tchnlgywr_n.mp3","1":"/custom-audio/ops1205/34568e49ce7b4f85/p_imp_tchnlgywr_h.mp3"},"skills":{"1":"/custom-audio/battle/812de4c47071959b/b_char_atkboost.mp3"}},"char_4082_qiubai":{"attacks":{"0":"/custom-audio/ops1205/af8aec25fec7c0f9/p_atk_swordfar_n.mp3","1":"/custom-audio/ops1205/af8aec25fec7c0f9/p_atk_swordfar_n.mp3"},"hits":{"1":"/custom-audio/ops1205/429e5fed1a483875/p_imp_swordfar_n.mp3","2":"/custom-audio/ops1205/74a18a0d625d2e27/p_imp_swordfar_h.mp3"},"skills":{"2":"/custom-audio/battle/812de4c47071959b/b_char_atkboost.mp3"}},"char_4087_ines":{"attacks":{"0":"/custom-audio/ops1205/41eb7eefdcc1e3ae/p_atk_insasn_n_1.mp3"},"hits":{"0":"/custom-audio/ops1205/0fd51fad7e5edcd9/p_imp_insasn_d.mp3"},"skills":{"1":"/custom-audio/battle/812de4c47071959b/b_char_atkboost.mp3"}},"char_4088_hodrer":{"attacks":{"0":"/custom-audio/ops1205/6ee096d65ba63879/p_atk_hdvysword_d.mp3"},"hits":{"0":"/custom-audio/ops1205/ae731db44c1fd8bb/p_imp_hdvysword_d.mp3"}},"char_4098_vvana":{"attacks":{"0":"/custom-audio/ops1205/c39500fa074c8106/p_atk_lghtnswrd_d.mp3"},"hits":{"0":"/custom-audio/ops1205/8a92d91f71d55c23/p_imp_lghtnswrd_d.mp3"},"skills":{"1":"/custom-audio/battle/812de4c47071959b/b_char_atkboost.mp3"}},"char_4100_caper":{"attacks":{"0":"/custom-audio/ops1205/e5d3efa01362bdee/p_atk_rbbtbmrng_d.mp3"},"hits":{"0":"/custom-audio/ops1205/83cbbd4c660961f8/p_imp_rbbtbmrng_d.mp3","1":"/custom-audio/ops1205/f62672de4a779ae8/p_imp_rbbtbmrng_h.mp3"},"skills":{"1":"/custom-audio/battle/812de4c47071959b/b_char_atkboost.mp3"}},"char_4114_harold":{"hits":{"1":"/custom-audio/ops1205/f434050119419977/p_imp_hlngstf_h.mp3"},"skills":{"0":"/custom-audio/ops1205/8769a933657da534/b_char_healboost.mp3","1":"/custom-audio/ops1205/8769a933657da534/b_char_healboost.mp3"}},"char_4116_blkkgt":{"attacks":{"0":"/custom-audio/ops1205/ff3c8d226f8a9f66/p_atk_blkswrdphycrdy_d.mp3"},"hits":{"0":"/custom-audio/ops1205/59c2d75473af48d8/p_imp_blkswrdphyc_n.mp3","1":"/custom-audio/ops1205/ddcd5b742549757a/p_imp_blkswrdphyc_h.mp3"}},"char_4117_ray":{"hits":{"0":"/custom-audio/ops1205/83db1f64afce98fe/p_imp_sndshotgun_d.mp3"},"skills":{"0":"/custom-audio/battle/812de4c47071959b/b_char_atkboost.mp3"}},"char_4119_wanqin":{"attack":{"-1":"/custom-audio/ops1205/bdca660f468599dd/p_atk_srvygnmp_n.mp3"},"hit":{"-1":"/custom-audio/ops1205/700bed4432c126e6/p_imp_srvygnmp_n.mp3"},"skills":{"0":"/custom-audio/ops1205/f27a2361db2b93cb/b_char_tactboost.mp3","1":"/custom-audio/ops1205/8769a933657da534/b_char_healboost.mp3"}},"char_4121_zuole":{"attacks":{"0":"/custom-audio/ops1205/b2f80a98420245f5/p_atk_wrrsrd_d.mp3"},"hits":{"0":"/custom-audio/ops1205/d209e662b7c77f86/p_imp_wrrsrd_d.mp3","2":"/custom-audio/ops1205/a6b5cd095bd05c94/p_imp_wrrsrd_h.mp3"},"skills":{"1":"/custom-audio/ops1205/8db2d45e94c0eb71/p_skill_wrrsldisk.mp3","2":"/custom-audio/battle/812de4c47071959b/b_char_atkboost.mp3"}},"char_4122_grabds":{"attacks":{"0":"/custom-audio/ops1205/c219b91c85e8e945/p_atk_cteflt_d.mp3"},"hits":{"0":"/custom-audio/ops1205/e256d23662847163/p_imp_cteflt_d.mp3","1":"/custom-audio/ops1205/d2d0a5a875015ced/p_imp_cteflt_h.mp3"},"skills":{"1":"/custom-audio/ops1205/644987a2e3dd0080/p_skill_ctefltpn.mp3"}},"char_4132_ascln":{"attacks":{"0":"/custom-audio/ops1205/b2f728870ef2391b/p_atk_smksndrt_n.mp3"},"hits":{"0":"/custom-audio/ops1205/a6e0ebc41311d27f/p_imp_smksndrt_d.mp3"}},"char_4133_logos":{"hits":{"0":"/custom-audio/ops1205/21a2b62115b2e9b8/p_imp_mgcqilpn_d.mp3","2":"/custom-audio/ops1205/3e222d1664f1201b/p_imp_mgcqilpn_s.mp3"}},"char_4134_cetsyr":{"hits":{"0":"/custom-audio/ops1205/511cc707d44fb8ed/p_imp_tpartclhel_n.mp3"}},"char_4138_narant":{"hits":{"0":"/custom-audio/ops1205/1ebd03437b45adc9/p_imp_nghtmrdisrsn_d.mp3","1":"/custom-audio/ops1205/f55e33e06455dd5a/p_imp_nghtmrdisrsn_h.mp3","2":"/custom-audio/ops1205/7ab15b51568f754b/p_imp_nghtmrdisrsn_s.mp3"}},"char_4139_papyrs":{"attacks":{"0":"/custom-audio/ops1205/2294e9512dc4c7f1/p_atk_ctschlar_d.mp3"},"skills":{"1":"/custom-audio/ops1205/8769a933657da534/b_char_healboost.mp3"}},"char_4145_ulpia":{"attacks":{"2":"/custom-audio/ops1205/d32ad4137a3a148c/p_atk_wtrbatnchr_n.mp3"},"hits":{"0":"/custom-audio/ops1205/f408e2f53b789b18/p_imp_wtrbatnchr_d.mp3","2":"/custom-audio/ops1205/68d23c95583a9433/p_imp_wtrbatnchr_n.mp3"},"skills":{"0":"/custom-audio/ops1205/e3baa3bb073cc9e0/p_atk_wtrbatnchr_d.mp3"}},"char_4146_nymph":{"attacks":{"0":"/custom-audio/ops1205/985970292414f30e/p_atk_scbslck_n.mp3"},"hits":{"0":"/custom-audio/ops1205/757bc82791bbb998/p_imp_scbslck_n.mp3","1":"/custom-audio/ops1205/71b1ff60e9baf276/p_imp_scbslck_h.mp3","2":"/custom-audio/ops1205/8c9f6703a4830831/p_imp_scbslck_s.mp3"}},"char_4147_mitm":{"skills":{"0":"/custom-audio/ops1205/f27a2361db2b93cb/b_char_tactboost.mp3"}},"char_4148_philae":{"attacks":{"0":"/custom-audio/ops1205/25b871709623c425/p_atk_hrnshld_n.mp3"},"hits":{"0":"/custom-audio/ops1205/09f0814bc08cf972/p_imp_hrnshld_n.mp3"}},"char_4151_tinman":{"attacks":{"0":"/custom-audio/ops1205/e6f5045441cbc59e/p_atk_stmpnklch_d.mp3"},"skills":{"1":"/custom-audio/battle/812de4c47071959b/b_char_atkboost.mp3"}},"char_4162_cathy":{"attacks":{"0":"/custom-audio/ops1205/f50b5944dd0ff4cb/p_atk_artsmchnprt_n.mp3"}},"char_4163_rosesa":{"attacks":{"0":"/custom-audio/ops1205/a7b617c95662818d/p_atk_rsltdglk_d.mp3"},"skills":{"1":"/custom-audio/ops1205/8769a933657da534/b_char_healboost.mp3"}},"char_4165_ctrail":{"attacks":{"0":"/custom-audio/ops1205/d1ce7cec40fba6a9/p_atk_stmjtflgn_d.mp3"},"hits":{"0":"/custom-audio/ops1205/c54636f86191f70b/p_imp_stmjtflgn_n.mp3"},"skills":{"0":"/custom-audio/ops1205/d343a8e755c9d14d/p_skill_stmjtflgnu.mp3"}},"char_4166_varkis":{"attacks":{"0":"/custom-audio/ops1205/d2a8c8fec16298fc/p_atk_ctlhsw_d.mp3"},"hits":{"0":"/custom-audio/ops1205/54d568201cc26de8/p_imp_ctlhsw_d.mp3"}},"char_4169_caledo":{"accent":{"1":"/custom-audio/ops1205/ea607af4e868f4f6/p_skill_mrfgnt_h.mp3"},"attack":{"-1":"/custom-audio/ops1205/ccd46ed9036ac6e5/p_atk_mrfgnt_n.mp3"},"attacks":{"0":"/custom-audio/ops1205/f6afd29e1f731e9b/p_atk_mrfgnt_d.mp3","1":"/custom-audio/ops1205/3ce7e28b991a4490/p_atk_mrfgnt_h.mp3"},"hit":{"-1":"/custom-audio/ops1205/62c00c4b6709f470/p_imp_mrfgnt_n.mp3"},"hits":{"0":"/custom-audio/ops1205/09fc0e654f4cb95e/p_imp_mrfgnt_d.mp3","1":"/custom-audio/ops1205/70406df78d3967dd/p_imp_mrfgnt_h.mp3"},"skills":{"1":"/custom-audio/ops1205/788a628439ad7dc2/b_char_defboost.mp3"}},"char_416_zumama":{"attacks":{"1":"/custom-audio/ops1205/2d2875a3e7e82e8a/p_atk_snakeknife_n.mp3"}},"char_4177_brigid":{"attacks":{"0":"/custom-audio/ops1205/610887a79cc40545/p_atk_wtlphrbgd_d.mp3"},"hits":{"0":"/custom-audio/ops1205/d4b8071d1be89218/p_imp_wtlphrbgd_d.mp3"}},"char_4179_monstr":{"attacks":{"0":"/custom-audio/ops1205/cb3d6c0162651730/p_atk_kxdtctm_d.mp3"},"hits":{"0":"/custom-audio/ops1205/a818855811d8940d/p_imp_kxdtctm_d.mp3","1":"/custom-audio/ops1205/665faa28e9d720be/p_imp_kxdtctm_n.mp3"},"skills":{"1":"/custom-audio/ops1205/8769a933657da534/b_char_healboost.mp3","2":"/custom-audio/battle/812de4c47071959b/b_char_atkboost.mp3"}},"char_4191_tippi":{"hits":{"0":"/custom-audio/ops1205/51634934ae5b397c/p_imp_wtrgnpmt_d.mp3","1":"/custom-audio/ops1205/a1353d5581067dbc/p_imp_wtrgnpmt_h.mp3"},"skills":{"0":"/custom-audio/ops1205/a668f0667fadb5ef/p_skill_pmtjtckp.mp3","1":"/custom-audio/ops1205/a668f0667fadb5ef/p_skill_pmtjtckp.mp3"}},"char_4193_lemuen":{"hits":{"0":"/custom-audio/ops1205/5ed76aa8d3704849/p_imp_lmwlcrstr_d.mp3"}},"char_4194_rmixer":{"attacks":{"0":"/custom-audio/ops1205/57ffb4ce61941f3d/p_atk_ftmxbrtlm_d.mp3"},"hits":{"0":"/custom-audio/battle/c5385fcc046202a8/p_imp_ftmxbrtlm_n.mp3","1":"/custom-audio/battle/c5385fcc046202a8/p_imp_ftmxbrtlm_n.mp3"}},"char_4195_radian":{"hits":{"0":"/custom-audio/ops1205/c4173aa947aa47b5/p_imp_plsldtym_d.mp3","1":"/custom-audio/ops1205/57d7ff31acf70d93/p_imp_plsldtym_h.mp3","2":"/custom-audio/ops1205/b689022cb75555d8/p_imp_plsldtym_s.mp3"}},"char_4196_reckpr":{"attacks":{"0":"/custom-audio/ops1205/99279d85c2df36b0/p_atk_rcdofc_d.mp3"},"hits":{"0":"/custom-audio/ops1205/211aedbfe965caa3/p_imp_rcdofc_d.mp3"},"skills":{"1":"/custom-audio/ops1205/8769a933657da534/b_char_healboost.mp3"}},"char_4198_christ":{"attacks":{"0":"/custom-audio/ops1205/e60243cc8d69c306/p_atk_blkcrstn_d.mp3"},"hits":{"0":"/custom-audio/ops1205/7299cd7d438007c1/p_imp_blkcrstn_d.mp3"},"skills":{"0":"/custom-audio/battle/812de4c47071959b/b_char_atkboost.mp3"}},"char_4203_kichi":{"attacks":{"0":"/custom-audio/ops1205/66653d6ceb1b5fae/p_atk_bmtbgn_d.mp3"},"hits":{"0":"/custom-audio/ops1205/29c0f24cd01f53e3/p_imp_bmtbgn_d.mp3"},"skills":{"0":"/custom-audio/battle/812de4c47071959b/b_char_atkboost.mp3"}},"char_4204_mantra":{"attacks":{"0":"/custom-audio/ops1205/7fb2b37a0d730329/p_atk_mtelrncpnt_d.mp3"},"hits":{"2":"/custom-audio/ops1205/297674aa446f065d/p_imp_mtelrncpnt_s.mp3"},"skills":{"1":"/custom-audio/battle/812de4c47071959b/b_char_atkboost.mp3","2":"/custom-audio/ops1205/ee56f87adbf2395b/p_skill_mtelrncpnt.mp3"}},"char_420_flamtl":{"hits":{"1":"/custom-audio/ops1205/909f4b563b6c0ceb/p_imp_lightsword_n.mp3"},"skills":{"0":"/custom-audio/ops1205/cf88bd6d5c2f17bc/b_char_getcast.mp3"}},"char_4211_snhunt":{"attacks":{"0":"/custom-audio/ops1205/f177d4a888224ba0/p_atk_sncrbw_d.mp3"},"hits":{"0":"/custom-audio/ops1205/6ad85cb6f780f8cf/p_imp_sncrbw_d.mp3","1":"/custom-audio/ops1205/5e1faecebf02e1da/p_imp_sncrbw_h.mp3"},"skills":{"1":"/custom-audio/battle/812de4c47071959b/b_char_atkboost.mp3"}},"char_4212_nasti":{"attacks":{"0":"/custom-audio/ops1205/b0b9ad17c1d39cdf/p_atk_snftchlgy_n.mp3"},"hits":{"0":"/custom-audio/ops1205/0c5e68eaeaeabab8/p_imp_snftchlgy_n.mp3"}},"char_4221_ju":{"attack":{"-1":"/custom-audio/ops1205/31fed720051448ce/p_atk_crsbwbt_n.mp3"},"attacks":{"0":"/custom-audio/ops1205/d96d8c13816b0b85/p_atk_crsbwbt_d.mp3"},"hit":{"-1":"/custom-audio/ops1205/eb62df8f9ee85f41/p_imp_crsbwbt_n.mp3"},"hits":{"0":"/custom-audio/ops1205/6f415dd186995f01/p_imp_crsbwbt_d.mp3","1":"/custom-audio/ops1205/b9991d33a3e0547b/p_imp_crsbwbt_h.mp3"},"skills":{"1":"/custom-audio/battle/812de4c47071959b/b_char_atkboost.mp3"}},"char_4222_taraxa":{"skills":{"0":"/custom-audio/ops1205/8769a933657da534/b_char_healboost.mp3"}},"char_4224_turdus":{"attacks":{"0":"/custom-audio/ops1205/b033e1b3b541f458/p_atk_crwkdhl_d.mp3"},"hits":{"0":"/custom-audio/ops1205/4f241ef860ee57a1/p_imp_crwkdhl_n.mp3"},"skills":{"0":"/custom-audio/ops1205/8769a933657da534/b_char_healboost.mp3"}},"char_4226_veen":{"hits":{"2":"/custom-audio/ops1205/b7e1e5153b2b72e3/p_imp_ergblswd_s.mp3"}},"char_4228_closur":{"hits":{"1":"/custom-audio/ops1205/159a75c0fbbd3449/p_imp_tchdmt_h.mp3","2":"/custom-audio/ops1205/a6ce88326b6c81d5/p_imp_tchdmt_s.mp3"}},"char_4229_aphris":{"hits":{"1":"/custom-audio/ops1205/6dabc8cb5cd8d827/p_imp_mcdtlsr_h.mp3"}},"char_422_aurora":{"attack":{"-1":"/custom-audio/battle/ed0251bcee511fa8/p_imp_metalshield_n.mp3"},"attacks":{"1":"/custom-audio/battle/ca4367f0c7bff24f/p_imp_metalshield_s.mp3"},"hits":{"0":"/custom-audio/ops1205/9e7f9c19b2e2a558/p_imp_metalshield_h.mp3"}},"char_4230_mcnist":{"hits":{"1":"/custom-audio/ops1205/890b998a3e64be4f/p_imp_megnrlg_h.mp3"},"skills":{"0":"/custom-audio/battle/812de4c47071959b/b_char_atkboost.mp3"}},"char_4231_clemnt":{"attacks":{"0":"/custom-audio/ops1205/7cd78743b6d7de97/p_atk_wtsdrvr_d.mp3"},"hits":{"0":"/custom-audio/ops1205/83e1480a305cb9cc/p_imp_wtsdrvr_d.mp3"}},"char_4232_hbound":{"skills":{"0":"/custom-audio/battle/812de4c47071959b/b_char_atkboost.mp3"}},"char_423_blemsh":{"attacks":{"0":"/custom-audio/ops1205/9c29ebcf0ceb68c3/p_imp_glowsword_h_cast.mp3"},"hits":{"0":"/custom-audio/ops1205/5e42bc4be065e9aa/p_imp_glowsword_h.mp3","1":"/custom-audio/ops1205/0588c1bda8eb0d62/p_imp_glowsword_n.mp3"}},"char_4244_tocka":{"accent":{"2":"/custom-audio/ops1205/17958ac61adf2738/p_skill_rylntbw_s.mp3"},"apply":{"0":"/custom-audio/ops1205/5961702c64c17cfc/p_imp_rylntbw_d.mp3","1":"/custom-audio/ops1205/5c6e6b546dccf999/p_imp_rylntbw_h.mp3"},"attack":{"-1":"/custom-audio/ops1205/073f88b2c389e423/p_atk_rylntbwfr_n.mp3"},"attacks":{"2":"/custom-audio/ops1205/21ab55c398b60b1f/p_atk_rylntbwfr_s.mp3"},"hit":{"-1":"/custom-audio/ops1205/c7c9f78b58c53967/p_imp_rylntbw_n.mp3"},"hits":{"2":"/custom-audio/ops1205/af14d4070b788701/p_imp_rylntbw_s.mp3"},"skills":{"0":"/custom-audio/ops1205/771733f7e77ff4ce/p_atk_rylntbw_d.mp3","1":"/custom-audio/ops1205/9284ef1aad102043/p_atk_rylntbw_h.mp3","2":"/custom-audio/ops1205/51aac84e35ab0241/b_char_rylntbw_s.mp3"},"trigger":{"2":"/custom-audio/ops1205/86d0efd3cf9ce987/p_imp_rylntbwflt.mp3"}},"char_4245_alga":{"attacks":{"0":"/custom-audio/ops1205/d13d7586ea1b82ac/p_atk_eltrwhp_d.mp3"},"hits":{"0":"/custom-audio/ops1205/faf5af878fd29cee/p_imp_eltrwhp_d.mp3"}},"char_4246_dminon":{"attack":{"-1":"/custom-audio/ops1205/5cb77eba96843d57/p_atk_inrgdsk_n.mp3"},"attacks":{"0":"/custom-audio/ops1205/241371d1ed7cae31/p_atk_inrgdsk_d.mp3","1":"/custom-audio/ops1205/8cda5c7d1e5528c6/p_atk_inrgdsk_h.mp3","2":"/custom-audio/ops1205/e3343584d432d7b5/p_atk_inrgdsk_s.mp3"},"hit":{"-1":"/custom-audio/ops1205/ffec1a3c25e93a20/p_imp_inrgdsk_n.mp3"},"hits":{"0":"/custom-audio/ops1205/a932f215c2f074bd/p_imp_inrgdsk_d.mp3","1":"/custom-audio/ops1205/009abe770519c2bd/p_imp_inrgdsk_h.mp3","2":"/custom-audio/ops1205/51e2be4c5d1bc4a0/p_imp_inrgdsk_s.mp3"},"skills":{"0":"/custom-audio/ops1205/1557f5cf443d697d/p_skill_inrgdskn_d.mp3","1":"/custom-audio/ops1205/137855572ea5fc70/p_skill_inrgdskn_h.mp3","2":"/custom-audio/ops1205/ae11f61cc4cfce14/p_skill_inrgdskn_s.mp3"}},"char_4247_oxi":{"hits":{"0":"/custom-audio/ops1205/21f333453bc6267d/p_imp_xtlfgbw_d.mp3","1":"/custom-audio/ops1205/d71baff68128dfcf/p_imp_xtlfgbwfb_h.mp3","2":"/custom-audio/ops1205/77b62357859826d7/p_imp_xtlfgbwfb_s.mp3"}},"char_426_billro":{"attacks":{"0":"/custom-audio/ops1205/b1dc1bb19670698e/p_atk_goldexplo_n.mp3"}},"char_430_fartth":{"attacks":{"0":"/custom-audio/ops1205/e2d95f0626e71c0d/p_atk_birdarrow_h.mp3"},"hits":{"0":"/custom-audio/ops1205/55b1bf3909d5eadb/p_imp_birdarrow_h.mp3","1":"/custom-audio/ops1205/5585ec6d2a65f84d/p_imp_birdarrow_d.mp3","2":"/custom-audio/ops1205/47c44e71d8b3cbfd/p_imp_birdarrow_s.mp3"}},"char_431_ashlok":{"skills":{"0":"/custom-audio/battle/812de4c47071959b/b_char_atkboost.mp3","1":"/custom-audio/battle/812de4c47071959b/b_char_atkboost.mp3"}},"char_440_pinecn":{"hits":{"0":"/custom-audio/ops1205/fd0e219078668f35/p_atk_staplegun_h.mp3"}},"char_446_aroma":{"attacks":{"0":"/custom-audio/ops1205/d741ebf52709e8da/p_atk_bublwlf_d.mp3"},"hits":{"0":"/custom-audio/ops1205/02bab6a268bef25e/p_imp_bublwlf_d.mp3"},"skills":{"1":"/custom-audio/battle/812de4c47071959b/b_char_atkboost.mp3"}},"char_449_glider":{"attack":{"-1":"/custom-audio/ops1205/8dab6f781b014771/p_atk_berryheal_n.mp3"},"attacks":{"0":"/custom-audio/ops1205/5d38324e312b6e69/p_atk_berryheal_h.mp3","1":"/custom-audio/ops1205/98d5f925a467d69f/p_atk_berryheal_s.mp3"},"hits":{"1":"/custom-audio/ops1205/3fe5421a4ff826af/p_imp_berryheal_s.mp3"},"skills":{"1":"/custom-audio/ops1205/8769a933657da534/b_char_healboost.mp3"}},"char_450_necras":{"hits":{"2":"/custom-audio/ops1205/cb9a74ccc0e4658c/p_imp_prlfrhlrd_s.mp3"}},"char_455_nothin":{"skills":{"0":"/custom-audio/ops1205/0a845f8b26120622/p_skill_dizzy.mp3"}},"char_469_indigo":{"attacks":{"0":"/custom-audio/ops1205/06396ec38fc562be/p_atk_purplemag_n.mp3","1":"/custom-audio/ops1205/06396ec38fc562be/p_atk_purplemag_n.mp3"},"hits":{"0":"/custom-audio/ops1205/97c07ae2b6674063/p_imp_purplemag_n.mp3","1":"/custom-audio/ops1205/90b35743b237247c/p_imp_purplemag_h.mp3"}},"char_472_pasngr":{"attacks":{"0":"/custom-audio/ops1205/f222f322610fe790/p_atk_thunder_h.mp3"},"hits":{"0":"/custom-audio/ops1205/0ec9b5b3e7cc59b3/p_imp_thunder_h.mp3","1":"/custom-audio/ops1205/9fd85c219cdc7d0a/p_imp_thunder_s.mp3","2":"/custom-audio/ops1205/53bf72009e79dd06/p_imp_thunder_d.mp3"}},"char_473_mberry":{"attack":{"-1":"/custom-audio/ops1205/af8f59ef7009be97/p_atk_batonsheal_n.mp3"},"attacks":{"0":"/custom-audio/ops1205/339334e0e3a70131/p_atk_batonsheal_h.mp3"},"hit":{"-1":"/custom-audio/ops1205/4c6306a7ce9c94cc/p_imp_batonsheal_n.mp3"},"hits":{"0":"/custom-audio/ops1205/47f9cce9d66a6aea/p_imp_batonsheal_h.mp3"},"skills":{"1":"/custom-audio/ops1205/8769a933657da534/b_char_healboost.mp3"}},"char_474_glady":{"attacks":{"0":"/custom-audio/ops1205/12adfb40297352c0/p_atk_seasword_h.mp3"},"hits":{"0":"/custom-audio/ops1205/5f5d78a4cd417900/p_imp_seasword_h.mp3","1":"/custom-audio/ops1205/787295d89a560dda/p_imp_seasword_d.mp3"}},"char_479_sleach":{"skills":{"0":"/custom-audio/ops1205/f27a2361db2b93cb/b_char_tactboost.mp3"}},"char_484_robrta":{"skills":{"0":"/custom-audio/ops1205/f27a2361db2b93cb/b_char_tactboost.mp3"}},"char_485_pallas":{"attacks":{"0":"/custom-audio/ops1205/f90edcc6dbd31b95/p_imp_chainwhip_d.mp3"}},"char_488_buildr":{"attacks":{"1":"/custom-audio/ops1205/8f672be126c94f33/p_atk_wrkrhammer_d.mp3"},"hits":{"1":"/custom-audio/ops1205/93ad7726f0252a67/p_imp_wrkrhammer_d.mp3"},"skills":{"1":"/custom-audio/battle/812de4c47071959b/b_char_atkboost.mp3"}},"char_491_humus":{"attacks":{"0":"/custom-audio/ops1205/42485fad1ec4662c/p_atk_sicklemetalhu_d.mp3"},"hits":{"0":"/custom-audio/ops1205/937ba19aff6148b7/p_imp_sicklemetalhu_d.mp3"},"skills":{"1":"/custom-audio/battle/812de4c47071959b/b_char_atkboost.mp3"}},"char_492_quercu":{"attacks":{"0":"/custom-audio/ops1205/cffeba5f5e86d494/p_atk_qcswandheal_n.mp3"},"skills":{"0":"/custom-audio/ops1205/8769a933657da534/b_char_healboost.mp3"}},"char_494_vendla":{"hits":{"1":"/custom-audio/ops1205/d69ebe92f9dd21b9/p_imp_brmblhl_h.mp3"},"skills":{"0":"/custom-audio/battle/812de4c47071959b/b_char_atkboost.mp3","1":"/custom-audio/ops1205/355caeb380b7f048/p_atk_brmblhl_h.mp3"}},"char_496_wildmn":{"attacks":{"0":"/custom-audio/ops1205/54ceb33c2d5ca439/p_imp_spearstab_n.mp3"}},"char_498_inside":{"hits":{"0":"/custom-audio/ops1205/2706a86077c5d1df/p_imp_silncrgun_d.mp3","1":"/custom-audio/ops1205/2ecf74dd4409742b/p_imp_silncrgun_h.mp3"}},"char_499_kaitou":{"attacks":{"0":"/custom-audio/ops1205/84bda254201c6762/p_atk_elemntstff_d.mp3"},"hits":{"0":"/custom-audio/ops1205/3978a6ee2668a403/p_imp_elemntstff_d.mp3"},"skills":{"0":"/custom-audio/battle/812de4c47071959b/b_char_atkboost.mp3"}},"char_600_cpione":{"skills":{"0":"/custom-audio/ops1205/cf88bd6d5c2f17bc/b_char_getcast.mp3","1":"/custom-audio/ops1205/cf88bd6d5c2f17bc/b_char_getcast.mp3","2":"/custom-audio/ops1205/cf88bd6d5c2f17bc/b_char_getcast.mp3"}},"char_601_cguard":{"skills":{"0":"/custom-audio/battle/812de4c47071959b/b_char_atkboost.mp3","1":"/custom-audio/battle/812de4c47071959b/b_char_atkboost.mp3","2":"/custom-audio/battle/812de4c47071959b/b_char_atkboost.mp3"}},"char_602_cdfend":{"skills":{"0":"/custom-audio/ops1205/788a628439ad7dc2/b_char_defboost.mp3","1":"/custom-audio/ops1205/788a628439ad7dc2/b_char_defboost.mp3","2":"/custom-audio/ops1205/788a628439ad7dc2/b_char_defboost.mp3"}},"char_603_csnipe":{"skills":{"0":"/custom-audio/battle/812de4c47071959b/b_char_atkboost.mp3","1":"/custom-audio/battle/812de4c47071959b/b_char_atkboost.mp3","2":"/custom-audio/battle/812de4c47071959b/b_char_atkboost.mp3"}},"char_604_ccast":{"hit":{"-1":"/custom-audio/battle/213443ea46e42667/p_imp_nmag_n.mp3"},"skills":{"0":"/custom-audio/battle/812de4c47071959b/b_char_atkboost.mp3","1":"/custom-audio/battle/812de4c47071959b/b_char_atkboost.mp3","2":"/custom-audio/battle/812de4c47071959b/b_char_atkboost.mp3"}},"char_605_cmedic":{"skills":{"0":"/custom-audio/ops1205/8769a933657da534/b_char_healboost.mp3","1":"/custom-audio/ops1205/8769a933657da534/b_char_healboost.mp3","2":"/custom-audio/ops1205/8769a933657da534/b_char_healboost.mp3"}},"char_606_csuppo":{"skills":{"0":"/custom-audio/battle/812de4c47071959b/b_char_atkboost.mp3","1":"/custom-audio/battle/812de4c47071959b/b_char_atkboost.mp3","2":"/custom-audio/battle/812de4c47071959b/b_char_atkboost.mp3"}},"char_608_acpion":{"hits":{"0":"/custom-audio/ops1205/bc05ab717916ea7a/p_imp_sword_n.mp3"}},"char_609_acguad":{"attacks":{"1":"/custom-audio/ops1205/42d01377b7a16560/p_atk_sword_n.mp3","2":"/custom-audio/ops1205/42d01377b7a16560/p_atk_sword_n.mp3"},"hits":{"1":"/custom-audio/ops1205/bc05ab717916ea7a/p_imp_sword_n.mp3","2":"/custom-audio/ops1205/bc05ab717916ea7a/p_imp_sword_n.mp3"}},"char_611_acnipe":{"attacks":{"1":"/custom-audio/battle/4166420e24c4a292/p_atk_crossbow_n.mp3","2":"/custom-audio/battle/4166420e24c4a292/p_atk_crossbow_n.mp3"},"hits":{"1":"/custom-audio/ops1205/12aac3b29c45c2e1/p_imp_crossbow_n.mp3","2":"/custom-audio/ops1205/12aac3b29c45c2e1/p_imp_crossbow_n.mp3"}},"char_612_accast":{"attacks":{"0":"/custom-audio/ops1205/9d679472650de787/p_atk_gmag_n.mp3","2":"/custom-audio/ops1205/9d679472650de787/p_atk_gmag_n.mp3"},"hit":{"-1":"/custom-audio/battle/213443ea46e42667/p_imp_nmag_n.mp3"},"hits":{"0":"/custom-audio/battle/213443ea46e42667/p_imp_nmag_n.mp3","2":"/custom-audio/battle/213443ea46e42667/p_imp_nmag_n.mp3"}},"char_613_acmedc":{"attacks":{"0":"/custom-audio/ops1205/acab2699f58bccba/p_atk_heal_n.mp3","1":"/custom-audio/ops1205/acab2699f58bccba/p_atk_heal_n.mp3","2":"/custom-audio/ops1205/acab2699f58bccba/p_atk_heal_n.mp3"},"hits":{"0":"/custom-audio/ops1205/6c0b6f357b8d70ea/p_imp_heal_n.mp3","1":"/custom-audio/ops1205/6c0b6f357b8d70ea/p_imp_heal_n.mp3","2":"/custom-audio/ops1205/6c0b6f357b8d70ea/p_imp_heal_n.mp3"}},"char_614_acsupo":{"attacks":{"0":"/custom-audio/ops1205/9f63c1d11ff395c6/p_atk_mgcglv_n.mp3","1":"/custom-audio/ops1205/9f63c1d11ff395c6/p_atk_mgcglv_n.mp3","2":"/custom-audio/ops1205/9f63c1d11ff395c6/p_atk_mgcglv_n.mp3"},"hits":{"0":"/custom-audio/ops1205/19e080a643b725a7/p_imp_mgcglv_n.mp3","1":"/custom-audio/ops1205/19e080a643b725a7/p_imp_mgcglv_n.mp3","2":"/custom-audio/ops1205/19e080a643b725a7/p_imp_mgcglv_n.mp3"}},"char_615_acspec":{"hits":{"2":"/custom-audio/ops1205/ba878dce093d7d89/p_imp_knfssndrg.mp3"}},"char_616_pithst":{"attacks":{"0":"/custom-audio/ops1205/fb1b4b7c06db09c3/p_atk_mgcrd_n.mp3"},"hits":{"0":"/custom-audio/ops1205/40288806542cd4d3/p_imp_mgcrd_n.mp3"},"skills":{"0":"/custom-audio/battle/812de4c47071959b/b_char_atkboost.mp3"}},"char_617_sharp2":{"skills":{"0":"/custom-audio/battle/812de4c47071959b/b_char_atkboost.mp3"}}};
const extraAt = (id,kind,i) => additional[id]?.[kind]?.[i];
const wheelOwner = 'char_4078_bdhkgt';
function wheelAudio(a,e) {
  const x=e[4], u=a.units.get(x.id);
  if(u?.def!==wheelOwner || u.skillIndex!==1 || a.skillLoops.has(x.id)) return;
  a._play(extraAt(wheelOwner,'land',-1),{limited:true,unitKey:x.id+':land',volume:.58});
  a._playSkillLoop(x.id,{url:extraAt(wheelOwner,'wheel',-1),wheel:true},.24);
}
function extraWarm(a,u) {
  if(!a.ctx || a.volumes.muted || a.volumes.sfx<=0 || !additional[u.def] && !additional[u.skin]) return;
  const m=a.getManifest();
  for(const [kind,on] of [['attack',false],['hit',false],['skill',true],['attack',true],['hit',true]]) {
    const q=resolveUnitCue(m,u.def,kind,u.skillIndex,on,u.skin,null);
    if(q.extra) a._buffer(q.url);
  }
  if(u.def===wheelOwner && u.skillIndex===1) {
    a._buffer(extraAt(wheelOwner,'land',-1));a._buffer(extraAt(wheelOwner,'wheel',-1));
  }
}

export function resolveUnitCue(manifest, defId, kind, index, active, skinId, lang, roll = 0) {
  const id = baseCharId(defId);
  const units = manifest?.audio?.sfx?.units;
  const unit = units?.[defId] || units?.[id];
  const skin = skinId && manifest?.chars?.[id]?.skins?.[skinId]?.sfx;
  const indexed = Number.isInteger(index) && (kind === 'skill' || active);
  const group = {skill:'skills', attack:'attacks', hit:'hits'}[kind];
  const own = indexed && group && unit?.[group]?.[index];
  const variant = indexed && group && skin?.[group]?.[index];
  const altVariant = indexed && group && !variant && extraAt(skinId,group,index);
  const altOwn = indexed && group && !own && extraAt(id,group,index);
  const altSkin = !skin?.[kind] && extraAt(skinId,kind,-1);
  const altBase = !unit?.[kind] && extraAt(id,kind,-1);
  const base = own || altOwn || unit?.[kind] || altBase || undefined;
  const selected = variant || altVariant || own || altOwn || skin?.[kind] || altSkin || base;
  const added = !!selected && (selected===altVariant || selected===altOwn || selected===altSkin || selected===altBase);
  const selectedSkin = !!(variant || altVariant || (!(own || altOwn) && (skin?.[kind] || altSkin)));
  const table = selectedSkin ? skin : unit;
  const mode = kind !== 'skill' && !!(variant || altVariant || own || altOwn);
  const mix = mode ? table?.[kind+'Mix']?.[index] : table?.mix?.[kind];
  const poolId = mode ? table?.[kind+'Pools']?.[index] : table?.pools?.[kind];
  const variants = kind === 'skill' && indexed && (skin?.skillVariants?.[index] || unit?.skillVariants?.[index]);
  const choices = altVariant ? null : variants?.[lang];
  if (choices?.length) {
    let remaining = roll * choices.reduce((sum, choice) => sum + choice[1], 0);
    const picked = choices.find(([,weight]) => (remaining -= weight) < 0) || choices[choices.length - 1];
    return {url:picked[0], base:selected, mode, mix, poolId, loop:false, baseLoop:!!table?.skillLoops?.[index]};
  }
  if (added) return {url:selected,base,mode,extra:true,loop:kind==='skill' && !!extraAt(selectedSkin?skinId:id,'loops',index),
    baseLoop:!!(unit?.skillLoops?.[index] || extraAt(id,'loops',index))};
  return {url:selected, base, mode, mix, poolId, loop:kind === 'skill' && indexed && !!table?.skillLoops?.[index],
    baseLoop:kind === 'skill' && indexed && !!unit?.skillLoops?.[index]};
}

/**
 * BGM key for a route + match phase.
 * @param {'title'|'lobby'|'room'|'game'|string} route
 * @param {any} pub m.public (may be null)
 * @param {0|1|null} [combatTrack] the round's own 开战 track index into `bgm.combatAlts` (combatTrackFor; omitted ⇒
 *   plain 'combat', i.e. the manifest's default combat track)
 * @returns {string|null} 'lobby' | 'prep' | 'combat' | 'combat:<i>' | 'unite' | 'boss' | 'boss:<bossId>' | null
 */
export function bgmKeyFor(route, pub, combatTrack = null) {
  if (route !== 'game') return route === 'title' || route === 'lobby' || route === 'room' ? 'lobby' : null;
  const phase = pub?.phase;
  if (!phase) return 'lobby';
  switch (phase) {
    case PHASE.BAND_DRAFT: return null;
    case PHASE.INFO_CHECK: case PHASE.BATTLE_CHECK: case PHASE.RESULT: case PHASE.LOBBY:
      return 'lobby';
    case PHASE.UNITE:
      // 联防 has its own track: the official `escaped_single` / `escaped_multi` levels declare
      // `bgmEvent = corrosion` (level_act1autochess_escaped_*.json), so the rescue phase is not the 作战's track.
      // resolveBgm falls back to `bgm.combat` when a manifest predates it.
      return 'unite';
    case PHASE.COMBAT:
      // 开战 BGM: the round's own track — 骑士之日 / 无畏者 are fixed per round, not drawn (combatTrackFor)
      return combatTrack == null ? 'combat' : `combat:${combatTrack ? 1 : 0}`;
    case PHASE.FINAL_ASSAULT:
      return pub.bossId ? `boss:${pub.bossId}` : 'boss';
    case PHASE.HIDDEN_CORE:
      return pub.hiddenBossId ? `boss:${pub.hiddenBossId}` : pub.bossId ? `boss:${pub.bossId}` : 'boss';
    default:
      return 'prep';
  }
}

/**
 * Resolve a BGM key to { intro?, loop } URLs from the manifest: `boss:<id>` falls back to the generic boss track,
 * `combat:<i>` to the i-th `bgm.combatAlts` entry (and to `bgm.combat` when the manifest has none), and `unite`
 * (联防's own track) to `bgm.combat` when the manifest predates it.
 * @param {any} manifest
 * @param {string|null} key
 * @returns {{ intro: string|null, loop: string }|null}
 */
const DEFAULT_LOBBY_BGM_URL = '/custom-audio/bgm-guicheng-lobby-20261204.mp3';
const DEFAULT_LOBBY_BGM_MIRROR = '/custom-audio/bgm-guicheng-lobby-20261204.mp3';
export function resolveBgm(manifest, key) {
  if (key === 'lobby' && !manifest?.audio?.bgm?.lobby?.loop?.startsWith('/p/')) {
    return { intro: null, loop: DEFAULT_LOBBY_BGM_URL };
  }
  const a = manifest?.audio;
  if (!a || !key) return null;
  let t = null;
  if (key.startsWith('boss:')) t = a.bossBgm?.[key.slice(5)] || a.bgm?.boss;
  else if (key.startsWith('combat:')) t = a.bgm?.combatAlts?.[Number(key.slice('combat:'.length))] || a.bgm?.combat;
  else if (key === 'unite') t = a.bgm?.unite || a.bgm?.combat;
  else t = a.bgm?.[key];
  if (!t || typeof t.loop !== 'string') return null;
  return { intro: typeof t.intro === 'string' ? t.intro : null, loop: t.loop };
}

/**
 * The last round that plays 无畏者 (1–7); from the next round on it is 骑士之日 (8–13) — the official schedule
 * (docs/ASSETS.md "BGM"; the two tracks are the 塞壬唱片 act13side battle themes).
 */
export const COMBAT_TRACK_SWITCH_ROUND = 7;

/**
 * The round's own 开战 track index into `bgm.combatAlts` (plan.mjs order: 0 = `m_bat_kazimierz2_1` 骑士之日,
 * 1 = `m_bat_kazimierz2_2` 无畏者). The mode does not draw these: the official schedule plays one per round, 无畏者
 * through the early rounds (1–7) and 骑士之日 from round 8 to the last normal round (8–13). Everything after that is
 * the boss rounds (最终攻势 / 隐秘核心), which have their own tracks and never ask for `combat:<i>`.
 * @param {number|null|undefined} round m.public.round
 * @returns {0|1|null} null when the round is unknown ⇒ the manifest's plain `combat` track
 */
export function combatTrackFor(round) {
  const r = Number(round);
  if (!Number.isFinite(r) || r < 1) return null;
  return r <= COMBAT_TRACK_SWITCH_ROUND ? 1 : 0;
}

/**
 * Official sound class of a battle unit (audio_data `battle.ON_UNIT_DEAD|BORN.<class>` defaults):
 * 'enemy' | 'char' (operators: b_char_dead “干员被击倒” / b_char_set) | 'token' (summons: b_char_tokendead /
 * b_char_tokenset) | 'device' (stage devices: the act crate trap_1105 dies with b_char_tokendead, no born sound).
 * Band map characters (预备干员-医疗 / Touch, `char_*` ids) are characters although the sim runs them as tokens.
 * @param {{ side?: string, kind?: string, defId?: string, def?: string }|null} info tracked unit (UnitInfo subset)
 */
export function unitSoundClass(info) {
  if (!info) return 'char';
  if (info.side === 'enemy') return 'enemy';
  const id = String(info.defId ?? info.def ?? '');
  if (info.kind === 'device') return 'device';
  if (info.kind === 'token') return /^char_/.test(id) ? 'char' : 'token';
  return 'char';
}

/**
 * URL of the generic token death sound (b_char_tokendead): sfx.battle.tokenDie, else next to charDie — without charDie's
 * content-hash segment, which names charDie's bytes, not this file's (the plain URL is cached for a day).
 */
function tokenDieUrl(manifest) {
  const b = manifest?.audio?.sfx?.battle;
  if (typeof b?.tokenDie === 'string') return b.tokenDie;
  return typeof b?.charDie === 'string' && /b_char_dead\.mp3$/.test(b.charDie) ? unhashedUrl(b.charDie).replace(/b_char_dead\.mp3$/, 'b_char_tokendead.mp3') : null;
}

/**
 * Death sound of a battle unit ('die' event): the unit's own ON_UNIT_DEAD sound, else its class default — only
 * operators play the operator-knocked-down sound (charDie). A summon that fired and was used up (香槟炸弹: its
 * explosion is the sound) is silent, and so is an operator leaving without being knocked out, when the event says so
 * (`reason` ≠ 'killed').
 * @param {any} manifest data/assets.json
 * @param {{ side?: string, kind?: string, defId?: string, def?: string, boss?: boolean }|null} info
 * @param {{ consumed?: boolean, reason?: string|null }} [o]
 * @returns {string|null} sound URL
 */
export function deathSfxUrl(manifest, info, { consumed = false, reason = null } = {}) {
  if (!info || consumed) return null;
  const cls = unitSoundClass(info);
  if (cls === 'char' && reason && reason !== 'killed') return null;
  const own = manifest?.audio?.sfx?.units?.[info.def]?.die;
  if (typeof own === 'string') return own;
  const b = manifest?.audio?.sfx?.battle ?? {};
  if (cls === 'enemy') return (info.boss ? b.enemyDieHeavy : null) ?? b.enemyDie ?? null;
  if (cls === 'char') return typeof b.charDie === 'string' ? b.charDie : null;
  return tokenDieUrl(manifest);
}

/**
 * Deployment sound of an allied unit ('deploy' event): its own ON_UNIT_BORN sound, else operators b_char_set
 * (sfx.battle.deploy), summons b_char_tokenset (tokenDeploy); stage devices have none.
 * @returns {string|null}
 */
export function deploySfxUrl(manifest, info) {
  if (!info || info.side === 'enemy') return null;
  const own = manifest?.audio?.sfx?.units?.[info.def]?.born;
  if (typeof own === 'string') return own;
  const b = manifest?.audio?.sfx?.battle ?? {};
  const cls = unitSoundClass(info);
  if (cls === 'device') return null;
  const url = cls === 'token' ? (b.tokenDeploy ?? b.deploy) : b.deploy;
  return typeof url === 'string' ? url : null;
}

/**
 * Whether a unit's manifest `attack` / `hit` sound may play for its normal attacks: an operator's (`char_*`) sound file
 * of one of its skill modes (`_d` / `_h` / `_s`, see header) may not. Enemy files use `_h` for heavy weapons (always
 * allowed), and so may summons.
 * @param {string} defId the unit's model id (sfx.units key)
 * @param {string} url
 */
export function normalAttackSfx(defId, url) {
  return typeof url === 'string' && !(typeof defId === 'string' && defId.startsWith('char_') && SKILL_MODE_FILE.test(url));
}

/**
 * Gain of a unit's own sound with its manifest mix (sfx.units[id].mix[role]: the official bank's volume): `base` × `vol`,
 * never above `base` (a bank louder than 1 plays as before — community report #30 asked for quieter, not louder).
 * @param {number} base the role's base gain (attack / hit 0.55, die / born / skill 0.8)
 * @param {{ vol?: number }|null|undefined} mix
 */
export function unitGain(base, mix) {
  const v = mix && Number(mix.vol);
  return Number.isFinite(v) && v >= 0 ? base * Math.min(1, v) : base;
}

/**
 * Whether a unit's own sound plays this time: its official bank's chance `mix.p` (sounds with a file over all the weights;
 * 猎狗pro's attack bank 20 of 100). `roll` ∈ [0, 1).
 */
export function unitSoundPlays(mix, roll) {
  const p = mix && Number(mix.p);
  return !(Number.isFinite(p) && p >= 0 && p < 1) || roll < p;
}

/**
 * Voice priorities — the official battle voice types (`audio_data.json battleVoice.voiceTypeOptions`) mapped onto the
 * manifest's slots: BATTLE_START 100, BATTLE_FACE_ENEMY 90, SKILL_ACTIVE 70, PASSIVE_IMP 60, PASSIVE_NOR 50,
 * PLACE_CHAR 20, FOCUS_CHAR 10 (选中干员). The settlement lines are no battle voice of the official scheduler: they sit at
 * 85, above 作战中 (70) but below 接敌 (90), so a battle's last word is never cut off by an ordinary line. The three
 * prep-only slots (编入队伍 / 任命队长 / 干员报到) keep their levels although nothing plays them (see the header).
 */
export const VOICE_PRIORITY = Object.freeze({
  start: 100, faceEnemy: 90,
  skill1: 70, skill2: 70, skill3: 70, skill4: 70,
  resultFour: 85, resultThree: 85, resultTwo: 85, resultLose: 85,
  gacha: 60, squadFirst: 45, squad: 30, place: 20, select: 10,
});

/**
 * Per-unit per-slot cooldowns (ms): the official 10 s of the 作战中 (passive skill) lines, 3 s between 接敌 lines. 选中干员
 * has none — official FOCUS_CHAR `cooldown: 0` (it was 1.5 s until 0.2.2, when a tap in the prep made it audible).
 */
export const VOICE_COOLDOWN_MS = Object.freeze({
  start: 0, faceEnemy: 3000,
  skill1: 10000, skill2: 10000, skill3: 10000, skill4: 10000,
  resultFour: 0, resultThree: 0, resultTwo: 0, resultLose: 0,
  gacha: 0, squadFirst: 0, squad: 0, place: 0, select: 0,
});

/**
 * The slot a player's tap asks for: 选中干员 (official FOCUS_CHAR — priority 10, cooldown 0, `overlapIfSamePriority:
 * true`). The battle lines are timed by the gate's global gap; a tap is the player's own request and answers at once:
 * on an idle channel it always plays (no gap, no cooldown), a newer tap replaces the 选中 line still on air (the same
 * priority, overlapIfSamePriority), and it still never interrupts a higher-priority line (部署, 作战中, 开战 …). Nor does
 * it start a gap of its own: the battle lines keep the gap of the last battle line (a tap restarting it dropped a 部署 /
 * 技能 / 接敌, which the battle asks for once, after a 选中 line shorter than the gap had already ended — many are).
 */
export const VOICE_TAP_SLOTS = Object.freeze(['select']);

/**
 * The line an operator says for a slot, in the chosen dub (settings 语音语言, ui/gameLogic/settings.js VOICE_LANGS,
 * or 'native'): { url, fallback }, or null for an operator no dub voices (the 预备干员 / 原型干员 stand-ins,
 * 盟约·辅助干员, summons) or a slot it lacks. 'cn' draws from `audio.voice`. Any other lang draws from
 * VOICE_TREES (`voiceJp` / `voiceEn` / `voiceKr` / `voiceNative`), the same slots and file names, and falls back
 * to the Chinese line twice over: per slot when that tree lacks it (a file the fetch could not get is left out of
 * the manifest), and per line at play time — `fallback` is the Chinese file of the same name, played when the host
 * does not have the chosen one. A slot with several lines draws one (`random` ∈ [0, 1)).
 * @param {any} audio the manifest's `audio`
 * @param {string} charId
 * @param {string} slot
 * @param {'cn'|'jp'|'en'|'kr'|'native'|string} [lang]
 * @param {() => number} [random]
 * @returns {{ url: string, fallback: string|null } | null}
 */
export function voiceLine(audio, charId, slot, lang = 'cn', random = Math.random) {
  const lines = (line) => (Array.isArray(line) ? line : [line]).filter((u) => typeof u === 'string' && u);
  const draw = (list) => (list.length ? list[Math.min(list.length - 1, Math.floor(random() * list.length))] : null);
  const cn = lines(audio?.voice?.[charId]?.[slot]);
  if (!cn.length && charId==='char_4217_makoto') cn.push(...lines(makotoLines[slot]));
  const tree = VOICE_TREES[lang];
  const dub = tree ? draw(lines(audio?.[tree]?.[charId]?.[slot])) : null;
  if (dub) {
    const file = (u) => u.slice(u.lastIndexOf('/') + 1);
    return { url: dub, fallback: cn.find((u) => file(u) === file(dub)) ?? draw(cn) };
  }
  const url = draw(cn);
  return url ? { url, fallback: null } : null;
}

/**
 * The settlement slot of a finished 作战: 完美作战 ⇒ 3星结束行动 (绝境 / 终极 ⇒ 完成高难行动 instead), a leaked enemy
 * ⇒ 非3星结束行动, nothing killed at all ⇒ 行动失败.
 * @param {{perfect?:boolean, leaked?:number, killed?:number, total?:number, hard?:boolean}} [o]
 * @returns {'resultFour'|'resultThree'|'resultTwo'|'resultLose'}
 */
export function resultVoiceSlot(o = {}) {
  const leaked = Number.isFinite(o.leaked) ? o.leaked : 0;
  const killed = Number.isFinite(o.killed) ? o.killed : 0;
  const total = Number.isFinite(o.total) ? o.total : 0;
  if (o.perfect) return o.hard ? 'resultFour' : 'resultThree';
  if (total > 0 && killed <= 0) return 'resultLose';
  if (leaked > 0) return 'resultTwo';
  return o.hard ? 'resultFour' : 'resultThree';
}

/**
 * Who says a battle's **result** line (结算): an operator of THAT battle's own field. Never the field the player happens
 * to be looking at (review on #73): reading the tracked units of the field on screen made a teammate's operator say the
 * viewer's 作战结束 line while the viewer was watching them.
 * `pp` is that battle's own `perPlayer` entry (BattleResult, sim/Battle.js): `unitsEnd` lists what stood on its field
 * when the battle ended. Its `defId` names the CHESS (`chess_char_*`) or a summon piece (`token_*`, which does not talk);
 * the voice bank belongs to the operator (`char_*`), so `charOf` maps a chess id to its charId (the chess record's
 * `charId`). Without it only ids that already are a charId count — a real result then has no speaker, which is how the
 * line stayed silent in every battle until 0.1.4's fix.
 * Survivors speak first — the line reports how the battle went, and a wiped-out squad is the only case where a fallen
 * operator ends up saying it. Ties are drawn like every other unit sound.
 * @param {{ unitsEnd?: Array<{ defId?: string|null, alive?: boolean }> } | null | undefined} pp that battle's perPlayer
 * @param {() => number} [random]
 * @param {((defId: string) => string|null|undefined) | null} [charOf] chess id → charId
 * @returns {string|null} charId, or null when that battle fielded no operator at all
 */
export function resultSpeaker(pp, random = Math.random, charOf = null) {
  const ops = [];
  for (const u of Array.isArray(pp?.unitsEnd) ? pp.unitsEnd : []) {
    if (!u || typeof u.defId !== 'string') continue;
    const id = u.defId.startsWith('char_') ? u.defId : charOf ? charOf(u.defId) : null;
    if (typeof id === 'string' && id.startsWith('char_')) ops.push({ id, alive: !!u.alive });
  }
  const standing = ops.filter((o) => o.alive);
  const pool = standing.length ? standing : ops;   // only a wiped-out squad is spoken for by a fallen operator
  if (!pool.length) return null;
  return pool[Math.min(pool.length - 1, Math.floor(random() * pool.length))].id;
}

/** Concurrency + cooldown gate for battle SFX. Pure (time is passed in). */
/** Gestures that may unlock audio: iOS Safari only accepts touchend / click / keydown; pointerdown covers the rest. */
const UNLOCK_EVENTS = ['pointerdown', 'touchend', 'click', 'keydown'];

export class SfxLimiter {
  /** @param {{ maxVoices?: number, unitCooldownMs?: number, urlGapMs?: number, maxPerUrl?: number }} [o] */
  constructor(o = {}) {
    this.maxVoices = o.maxVoices ?? MAX_VOICES;
    this.unitCooldownMs = o.unitCooldownMs ?? UNIT_COOLDOWN_MS;
    this.urlGapMs = o.urlGapMs ?? URL_GAP_MS;
    // [ASSUMED] Legacy fallback for sounds without official pool metadata (and prep landing voices).
    this.maxPerUrl = o.maxPerUrl ?? MAX_PER_URL;
    this.active = 0;
    this.lastByUnit = new Map();
    this.lastByUrl = new Map();
    this.activeByUrl = new Map();
  }

  /**
   * Whether a sound may start now; records it when allowed (call `release(url)` when it ends).
   * @param {number} now ms
   * @param {string|number|null} unitKey e.g. `${unitId}:atk`
   * @param {string} url
   */
  tryAcquire(now, unitKey, url, maxPerUrl = this.maxPerUrl) {
    if (this.active >= this.maxVoices) return false;
    if ((this.activeByUrl.get(url) || 0) >= maxPerUrl) return false;
    if (!this.gapsAllow(now, unitKey, url)) return false;
    if (unitKey != null) this.lastByUnit.set(unitKey, now);
    this.lastByUrl.set(url, now);
    if (this.lastByUnit.size > 600) this.lastByUnit.clear();
    if (this.lastByUrl.size > 400) this.lastByUrl.clear();
    this.active += 1;
    this.activeByUrl.set(url, (this.activeByUrl.get(url) || 0) + 1);
    return true;
  }

  /** Read-only gap check before a pool takes over its oldest instance. */
  gapsAllow(now, unitKey, url) {
    if (unitKey != null) {
      const t = this.lastByUnit.get(unitKey);
      if (t != null && now - t < this.unitCooldownMs) return false;
    }
    const u = this.lastByUrl.get(url);
    if (u != null && now - u < this.urlGapMs) return false;
    return true;
  }

  /** A sound started by tryAcquire ended. */
  release(url) {
    this.active = Math.max(0, this.active - 1);
    const n = this.activeByUrl.get(url) || 0;
    if (n <= 1) this.activeByUrl.delete(url); else this.activeByUrl.set(url, n - 1);
  }

  /**
   * Whether `unitKey` is still inside its cooldown at `now` (ms) — read only; a caller that takes a voice by stealing
   * (AudioManager._playLanding) asks first, so a refused key never costs another sound its voice.
   * @param {number} now ms
   * @param {string|number|null} unitKey
   */
  cooling(now, unitKey) {
    if (unitKey == null) return false;
    const t = this.lastByUnit.get(unitKey);
    return t != null && now - t < this.unitCooldownMs;
  }
}

/**
 * Voice gate: one line at a time, a global gap between two lines, a per-unit per-slot cooldown, and takeover by a
 * clearly more important line (the caller fades the playing one out first). A tap's 选中干员 skips the gap and the
 * cooldown on an idle channel, replaces a 选中 line on air and starts no gap itself (VOICE_TAP_SLOTS). Pure — the clock
 * is passed in.
 */
export class VoiceGate {
  /** @param {{ gapMs?: number, preemptMargin?: number, maxUnits?: number }} [o] */
  constructor(o = {}) {
    this.gapMs = Number.isFinite(o.gapMs) ? o.gapMs : VOICE_GAP_MS;
    // a line only takes the channel over when its priority beats the playing one by this margin: an equal-priority
    // line (two 作战中 of different operators) waits for its turn instead of cutting the other off
    this.preemptMargin = Number.isFinite(o.preemptMargin) ? o.preemptMargin : 10;
    this.maxUnits = Number.isFinite(o.maxUnits) ? o.maxUnits : 400;
    this.playing = null;      // { slot, pri } of the line on air
    this.lastAt = -Infinity;
    this.unitUntil = new Map();
  }

  /** Drop all state (a new field must not inherit the previous battle's cooldowns). */
  reset() {
    this.playing = null;
    this.lastAt = -Infinity;
    this.unitUntil.clear();
  }

  /**
   * May a `slot` line from `unitKey` start now?
   * @param {string} slot
   * @param {string|number|null} unitKey the cooldown key (a battle unit id; null = no per-unit cooldown)
   * @param {number} now ms
   * @returns {'play'|'preempt'|'drop'}
   */
  request(slot, unitKey, now) {
    const pri = VOICE_PRIORITY[slot] ?? 0;
    const tap = VOICE_TAP_SLOTS.includes(slot);
    if (this.playing) {
      if (tap && this.playing.slot === slot) return 'preempt';   // a newer tap replaces the 选中 line on air
      if (pri < this.playing.pri + this.preemptMargin) return 'drop';
      return 'preempt';                       // a clearly more important line takes the channel
    }
    if (tap) return 'play';                   // a tap on an idle channel always answers (FOCUS_CHAR cooldown 0, no gap)
    if (now - this.lastAt < this.gapMs) return 'drop';
    if (unitKey != null && now < (this.unitUntil.get(`${unitKey}:${slot}`) || 0)) return 'drop';
    return 'play';
  }

  /** Record a line that started (call right after request() answered play / preempt). */
  start(slot, unitKey, now) {
    this.playing = { slot, pri: VOICE_PRIORITY[slot] ?? 0 };
    if (!VOICE_TAP_SLOTS.includes(slot)) this.lastAt = now;   // the gap is between battle lines: a tap starts none
    const cd = VOICE_COOLDOWN_MS[slot] ?? 0;
    if (unitKey != null && cd > 0) {
      if (this.unitUntil.size > this.maxUnits) this.unitUntil.clear();
      this.unitUntil.set(`${unitKey}:${slot}`, now + cd);
    }
  }

  /** The line ended (naturally, by takeover or by a stop). */
  release() { this.playing = null; }
}

// ---- manager -----------------------------------------------------------------------------------------------

/**
 * Could Web Audio decode this response? A host without the `/media/` route answers 404; some static hosts answer a
 * missing path with 200 + the SPA's index.html instead, and fetching *that* would fail to decode as silently as a
 * 404 would — so the fallback looks at the declared type too.
 *
 * A response that declares no type at all is not treated as wrong: absence of a header is not evidence of an HTML
 * page, and fetch stubs / minimal hosts legitimately omit it.
 * @param {{ ok?: boolean, headers?: { get?: (n: string) => string | null } }} res
 */
function isAudioResponse(res) {
  if (!res || !res.ok) return false;
  const type = res.headers?.get?.('content-type');
  return !type || /^\s*audio\//i.test(type);
}
export class AudioManager {
  /**
   * @param {{ getManifest?: () => any, win?: any, onFailed?: (url: string) => boolean }} [opts]
   *   onFailed: a sound did not load — whether that made the manifest fall back (a cosmetic plugin's file: see the header)
   */
  constructor(opts = {}) {
    this.getManifest = typeof opts.getManifest === 'function' ? opts.getManifest : () => null;
    this.onFailed = typeof opts.onFailed === 'function' ? opts.onFailed : null;
    /** sounds whose failure made the manifest fall back (a cosmetic plugin's file): a caller picks its entry again */
    this.fellBack = new Set();
    this.random = typeof opts.random === 'function' ? opts.random : Math.random;   // a unit sound's chance (mix.p)
    this.win = opts.win ?? (typeof window !== 'undefined' ? window : null);
    this.ctx = null;
    this.master = null;
    this.bgmGain = null;
    this.sfxGain = null;
    this.voiceGain = null;
    this.volumes = { bgm: 0.6, sfx: 0.8, voice: 0.8, muted: false };
    this.buffers = new Map(); // url → Promise<AudioBuffer|null> (insertion order = LRU)
    this.bufBytes = new Map(); // url → decoded PCM bytes (the byte budget of the LRU, see _buffer)
    this.warned = new Set();
    this.limiter = new SfxLimiter();
    this.poolVoices = new Map(); // official bank id → playing instances in start order
    this.poolRequests = new Set(); // decoding / delayed requests; no playing slots reserved
    this.poolLoads = new Map(); // url → coalesced decode requests (one subscriber per URL, even across fields)
    this.poolFieldToken = 0;
    // prep landings (deployCue): their own voices — a full pool hands the oldest one's voice to the newest (_playLanding);
    // no per-file gap (one landing per piece, the cap bounds the overlap), the per-piece cooldown of the battle sounds
    this.landLimiter = new SfxLimiter({ maxVoices: LAND_VOICES, maxPerUrl: LAND_VOICES, urlGapMs: 0 });
    this.landVoices = [];      // the landing sounds holding a voice, oldest first: { url, src, gain, over, release }
    this.landStats = { started: 0, stolen: 0 }; // landing sounds started / taken over since the page opened (dev / tests)
    this.landWarm = false;     // the field view asked for the landing sounds ahead while they could not be fetched (warmLandings)
    this.voiceGate = new VoiceGate();
    this.voiceNode = null;    // { src, gain, url, token } of the line on air
    this.voiceToken = 0;
    this.bondCueNode = null;
    this.bondCueToken = 0;
    this.bondCueScope = null;
    this.voiceOverrides = {};
    this.voiceLang = 'cn';    // settings 语音语言: cn | jp | en | kr (VOICE_TREES; a missing line falls back to audio.voice)
    this.voiceNative = false; // settings 本土语言: an operator with an own-language dub speaks it unless their own pick wins
    this.startVoiceDone = false; // 行动出发 of this field (the first operator deployed says it)
    this.uiVoices = 0;
    this.wantBgm = null;      // desired key (kept while locked)
    this.lastBgmKey = null;   // the key the screen asked for last (refreshBgm)
    this.bgm = null;          // { key, loopUrl, nodes: [{src, gain}], gain }
    this.bgmToken = 0;
    this.bgmStarting = null;  // { url, token } of the loop _startBgm is loading (kept by _trimBuffers while the token holds)
    this.lobbyTrack = null;   // 自定义大厅音乐: { id, read } of the player's own file (setLobbyTrack), else null
    this.onLobbyTrackFailed = null; // called when that file would not decode (the official track plays instead)
    this.units = new Map();   // battle unit id → defId
    this.skillLoops = new Map();
    this.pendingSkill = new Map(); // unit id → the 'skill' tuple that arrived before the unit was known (see _track)
    this.lastAttacker = new Map(); // target id → { def, at, skillIndex, skillActive } of the hostile attack aimed at it (its impact sound,
                                   // including the running skill's own `hits` — 赤刃明霄陈 S3's slash)
    this.consumed = new Set();     // summons used up by their own effect (香槟炸弹 exploded): no death sound
    this.installed = false;
    this._unlock = this._unlock.bind(this);
    this._onVis = this._onVis.bind(this);
  }

  /** Attach gesture unlock + visibility handling. Idempotent. */
  install() {
    if (this.installed || !this.win) return;
    this.installed = true;
    try {
      for (const ev of UNLOCK_EVENTS) this.win.addEventListener(ev, this._unlock, { capture: true, passive: true });
      this.win.document?.addEventListener?.('visibilitychange', this._onVis);
      // iOS / iPadOS: a phone call, Siri or another app puts the context into 'interrupted'; coming back to the page
      // (pageshow / focus) resumes it (plus the next gesture, below)
      this.win.addEventListener?.('pageshow', this._onVis);
      this.win.addEventListener?.('focus', this._onVis);
    } catch { /* ignore */ }
  }

  get unlocked() { return !!this.ctx; }

  /**
   * First user gesture: create the context. The gesture listeners stay until the context actually runs — iOS Safari
   * only counts touchend / click (not pointerdown / touchstart) as activation, so a context created on pointerdown can
   * stay 'suspended' until the finger lifts. A 1-sample silent buffer is played inside the gesture (older WebKit only
   * unlocks output after something was started in a gesture).
   */
  _unlock() {
    if (this.ctx) {
      const st = this.ctx.state;
      if (st === 'running') { this._dropUnlock(); return; }
      if (!this.win?.document?.hidden) {
        this._primeOutput();
        const p = this.ctx.resume?.();
        if (p && typeof p.then === 'function') p.then(() => { if (this.ctx?.state === 'running') this._dropUnlock(); }, () => {});
      }
      return;
    }
    try {
      const AC = this.win?.AudioContext || this.win?.webkitAudioContext;
      if (!AC) return;
      this.ctx = new AC();
      this.master = this.ctx.createGain();
      this.bgmGain = this.ctx.createGain();
      this.sfxGain = this.ctx.createGain();
      this.voiceGain = this.ctx.createGain();
      this.bgmGain.connect(this.master);
      this.sfxGain.connect(this.master);
      this.voiceGain.connect(this.master);
      this.master.connect(this.ctx.destination);
      // iOS / iPadOS: a call, Siri or another app's audio moves a running context to 'interrupted' (or 'suspended');
      // a resume without a gesture may then be refused — listen for the next gesture again (dropped once it runs)
      try {
        this.ctx.addEventListener?.('statechange', () => {
          const s = this.ctx?.state;
          if (s && s !== 'running' && s !== 'closed' && !this.win?.document?.hidden) this._armUnlock();
        });
      } catch { /* ignore */ }
      this._applyVolumes();
      this._primeOutput();
      if (this.landWarm) this.warmLandings();
      if (this.ctx.state === 'running') this._dropUnlock();
      else {
        const p = this.ctx.resume?.();
        if (p && typeof p.then === 'function') p.then(() => { if (this.ctx?.state === 'running') this._dropUnlock(); }, () => {});
      }
      if (this.wantBgm) { const k = this.wantBgm; this.wantBgm = null; this.playBgm(k); }
    } catch (err) {
      this._warn('ctx', err);
      this.ctx = null;
    }
  }

  /** (Re-)attach the gesture listeners after the context stopped running while visible (see _unlock / _onVis). */
  _armUnlock() {
    if (!this._unlockDropped || !this.win) return;
    this._unlockDropped = false;
    try { for (const ev of UNLOCK_EVENTS) this.win.addEventListener(ev, this._unlock, { capture: true, passive: true }); } catch { /* ignore */ }
  }

  /** Remove the first-gesture listeners (the context runs). */
  _dropUnlock() {
    if (this._unlockDropped || !this.win) return;
    this._unlockDropped = true;
    try { for (const ev of UNLOCK_EVENTS) this.win.removeEventListener(ev, this._unlock, { capture: true }); } catch { /* ignore */ }
  }

  /** Start a silent 1-sample buffer (inside a user gesture: unlocks output on older WebKit). */
  _primeOutput() {
    try {
      const c = this.ctx;
      if (!c || typeof c.createBuffer !== 'function') return;
      const src = c.createBufferSource();
      src.buffer = c.createBuffer(1, 1, c.sampleRate || 44100);
      src.connect(c.destination);
      src.start ? src.start(0) : src.noteOn?.(0);
    } catch { /* ignore */ }
  }

  _onVis() {
    try {
      if (!this.ctx) return;
      if (this.win?.document?.hidden) this.ctx.suspend().catch(() => {});
      else if (this.ctx.state !== 'running') {
        // back on the page: resume, and keep a gesture ready in case the browser wants one first (iOS after a call)
        this._armUnlock();
        this.ctx.resume().then(() => { if (this.ctx?.state === 'running') this._dropUnlock(); }, () => {});
      }
    } catch { /* ignore */ }
  }

  _warn(key, err) {
    if (this.warned.has(key)) return;
    this.warned.add(key);
    try { console.warn(`[audio] ${key} unavailable`, err?.message || err || ''); } catch { /* ignore */ }
  }

  /**
   * Set channel volumes (0..1) and mute.
   * @param {{ bgm?: number, sfx?: number, voice?: number, muted?: boolean }} v
   */
  setVolumes(v) {
    const n = (x, d) => (Number.isFinite(x) ? Math.max(0, Math.min(1, x)) : d);
    const wasSilent = this.bgmSilent;
    this.volumes = {
      bgm: n(v?.bgm, this.volumes.bgm),
      sfx: n(v?.sfx, this.volumes.sfx),
      voice: n(v?.voice, this.volumes.voice),
      muted: typeof v?.muted === 'boolean' ? v.muted : this.volumes.muted,
    };
    this._applyVolumes();
    if (this.volumes.muted || this.volumes.sfx <= 0) this.stopBondCue();
    // the music became audible again: download and start the track the screen wants now (none was fetched meanwhile)
    if (wasSilent && !this.bgmSilent && this.ctx && this.wantBgm) { const k = this.wantBgm; this.wantBgm = null; this.playBgm(k); }
    if (this.landWarm && this.ctx && !this.volumes.muted && this.volumes.sfx > 0) this.warmLandings();
  }

  /** Is the music silent — muted, or the BGM volume at 0? Then no BGM is downloaded (playBgm). */
  get bgmSilent() { return this.volumes.muted || this.volumes.bgm <= 0; }

  /**
   * The voice dub (settings 语音语言): a VOICE_LANGS value plays that tree (voiceLine), anything else `audio.voice`
   * (中文, the default). The line on air finishes in its own dub; the next one follows the setting. A per-operator
   * override (the second argument, settings.voiceOverrides) wins when this server has that tree (voiceLangFor).
   * Changing the global language does not clear those overrides.
   * @param {string} lang
   * @param {Record<string, string>} [overrides]
   */
  setVoiceLang(lang, overrides = this.voiceOverrides) {
    this.voiceLang = VOICE_LANGS.includes(lang) ? lang : 'cn';
    this.voiceOverrides = sanitizeVoiceOverrides(overrides);
  }

  /**
   * The settings' 本土语言 switch: an operator with an own-language dub (`audio.voiceNative`) speaks it instead of
   * the global dub; the operator's own pick still wins (voiceLangFor).
   * @param {boolean} on
   */
  setVoiceNative(on) {
    this.voiceNative = on === true;
  }

  /** The dub `charId` speaks now (voiceLangFor), given the manifest this manager reads. */
  _voiceLangOf(charId) {
    return voiceLangFor(charId, this.voiceLang, this.voiceOverrides, { native: this.voiceNative, audio: this.getManifest()?.audio });
  }

  _applyVolumes() {
    if (!this.ctx) return;
    try {
      const t = this.ctx.currentTime;
      this.master.gain.setTargetAtTime(this.volumes.muted ? 0 : 1, t, 0.03);
      // perceptual curve
      this.bgmGain.gain.setTargetAtTime(this.volumes.bgm ** 2 * 0.55, t, 0.05);
      this.sfxGain.gain.setTargetAtTime(this.volumes.sfx ** 2 * 0.9, t, 0.03);
      // no 0.9: a voice line is already mastered as loud as the rest of the official mix (settings 干员语音 tunes it)
      this.voiceGain.gain.setTargetAtTime(this.volumes.voice ** 2, t, 0.03);
    } catch { /* ignore */ }
  }

  /** A sound did not load: tell `onFailed` (a cosmetic plugin's file falls back) and remember that it did. */
  _failed(url) {
    try { if (this.onFailed?.(url)) { this.fellBack.add(url); return true; } } catch { /* ignore */ }
    return false;
  }

  /** Fetch + decode (cached, LRU). Resolves null on failure. */
  _buffer(url) {
    if (!this.ctx || typeof url !== 'string' || !url) return Promise.resolve(null);
    const hit = this.buffers.get(url);
    if (hit) {
      this.buffers.delete(url);
      this.buffers.set(url, hit);
      return hit;
    }
    const p = (async () => {
      try {
        let ab;
        if (url.startsWith(LOCAL_BGM)) {
          // 自定义大厅音乐: the bytes of the player's own file (setLobbyTrack), never a request
          const own = this.lobbyTrack;
          if (!own || url !== LOCAL_BGM + own.id) return null;
          ab = await own.read();
        } else {
          // Extension-less URL first so download managers leave the BGM alone; a host without /media/ still works.
          const media = mediaUrl(url);
          const mirror = this.getManifest()?.audio?.sfx?.mirrors?.[url];
          let res;
          try { res = await fetch(media); }
          catch (error) { if (!mirror) throw error; }
          if (mirror && !isAudioResponse(res)) {
            try { await res?.body?.cancel?.(); } catch {}
            res = await fetch(mirror);
          }
          if (media !== url && !isAudioResponse(res)) {
            // Drop the unusable response (404, or a 200 that is really index.html) before trying the original URL.
            try { await res.body?.cancel?.(); } catch { /* the fallback request matters more than draining this one */ }
            res = await fetch(url);
          }
          if (!res.ok) throw new Error(`HTTP ${res.status}`);
          ab = await res.arrayBuffer();
        }
        const buf = await this.decodeBytes(ab);
        if (!buf && !url.startsWith(LOCAL_BGM)) this._failed(url);
        return buf;
      } catch (err) {
        this._warn(url, err);
        if (!url.startsWith(LOCAL_BGM)) this._failed(url);
        return null;
      }
    })();
    this.buffers.set(url, p);
    p.then((buf) => {
      // a decode that finishes after its entry left the cache (evicted while loading, or the player's own track
      // replaced or switched off meanwhile — setLobbyTrack) records nothing: bufBytes only ever counts entries of
      // `buffers`, so the budget of _trimBuffers can never keep a size it has no entry to evict (#814 review)
      if (this.buffers.get(url) !== p) return;
      if (!buf) {
        // A transient load failure must not silence this cue for the remainder of the game.
        setTimeout(() => { if (this.buffers.get(url) === p) this.buffers.delete(url); }, 5000);
        return;
      }
      try {
        this.bufBytes.set(url, pcmBytes(buf));
        this._trimBuffers();
      } catch { /* ignore */ }
    }, () => {});
    this._trimBuffers();
    return p;
  }

  /**
   * Decode audio bytes in this manager's context (null before the first gesture, or when the bytes do not decode).
   * ui/lobbyMedia.js checks the player's own music with it, and hands the result to setLobbyTrack (no second decode).
   * @param {ArrayBuffer} ab @returns {Promise<AudioBuffer|null>}
   */
  decodeBytes(ab) {
    const ctx = this.ctx;
    if (!ctx) return Promise.resolve(null);
    return new Promise((resolve) => {
      try {
        const r = ctx.decodeAudioData(ab, resolve, () => resolve(null));
        if (r && typeof r.then === 'function') r.then(resolve, () => resolve(null));
      } catch { resolve(null); }
    });
  }

  /** The loops the music needs now: the playing one, and the one being started (the latest playBgm's). */
  _bgmInUse() {
    const urls = new Set();
    if (this.bgm?.loopUrl) urls.add(this.bgm.loopUrl);
    if (this.bgmStarting && this.bgmStarting.token === this.bgmToken) urls.add(this.bgmStarting.url);
    return urls;
  }

  /**
   * Evict least-recently-used buffers until both the entry count and the decoded-PCM budget hold. The count alone is
   * not enough once voice lines are in the cache: 180 of them are ~100 MB of PCM (a voice decodes to 0.4–1.3 MB).
   * The loop that plays or is being started is never evicted. It counts, but the other sounds always keep at least half
   * the budget: one track alone can be past it (the official 190.9 s m_bat_kazimierz2_2_loop is ~73 MB of PCM at
   * 48 kHz stereo, the player's own lobby music up to ~140 MB), and before, such a track flushed every sound and then
   * itself on each start, as `bgm` is still null while it loads (#814 review) [ASSUMED: the half]. Over the budget,
   * idle tracks (BIG_BUFFER) leave first, then the LRU walk.
   */
  _trimBuffers() {
    const keep = this._bgmInUse();
    let bytes = 0;
    let kept = 0;
    for (const [url, n] of [...this.bufBytes]) {
      if (!this.buffers.has(url)) { this.bufBytes.delete(url); continue; } // never a size without its entry (see _buffer)
      if (keep.has(url)) kept += n; else bytes += n;
    }
    const limit = Math.max(BUFFER_BYTES - kept, BUFFER_BYTES / 2);
    if (this.buffers.size <= BUFFER_CACHE && bytes <= limit) return;
    const drop = (url) => {
      bytes -= this.bufBytes.get(url) || 0;
      this.buffers.delete(url);
      this.bufBytes.delete(url);
    };
    if (bytes > limit) {
      for (const url of [...this.buffers.keys()]) {
        if (bytes <= limit) break;
        if (!keep.has(url) && (this.bufBytes.get(url) || 0) > BIG_BUFFER) drop(url);
      }
    }
    for (const url of [...this.buffers.keys()]) {
      if (this.buffers.size <= BUFFER_CACHE && bytes <= limit) break;
      // never evict the music in use (a voice keeps its own reference to its buffer)
      if (!keep.has(url)) drop(url);
    }
  }

  /** Release combat/voice PCM buffers when leaving a match back to lobby, keeping small UI SFX warm. */
  trimIdleBuffers(maxBytes = 4 * 1024 * 1024, maxEntries = 28) {
    const keep = this._bgmInUse();
    let bytes = 0;
    for (const [url, n] of [...this.bufBytes]) {
      if (!this.buffers.has(url)) { this.bufBytes.delete(url); continue; }
      if (!keep.has(url)) bytes += n;
    }
    const drop = (url) => {
      bytes -= this.bufBytes.get(url) || 0;
      this.buffers.delete(url);
      this.bufBytes.delete(url);
    };
    for (const url of [...this.buffers.keys()]) {
      if (!keep.has(url) && (this.bufBytes.get(url) || 0) > 512 * 1024) drop(url);
    }
    for (const url of [...this.buffers.keys()]) {
      if (this.buffers.size <= maxEntries && bytes <= maxBytes) break;
      if (!keep.has(url)) drop(url);
    }
  }

  /** Preload a list of URLs (e.g. UI SFX) once unlocked. */
  preload(urls) {
    if (!this.ctx) return;
    for (const u of Array.isArray(urls) ? urls : []) this._buffer(u);
  }

  // ---- BGM ------------------------------------------------------------------------------------------------

  /**
   * Switch BGM (null stops). Same loop URL ⇒ no restart. Before the first gesture, or while the music is silent
   * (`bgmSilent`), the key is only remembered (`wantBgm`) and nothing is downloaded; a different track that is still
   * playing stops. `_unlock` / `setVolumes` start the remembered track once it can be heard.
   * @param {string|null} key see bgmKeyFor
   */
  playBgm(key) {
    try {
      // a local event's own music (crisisMusic.js): a segment of one song, looped, switched on the bar
      const seg = this.bgmOverride?.(key);
      if (seg) { this._playSeg(key, seg); return; }
      if (this.lobbyMusicOverride?.(key)) { this.wantBgm = null; ++this.bgmToken; this._fadeOutBgm(); return; }
      this.lastBgmKey = key;
      if(this.uniteLeakIntro){this.wantBgm=key;return;}
      if (!this.ctx) { this.wantBgm = key; return; }
      if (this.bgmSilent) {
        this.wantBgm = key;
        const silentTrack = this._bgmTrack(key);
        if (this.bgm && silentTrack && this.bgm.loopUrl === silentTrack.loop) { this.bgm.key = key; return; }
        ++this.bgmToken; // a start still waiting for its download stays silent too
        this._fadeOutBgm();
        return;
      }
      this.wantBgm = null;
      const track = this._bgmTrack(key);
      if (this.bgm && track && this.bgm.loopUrl === track.loop) { ++this.bgmToken; this.bgm.key = key; return; }
      if (!track && !this.bgm) return;
      const token = ++this.bgmToken;
      if (!track) { this._fadeOutBgm();return; }
      this._startBgm(key, track, token);
    } catch (err) { this._warn('bgm', err); }
  }

  /**
   * The manifest changed under the music (a cosmetic plugin switched on or off, a room's set arriving, a file that fell
   * back — main.js): the screen's track again — playBgm keeps the same loop playing and starts another one.
   */
  refreshBgm() {
    if (this.lastBgmKey != null) this.playBgm(this.lastBgmKey);
  }

  /**
   * 自定义大厅音乐 (ui/lobbyMedia.js): the player's own file in place of the lobby's track, wherever bgmKeyFor answers
   * 'lobby' (title, lobby, room, briefing, draft, 协议启动, result) — through the same BGM gain, fades and volume. `own` = { id, read }
   * (`read` resolves the file's bytes, decoded here: nothing is fetched), or null for the manifest's track again. The
   * screen's track changes at once. `decoded`: the AudioBuffer the file's check already made in this context
   * (decodeBytes), cached as the track instead of a second decode; like any idle track it leaves the cache first when
   * no lobby screen plays it (_trimBuffers).
   * @param {{ id: string, read: () => Promise<ArrayBuffer>, decoded?: AudioBuffer | null } | null} own
   */
  setLobbyTrack(own) {
    const prev = this.lobbyTrack;
    this.lobbyTrack = own && typeof own.read === 'function' && own.id ? { id: String(own.id), read: own.read } : null;
    if (prev && prev.id !== this.lobbyTrack?.id) { this.buffers.delete(LOCAL_BGM + prev.id); this.bufBytes.delete(LOCAL_BGM + prev.id); }
    const url = this.lobbyTrack ? LOCAL_BGM + this.lobbyTrack.id : null;
    if (url && own.decoded && this.ctx && !this.buffers.has(url) && pcmBytes(own.decoded) > 0) {
      this.buffers.set(url, Promise.resolve(own.decoded));
      this.bufBytes.set(url, pcmBytes(own.decoded));
    }
    this.refreshBgm();
    this._trimBuffers();
  }

  /** The track of a BGM key: the player's own lobby music (setLobbyTrack), else the manifest's (resolveBgm). */
  _bgmTrack(key) {
    if (key === 'lobby' && this.lobbyTrack) return { intro: null, loop: LOCAL_BGM + this.lobbyTrack.id };
    return resolveBgm(this.getManifest(), key);
  }

  async _startStreamBgm(key, track, token) {
    const ctx = this.ctx;
    if (!ctx || typeof Audio !== 'function' || typeof ctx.createMediaElementSource !== 'function') return false;
    const el = new Audio();
    el.loop = true;
    el.preload = 'auto';
    el.crossOrigin = 'anonymous';
    const primary = mediaUrl(track.loop);
    const ready = await new Promise((resolve) => {
      let settled = false;
      const done = (ok) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        el.oncanplay = null;
        el.onerror = null;
        resolve(ok);
      };
      const timer = setTimeout(() => done(false), 6000);
      el.oncanplay = () => done(true);
      const mirror = this.getManifest()?.audio?.sfx?.mirrors?.[track.loop] || (track.loop === DEFAULT_LOBBY_BGM_URL ? DEFAULT_LOBBY_BGM_MIRROR : null);
      const fallbacks = [track.loop !== primary ? track.loop : '', mirror || ''].filter(Boolean);
      let fbIdx = 0;
      el.onerror = () => {
        while (fbIdx < fallbacks.length) {
          const next = new URL(fallbacks[fbIdx++], globalThis.location?.href || 'http://localhost').href;
          if (el.src !== next) { el.src = next; el.load(); return; }
        }
        done(false);
      };
      el.src = primary;
      el.load();
    });
    const destroyEl = () => {
      try { el.pause(); el.removeAttribute('src'); el.load(); } catch { /* ignore */ }
    };
    if (!ready || token !== this.bgmToken || !this.ctx || this.ctx !== ctx) {
      destroyEl();
      return ready ? true : false;
    }
    const introBuf = track.intro ? await this._buffer(track.intro) : null;
    if (token !== this.bgmToken || !this.ctx || this.ctx !== ctx) {
      destroyEl();
      return true;
    }
    if (track.intro && !introBuf && this.fellBack.has(track.intro)) {
      destroyEl();
      return false;
    }
    try {
      const src = ctx.createMediaElementSource(el);
      const loopGain = ctx.createGain();
      const gain = ctx.createGain();
      src.connect(loopGain);
      loopGain.connect(gain);
      gain.connect(this.bgmGain);
      const nodes = [];
      let handoffTimer = 0;
      if (!introBuf) {
        loopGain.gain.value = 1;
        const t0 = ctx.currentTime + 0.02;
        gain.gain.setValueAtTime(0, t0);
        gain.gain.linearRampToValueAtTime(1, t0 + FADE_S);
        await el.play();
        if (token !== this.bgmToken || this.ctx !== ctx) {
          try { src.disconnect(); loopGain.disconnect(); gain.disconnect(); } catch { /* ignore */ }
          destroyEl();
          return true;
        }
        this._fadeOutBgm();
      } else {
        this._fadeOutBgm();
        const t0 = ctx.currentTime + 0.03;
        gain.gain.setValueAtTime(0, t0);
        gain.gain.linearRampToValueAtTime(1, t0 + FADE_S);
        const introSrc = ctx.createBufferSource();
        introSrc.buffer = introBuf;
        const introGain = ctx.createGain();
        introSrc.connect(introGain);
        introGain.connect(gain);
        const end = t0 + introBuf.duration;
        const xf = Math.min(XFADE_S, introBuf.duration / 2);
        const loopAt = Math.max(t0, end - xf);
        introGain.gain.setValueAtTime(1, loopAt);
        introGain.gain.linearRampToValueAtTime(0, end);
        loopGain.gain.setValueAtTime(0, t0);
        introSrc.onended = () => {
          try { introGain.disconnect(); } catch {}
          if (track.intro && !this._bgmInUse().has(track.intro)) {
            this.buffers.delete(track.intro);
            this.bufBytes.delete(track.intro);
          }
        };
        introSrc.start(t0);
        nodes.push({ src: introSrc, gain: introGain });
        const startLoopStream = () => {
          handoffTimer = 0;
          if (token !== this.bgmToken || this.ctx !== ctx) return;
          const nowT = ctx.currentTime;
          loopGain.gain.cancelScheduledValues(nowT);
          loopGain.gain.setValueAtTime(0, nowT);
          loopGain.gain.linearRampToValueAtTime(1, nowT + Math.max(0.08, xf));
          el.play().catch(() => {});
        };
        const delayMs = Math.max(0, (loopAt - ctx.currentTime) * 1000 - 20);
        if (delayMs <= 15) startLoopStream();
        else handoffTimer = setTimeout(startLoopStream, delayMs);
      }
      this.bgm = {
        key,
        loopUrl: track.loop,
        streamed: true,
        nodes,
        gain,
        dispose: (fadeLen = FADE_S) => {
          if (handoffTimer) { clearTimeout(handoffTimer); handoffTimer = 0; }
          setTimeout(() => {
            try { src.disconnect(); loopGain.disconnect(); } catch { /* ignore */ }
            destroyEl();
          }, Math.max(50, (fadeLen + 0.25) * 1000));
        },
      };
      this.lobbyMusicBgmStarted?.(key);
      return true;
    } catch {
      destroyEl();
      return false;
    }
  }

  async _startBgm(key, track, token) {
    // Stream HTTP loops (both plain and intro+loop battle/boss tracks) via <audio> to save 50-85 MB PCM per track!
    if (!track.loop.startsWith(LOCAL_BGM) && !this.buffers.has(track.loop)
        && typeof Audio === 'function' && typeof this.ctx?.createMediaElementSource === 'function') {
      this.bgmStarting = { url: track.loop, token };
      if (await this._startStreamBgm(key, track, token)) return;
      if (token !== this.bgmToken || !this.ctx) return;
    }
    // kept by _trimBuffers while it loads (before the first await: a cache miss below trims at once)
    this.bgmStarting = { url: track.loop, token };
    const [intro, loop] = await Promise.all([track.intro ? this._buffer(track.intro) : null, this._buffer(track.loop)]);
    if (token !== this.bgmToken || !this.ctx) return;
    // the player's own lobby track that would not load (its file gone or no longer decodable): the official track, and
    // ui/lobbyMedia.js is told (onLobbyTrackFailed) so the switch shows it off
    if (!loop && this.lobbyTrack && track.loop === LOCAL_BGM + this.lobbyTrack.id) {
      this.buffers.delete(track.loop);
      this.lobbyTrack = null;
      try { this.onLobbyTrackFailed?.(); } catch { /* ignore */ }
      const official = this._bgmTrack(key);
      if (official) this._startBgm(key, official, token);
      return;
    }
    // a cosmetic plugin's track that would not load: the track the manifest names now (its entry fell back)
    if ((!loop && this.fellBack.has(track.loop)) || (track.intro && !intro && this.fellBack.has(track.intro))) {
      const again = this._bgmTrack(key);
      if (again && (again.loop !== track.loop || again.intro !== track.intro)) { this._startBgm(key, again, token); return; }
    }
    if (!loop) return;
    this._fadeOutBgm(); // Keep the old track until the replacement has decoded.
    try {
      const ctx = this.ctx;
      const gain = ctx.createGain();
      gain.connect(this.bgmGain);
      const t0 = ctx.currentTime + 0.05;
      gain.gain.setValueAtTime(0, t0);
      gain.gain.linearRampToValueAtTime(1, t0 + FADE_S);
      const nodes = [];
      let loopAt = t0;
      if (intro) {
        const s = ctx.createBufferSource();
        s.buffer = intro;
        const g = ctx.createGain();
        s.connect(g); g.connect(gain);
        s.start(t0);
        const end = t0 + intro.duration;
        const xf = Math.min(XFADE_S, intro.duration / 2);
        g.gain.setValueAtTime(1, Math.max(t0, end - xf));
        g.gain.linearRampToValueAtTime(0, end);
        nodes.push({ src: s, gain: g });
        loopAt = end - xf;
      }
      const s = ctx.createBufferSource();
      s.buffer = loop;
      s.loop = true;
      const g = ctx.createGain();
      s.connect(g); g.connect(gain);
      if (intro) {
        g.gain.setValueAtTime(0, loopAt);
        g.gain.linearRampToValueAtTime(1, loopAt + Math.min(XFADE_S, intro.duration / 2));
      }
      s.start(loopAt);
      nodes.push({ src: s, gain: g });
      this.bgm = { key, loopUrl: track.loop, nodes, gain };
      this.lobbyMusicBgmStarted?.(key);
    } catch (err) { this._warn('bgm-start', err); }
  }

  /** Fade the playing track out, now or from `at` (ctx time) over `len` seconds. */
  _fadeOutBgm(at = null, len = FADE_S) {
    const cur = this.bgm;
    this.bgm = null;
    if (!cur || !this.ctx) return;
    try {
      cur.dispose?.(len);
      const t = Math.max(at ?? 0, this.ctx.currentTime);
      cur.gain.gain.cancelScheduledValues(t);
      cur.gain.gain.setValueAtTime(cur.gain.gain.value, t);
      cur.gain.gain.linearRampToValueAtTime(0, t + len);
      for (const n of cur.nodes) { try { n.src.stop(t + len + 0.05); } catch { /* ignore */ } }
      setTimeout(() => { try { cur.gain.disconnect(); } catch { /* ignore */ } }, (t - this.ctx.currentTime + len + 0.3) * 1000);
    } catch { /* ignore */ }
  }

  /**
   * Play a segment of one song (`bgmOverride`): from `start`, then [loopStart, loopEnd) on repeat, each repeat joined by
   * a short crossfade (no seam from the decoder's padding or a cut tail). Moving between two segments of the same song
   * waits for the playing one's next downbeat (`grid` + k·`bar`, song seconds) and cuts over there, so the beat runs on.
   * @param {string} key
   * @param {{ id: string, url: string, start: number, loopStart: number, loopEnd: number, bar?: number, grid?: number }} seg
   */
  _playSeg(key, seg) {
    this.lastBgmKey = key;
    if (!this.ctx || this.bgmSilent) {
      this.wantBgm = key;
      if (this.ctx && this.bgm && this.bgm.segId !== seg.id) { ++this.bgmToken; this._fadeOutBgm(); }
      return;
    }
    this.wantBgm = null;
    if (this.bgm?.segId === seg.id) { this.bgm.key = key; return; }
    const token = ++this.bgmToken;
    Promise.resolve(this._buffer(seg.url)).then((buf) => {
      if (token !== this.bgmToken || !this.ctx || !buf) return;
      try {
        const ctx = this.ctx, cur = this.bgm, now = ctx.currentTime;
        let at = now + 0.05, cut = false;
        if (cur?.songUrl === seg.url && seg.bar && cur.posAt) {
          const p = cur.posAt(now + 0.12);
          const next = seg.grid + Math.ceil((p - seg.grid) / seg.bar - 1e-3) * seg.bar;
          at = now + 0.12 + (next - p); cut = true;
        }
        const gain = ctx.createGain();
        gain.connect(this.bgmGain);
        gain.gain.setValueAtTime(0, Math.max(now, at - 0.02));
        gain.gain.linearRampToValueAtTime(1, cut ? at + 0.03 : at + FADE_S);
        if (cut) this._fadeOutBgm(at - 0.01, 0.12); else this._fadeOutBgm();
        this.bgm = this._segPlayer(key, seg, buf, gain, at);
        this.lobbyMusicBgmStarted?.(key);
      } catch (err) { this._warn('bgm-seg', err); }
    });
  }

  _segPlayer(key, seg, buf, gain, t0) {
    const ctx = this.ctx, XF = 0.08;
    const nodes = [], pieces = [];
    const piece = (when, offset, until, fadeIn) => {
      const src = ctx.createBufferSource(), g = ctx.createGain();
      src.buffer = buf; src.connect(g); g.connect(gain);
      const end = when + (until - offset);
      if (fadeIn) { g.gain.setValueAtTime(0, when); g.gain.linearRampToValueAtTime(1, when + XF); }
      g.gain.setValueAtTime(1, end - XF / 2); g.gain.linearRampToValueAtTime(0, end + XF / 2);
      src.start(when, Math.max(0, offset)); src.stop(end + XF / 2 + 0.02);
      const n = { src, gain: g };
      nodes.push(n); pieces.push({ when, offset, end });
      src.onended = () => { const i = nodes.indexOf(n); if (i >= 0) nodes.splice(i, 1); try { g.disconnect(); } catch { /* ignore */ } };
      if (pieces.length > 4) pieces.shift();
      return end;
    };
    let end = piece(t0, seg.start, seg.loopEnd, false);
    // queue the next repeat a few seconds ahead: it starts half a crossfade early, from just before loopStart
    const timer = setInterval(() => {
      if (end - ctx.currentTime < 4) end = piece(end - XF / 2, seg.loopStart - XF / 2, seg.loopEnd, true);
    }, 1000);
    const posAt = (t) => { let p = pieces[0]; for (const q of pieces) if (q.when <= t) p = q; return p.offset + (t - p.when); };
    return { key, loopUrl: seg.url, songUrl: seg.url, segId: seg.id, nodes, gain, posAt, dispose: () => clearInterval(timer) };
  }

  // ---- SFX ------------------------------------------------------------------------------------------------

  /**
   * True while a cue of `scope` started less than `ms` ago. One preparation update can both add layers (m.layer → layerGain)
   * and raise the active-bond count (screens/game.js): the second trigger of that same update keeps the playing cue
   * instead of cutting it off and starting it again. A later gain still replaces the cue at once (no cooldown).
   */
  bondCueRecent(scope, ms = 400) {
    if (this.bondCueScope !== scope || typeof performance === 'undefined') return false;
    return performance.now() - (this.bondCueAt || 0) < ms;
  }

  /** The official ADD_BOND bank has maxSoundAllowed=1 / popOldest=true. No extra cooldown. */
  stopBondCue(scope = null) {
    if (scope && this.bondCueScope !== scope) return;
    this.bondCueToken++;
    this.bondCueScope = null;
    const cur = this.bondCueNode;
    this.bondCueNode = null;
    if (!cur) return;
    try { cur.src.stop(); } catch { /* already ended */ }
    cur.end();
  }

  /**
   * @param {string} url @param {number} volume @param {string} [scope]
   * @param {(() => unknown) | null} [again] the cue's URL picked from the manifest again — played instead once when this
   *   one was a cosmetic plugin's file that would not load (its entry fell back: see the header), like _play's
   */
  _playBondCue(url, volume, scope = 'prep', again = null) {
    this.stopBondCue();
    const token = this.bondCueToken, ctx = this.ctx;
    if (!ctx || !url || this.volumes.muted || this.volumes.sfx <= 0) return;
    this.bondCueScope = scope;
    this.bondCueAt = typeof performance !== 'undefined' ? performance.now() : 0;
    this._buffer(url).then((buf) => {
      if (!buf && again && this.fellBack.has(url) && token === this.bondCueToken && ctx === this.ctx) {
        const next = again();
        if (typeof next === 'string' && next !== url) this._playBondCue(next, volume, scope);
        return;
      }
      if (!buf || token !== this.bondCueToken || ctx !== this.ctx || this.volumes.muted || this.volumes.sfx <= 0) return;
      let src, gain;
      const end = () => {
        try { src?.disconnect(); gain?.disconnect(); } catch { /* ignore */ }
        if (this.bondCueNode?.src === src) this.bondCueNode = null;
      };
      try {
        src = ctx.createBufferSource(); gain = ctx.createGain();
        src.buffer = buf;
        gain.gain.value = Math.max(0, Math.min(1.5, volume));
        src.connect(gain); gain.connect(this.sfxGain);
        src.onended = end;
        this.bondCueNode = { src, gain, end };
        src.start();
      } catch { end(); }
    }, () => {});
  }

  /** One cue per real gain, including several layers at once or an inactive bond. */
  layerGain(bondId, add, scope = 'prep') {
    if (typeof bondId === 'string' && bondId && Number.isFinite(add) && add > 0) this.sfx('bondUp', { volume: 0.7, scope });
  }

  /**
   * @param {string} url
   * @param {{ volume?: number, rate?: number, limited?: boolean, unitKey?: string | null, again?: (() => unknown) | null, pool?: any }} [o]
   *   again: the sound's URL picked from the manifest again — played instead once when this one was a cosmetic plugin's
   *   file that would not load (its entry fell back: see the header)
   */
  _play(url, { volume = 1, rate = 1, limited = false, unitKey = null, again = null, pool = null, fallback = null } = {}) {
    if (!this.ctx || !url || this.volumes.muted || this.volumes.sfx <= 0) return;
    if (limited && pool) { this._playPool(url, { volume, unitKey, again, pool, fallback }); return; }
    const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
    if (limited) { if (!this.limiter.tryAcquire(now, unitKey, url)) return; }
    else if (this.uiVoices >= 12) return;
    else this.uiVoices += 1;
    const release = () => { if (limited) this.limiter.release(url); else this.uiVoices = Math.max(0, this.uiVoices - 1); };
    const ctx = this.ctx;
    const field = this.poolFieldToken;
    const current = () => ctx === this.ctx && (!limited || field === this.poolFieldToken)
      && !this.volumes.muted && this.volumes.sfx > 0;
    const decoded = this._buffer(url).then(buf => {
      if (buf || !current()) return buf;
      const replacement = again && this.fellBack.has(url) ? again() : null;
      const next = replacement && replacement !== url ? replacement : fallback;
      return typeof next === 'string' && next !== url ? this._buffer(next) : null;
    });
    decoded.then((buf) => {
      if (!buf || !current()) { release(); return; }
      try {
        const s = this.ctx.createBufferSource();
        s.buffer = buf;
        s.playbackRate.value = rate;
        const g = this.ctx.createGain();
        g.gain.value = Math.max(0, Math.min(1.5, volume));
        s.connect(g); g.connect(this.sfxGain);
        let done = false;
        const end = () => { if (!done) { done = true; release(); try { g.disconnect(); } catch { /* ignore */ } } };
        s.onended = end;
        setTimeout(end, (buf.duration / rate) * 1000 + 250); // safety if onended never fires
        s.start();
      } catch { release(); }
    }, release);
  }

  /**
   * Official attack/hit pool (#680, audio_data.json soundFXBanks). Decode and delay are bounded separately from
   * playing voices: admission/takeover happens only when playback is due, so a sustained stream cannot keep
   * replacing sources before any start. [ASSUMED] Pending caps/coalescing/expiry, audio-clock due admission and
   * field-owned cancellation are web-client scheduling guards (review #680).
   */
  _playPool(url, { volume, unitKey, again, pool, fallback }) {
    const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
    let load = this.poolLoads.get(url);
    const key = `${pool.id}:${unitKey ?? ''}`;
    const previous = load?.get(key);
    if (previous) { this._dropPoolRequest(previous); load.delete(key); }
    if (this.poolRequests.size >= POOL_PENDING_MAX || (!load && this.poolLoads.size >= POOL_PENDING_MAX)) return;
    const req = { url, volume, unitKey, again, pool, fallback, ctx: this.ctx, token: this.poolFieldToken, at: now, timer: null };
    this.poolRequests.add(req);
    if (load) { load.set(key, req); return; }
    load = new Map([[key, req]]);
    this.poolLoads.set(url, load);
    try {
      this._buffer(url).then(buf => this._poolDecoded(url, load, buf), () => this._poolDecoded(url, load, null));
    } catch { this._poolDecoded(url, load, null); }
  }

  _poolRequestCurrent(req) {
    return this.poolRequests.has(req) && req.token === this.poolFieldToken && req.ctx === this.ctx
      && !this.volumes.muted && this.volumes.sfx > 0;
  }

  _dropPoolRequest(req) {
    clearTimeout(req.timer);
    this.poolRequests.delete(req);
  }

  _poolDecoded(url, load, buf) {
    this.poolLoads.delete(url);
    const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
    for (const req of load.values()) {
      if (!this._poolRequestCurrent(req) || now - req.at > POOL_DECODE_MAX_MS) { this._dropPoolRequest(req); continue; }
      if (!buf) {
        this._dropPoolRequest(req);
        const replacement = req.again && this.fellBack.has(url) ? req.again() : null;
        const next = replacement && replacement !== url ? replacement : req.fallback;
        if (typeof next === 'string' && next !== url) this._play(next, { volume: req.volume, limited: true, unitKey: req.unitKey, pool: req.pool });
        continue;
      }
      const path = unhashedUrl(url).replace(/^\/assets\/audio\/sfx\//, '');
      const sound = req.pool.sounds?.[path];
      const delay = Math.max(0, sound?.delay || 0);
      const due = req.ctx.currentTime + delay;
      const ready = () => {
        if (!this._poolRequestCurrent(req)) { this._dropPoolRequest(req); return; }
        // Wall timers also run while AudioContext is suspended. Keep the file's delay on the audio clock.
        const remaining = due - req.ctx.currentTime;
        if (remaining > 1e-6) {
          req.timer = setTimeout(ready, Math.max(10, remaining * 1000));
          return;
        }
        this._dropPoolRequest(req);
        this._startPool(req, buf, sound);
      };
      ready();
    }
    load.clear();
  }

  /** Admit only playing instances. A zero official cap is unlimited within the remake's global budget. */
  _startPool({ ctx, url, volume, unitKey, pool }, buf, sound) {
    const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
    if (!this.limiter.gapsAllow(now, unitKey, url)) return;
    const voices = this.poolVoices.get(pool.id) || [];
    const limit = pool.maxSoundAllowed > 0 ? pool.maxSoundAllowed : Infinity;
    const oldest = voices.length >= limit ? voices[0] : null;
    if (oldest && !pool.popOldest) return;
    if (!oldest && this.limiter.active >= this.limiter.maxVoices) return;
    const lo = sound?.minPitch > 0 ? sound.minPitch : 1;
    const hi = sound?.maxPitch >= lo ? sound.maxPitch : lo;
    // [ASSUMED] Uniform draw within the played file's official range; absent cosmetic files use pitch 1 / delay 0.
    const rate = lo + (hi - lo) * Math.max(0, Math.min(1, this.random()));
    let src, gain, timer, acquired = false, done = false;
    const end = () => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      if (acquired) {
        this.limiter.release(url);
        const index = voices.indexOf(voice);
        if (index >= 0) voices.splice(index, 1);
        if (!voices.length) this.poolVoices.delete(pool.id);
      }
      try { src?.disconnect(); gain?.disconnect(); } catch { /* ignore */ }
    };
    const voice = { stop: () => { try { src?.stop(); } catch { /* already ended */ } end(); } };
    try {
      src = ctx.createBufferSource(); gain = ctx.createGain();
      src.buffer = buf; src.playbackRate.value = rate;
      gain.gain.value = Math.max(0, Math.min(1.5, volume));
      src.connect(gain); gain.connect(this.sfxGain);
      if (oldest) oldest.stop();
      acquired = this.limiter.tryAcquire(now, unitKey, url, Infinity);
      if (!acquired) { end(); return; }
      voices.push(voice); this.poolVoices.set(pool.id, voices);
      src.onended = end;
      src.start(ctx.currentTime);
      timer = setTimeout(end, buf.duration / rate * 1000 + 250);
    } catch { end(); }
  }

  /** Field replacement, battle exit and screen cleanup invalidate downloads/delays and stop every playing pool source. */
  stopPoolSounds() {
    for (const id of this.skillLoops.keys()) this._stopSkillLoop(id);
    this.poolFieldToken++;
    for (const req of this.poolRequests) this._dropPoolRequest(req);
    // Keep empty loads subscribed: clearing this map would attach more handlers to the same stalled promise next field.
    for (const load of this.poolLoads.values()) load.clear();
    for (const voices of this.poolVoices.values()) for (const voice of [...voices]) voice.stop();
  }

  /**
   * UI sound by name (sfx.ui keys). Unknown names are ignored.
   * @param {string} name
   * @param {{ volume?: number, scope?: string }} [o]
   */
  sfx(name, o = {}) {
    try {
      const pick = () => this.getManifest()?.audio?.sfx?.ui?.[name];
      const url = pick();
      if (typeof url === 'string') {
        if (name === 'bondUp') this._playBondCue(url, o.volume ?? 0.9, o.scope, pick);
        else this._play(url, { volume: o.volume ?? 0.9, again: pick });
      }
    } catch { /* ignore */ }
  }

  /** Battle sound by name (sfx.battle keys), limited like unit sounds. */
  battle(name, o = {}) {
    try {
      const pick = () => this.getManifest()?.audio?.sfx?.battle?.[name];
      const url = pick();
      if (typeof url === 'string') this._play(url, { volume: o.volume ?? 0.7, limited: true, unitKey: o.unitKey ?? `b:${name}`, again: pick });
    } catch { /* ignore */ }
  }

  /**
   * Per-unit sound (attack/hit/skill/die/born), throttled.
   * @param {string} defId charId/tokenId/enemyId (or chess id — mapped via its spine/char id by the caller)
   * @param {'attack'|'hit'|'skill'|'die'|'born'} kind
   * @param {number|string} unitId battle unit id (cooldown key)
   * @param {number} [skillIndex] the unit's equipped skill slot (0-based)
   * @param {boolean} [skillActive] whether that skill runs right now (`attacks` / `hits` need it, see header)
   * @returns {boolean} whether a unit-specific sound exists
   */
  unit(defId, kind, unitId, skillIndex, skillActive = false, skinId = null) {
    try {
      if (packUnit(this, defId, kind, unitId, skillIndex, skillActive)) return true;
      const lang = kind === 'skill' ? this._voiceLangOf(baseCharId(defId)) : null;
      const roll = kind === 'skill' ? this.random() : 0;
      const pick = () => resolveUnitCue(this.getManifest(), defId, kind, skillIndex, skillActive, skinId, lang, roll);
      const cue = pick();
      if (defId===WIS && kind==='skill' && skillIndex===2 && !cue.url) cue.url=cue.base=switchSounds.cast;
      if (defId === KAL && kind === 'skill' && (skillIndex === 1 || skillIndex === 2)
          && !this.getManifest()?.chars?.[defId]?.skins?.[skinId]?.sfx?.skills?.[skillIndex]) {
        cue.url = cue.base = kalClips[skillIndex === 1 ? 'cast2' : 'cast3'];
      }
      if (typeof cue.url !== 'string') return false;
      if ((kind === 'attack' || kind === 'hit') && !cue.mode && !cue.extra && !normalAttackSfx(defId, cue.url)
          && this.getManifest()?.audio?.sfx?.units?.[baseCharId(defId)]?.normalCues?.[kind] !== cue.url
          && this.getManifest()?.chars?.[baseCharId(defId)]?.skins?.[skinId]?.sfx?.normalCues?.[kind] !== cue.url) return false;
      if (!unitSoundPlays(cue.mix, this.random())) return true;
      if (kind === 'skill') {
        const accent = this.getManifest()?.audio?.sfx?.units?.[defId]?.skillAccents?.[skillIndex] || extraAt(baseCharId(defId),"accent",skillIndex);
        if (accent) this._play(accent, {volume:.65, limited:true, unitKey:unitId+':cast-accent'});
      }
      const volume = unitGain(kind === 'attack' || kind === 'hit' ? .55 : .8, cue.mix);
      if (cue.loop) {
        this._playSkillLoop(unitId, cue, volume);
      } else {
        const params = this.getManifest()?.audio?.sfx?.pools?.[cue.poolId];
        this._play(cue.url, {volume, limited:true, unitKey:unitId+':'+kind,
          pool:params ? {...params, id:cue.poolId} : null,
          again:() => pick().url, fallback:cue.url !== cue.base ? cue.base : null});
      }
      return true;
    } catch { return false; }
  }

  _stopSkillLoop(id) {
    const current = this.skillLoops.get(id);
    if (!current) return;
    this.skillLoops.delete(id);
    current.stop?.();
  }

  async _playSkillLoop(id, cue, volume) {
    this._stopSkillLoop(id);
    const ctx = this.ctx;
    if (!ctx || this.volumes.muted || this.volumes.sfx <= 0) return;
    const handle = {};
    this.skillLoops.set(id, handle);
    let src, gain, acquired = false, url = cue.url, loop = true;
    const finish = () => {
      if (this.skillLoops.get(id) === handle) this.skillLoops.delete(id);
      if (acquired) { acquired = false; this.limiter.release(url); }
      src?.disconnect(); gain?.disconnect();
    };
    try {
      let buffer = await this._buffer(url);
      if (!buffer && cue.base && cue.base !== url && this.skillLoops.get(id) === handle) {
        url = cue.base; loop = cue.baseLoop;
        buffer = await this._buffer(url);
      }
      if (this.skillLoops.get(id) !== handle || !buffer || this.ctx !== ctx || this.volumes.muted || this.volumes.sfx <= 0) {
        finish(); return;
      }
      acquired = this.limiter.tryAcquire(performance.now(), id+(cue.wheel?':wheel':':skill'), url);
      if (!acquired) { finish(); return; }
      src = ctx.createBufferSource(); gain = ctx.createGain();
      src.buffer = buffer; src.loop = loop; gain.gain.value = volume;
      src.connect(gain); gain.connect(this.sfxGain);
      src.onended = finish;
      handle.stop = () => { src.onended = null; try { src.stop(); } finally { finish(); } };
      src.start();
    } catch { finish(); }
  }

  // ---- operator battle voice ----------------------------------------------------------------------------------

  /**
   * Play an operator's battle line (the tree voiceLangFor picks — voiceLine; a slot with several lines draws one
   * at random).
   * Every caller is a running battle's own event stream or its settlement, except 选中干员: the detail panel opening on
   * an operator the player tapped, in every phase (ui/detailPanel.js `voice`; the owner's request of 2026-10-08). The
   * line must pass VoiceGate: one at a time, a global gap, a per-unit cooldown, higher priority wins.
   * @param {string} charId e.g. 'char_263_skadi'
   * @param {'start'|'faceEnemy'|'select'|'place'|'skill1'|'skill2'|'skill3'|'skill4'|'squad'|'squadFirst'
   *   |'resultFour'|'resultThree'|'resultTwo'|'resultLose'|'gacha'} slot
   * @param {{ unitKey?: string|number|null, volume?: number }} [o] `unitKey` = the cooldown key (a battle unit id)
   * @returns {boolean} whether such a line exists and started
   */
  voice(charId, slot, o = {}) {
    try {
      if (!this.ctx || !this.voiceGain || this.volumes.muted || this.volumes.voice <= 0) return false;
      if (typeof charId !== 'string' || typeof slot !== 'string') return false;
      // the chosen dub's line (settings 语音语言), with the Chinese file of the same name as its fallback (voiceLine)
      const pick = () => voiceLine(this.getManifest()?.audio, charId, slot, this._voiceLangOf(charId));
      const line = pick();
      if (!line) return false;
      const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
      const verdict = this.voiceGate.request(slot, o.unitKey ?? null, now);
      if (verdict === 'drop') return false;
      if (verdict === 'preempt') this._stopVoice();
      this.voiceGate.start(slot, o.unitKey ?? null, now);
      const token = ++this.voiceToken;
      this._playVoice(line.url, token, o.volume, line.fallback, pick);
      return true;
    } catch (err) { this._warn('voice', err); return false; }
  }

  /**
   * 试听 (the per-operator dropdown): one line of `charId` in `lang`, outside a battle — roster and DIY details are
   * no battle, so it skips VoiceGate's cooldowns and takes the voice channel over from whatever is on air.
   * An omitted `lang` (跟随全局, or a saved choice this server does not have) uses voiceLangFor. An explicit lang
   * plays that tree, with the Chinese file of the same name when the line is missing.
   * @param {string} charId
   * @param {string} [lang] cn | jp | en | kr | native
   * @returns {boolean} whether a line exists and started
   */
  previewVoice(charId, lang) {
    try {
      if (!this.ctx || !this.voiceGain || this.volumes.muted || this.volumes.voice <= 0) return false;
      if (typeof charId !== 'string') return false;
      const slots = this.getManifest()?.audio?.voice?.[charId] ?? (charId==='char_4217_makoto' ? makotoLines : null);
      if (!slots || typeof slots !== 'object') return false;
      const slot = ['select', 'place', 'start'].find((s) => slots[s]) || Object.keys(slots)[0];
      if (!slot) return false;
      const resolved = VOICE_PICKS.includes(lang) ? lang : this._voiceLangOf(charId);
      const line = voiceLine(this.getManifest()?.audio, charId, slot, resolved);
      if (!line) return false;
      this._stopVoice();
      this.voiceGate.start(slot, null, typeof performance !== 'undefined' ? performance.now() : Date.now());
      const token = ++this.voiceToken;
      this._playVoice(line.url, token, 1, line.fallback);
      return true;
    } catch (err) { this._warn('voice-preview', err); return false; }
  }

  /**
   * Fetch/decode and start one voice line through the voice channel. `fallback`: the line to play instead when this one
   * cannot be loaded (a JP file the host lacks → the Chinese file of the same name; voiceLine) — same token, same gate.
   * `again`: the slot's line picked from the manifest again — played instead (once) when this one was a cosmetic plugin's
   * file that would not load (its entry fell back: see the header).
   */
  _playVoice(url, token, volume, fallback = null, again = null) {
    // `token` is the line's own `voiceToken`. Every deferred step below — the decode, a failed fetch, `onended` and the
    // safety timer — can land AFTER this line was taken over or stopped: `voiceToken` has moved on and the channel then
    // belongs to the line that replaced it. So each step re-checks its token and, when it is stale, touches NOTHING:
    // `_stopVoice` (takeover / stop) and `setFieldUnits` released the gate themselves. An unconditional release here let
    // a stale callback free the channel the NEW line had just taken, and the next line walked in on top of it (review
    // on #73).
    const failed = () => {
      if (token !== this.voiceToken) return;   // taken over / stopped meanwhile: not ours to release
      const next = again && this.fellBack.has(url) ? again() : null;
      if (next && next.url !== url && this.ctx && this.voiceGain) this._playVoice(next.url, token, volume, next.fallback);
      else if (fallback && fallback !== url && this.ctx && this.voiceGain) this._playVoice(fallback, token, volume);
      else this.voiceGate.release();
    };
    this._buffer(url).then((buf) => {
      if (token !== this.voiceToken) return;   // taken over / stopped while it decoded: not ours to release
      if (!buf) { failed(); return; }
      if (!this.ctx || !this.voiceGain) { this.voiceGate.release(); return; }
      try {
        const src = this.ctx.createBufferSource();
        src.buffer = buf;
        const gain = this.ctx.createGain();
        gain.gain.value = Math.max(0, Math.min(1.5, Number.isFinite(volume) ? volume : 1));
        src.connect(gain); gain.connect(this.voiceGain);
        const node = { src, gain, url, token };
        let done = false;
        const end = () => {
          if (done) return;
          done = true;
          // this line's own end (natural, or the safety timer): only the line that still owns the channel may free it.
          // A stale end is the takeover's leftovers — `_stopVoice` already faded it out and released the gate.
          if (token === this.voiceToken) {
            if (this.voiceNode === node) this.voiceNode = null;
            this.voiceGate.release();
          }
          try { gain.disconnect(); } catch { /* ignore */ }
        };
        src.onended = end;
        setTimeout(end, (buf.duration + 0.3) * 1000); // safety if onended never fires
        src.start();
        this.voiceNode = node;
      } catch (err) {
        this._warn('voice-play', err);
        if (token === this.voiceToken) this.voiceGate.release();
      }
    }, failed);
  }

  /** Fade the line on air out (a higher priority line is taking the channel over). */
  _stopVoice() {
    const cur = this.voiceNode;
    this.voiceNode = null;
    this.voiceToken += 1;              // a line still decoding must not start afterwards
    this.voiceGate.release();
    if (!cur || !this.ctx) return;
    try {
      const t = this.ctx.currentTime;
      cur.gain.gain.cancelScheduledValues(t);
      cur.gain.gain.setValueAtTime(cur.gain.gain.value, t);
      cur.gain.gain.linearRampToValueAtTime(0, t + VOICE_XFADE_S);
      cur.src.stop(t + VOICE_XFADE_S + 0.02);
    } catch { /* ignore */ }
  }

  // ---- battle events ------------------------------------------------------------------------------------------

  /** Reset the unit map for a new field (m.field.units = UnitInfo[]). */
  setFieldUnits(units) {
    this.stopPoolSounds();
    this.stopBondCue();
    this.units.clear();
    this.lastHealer?.clear();
    // unit ids belong to one battle: a cast still held for a unit of the field left must not sound for a unit of the new
    // one that happens to share its id
    this.pendingSkill.clear();
    this.lastAttacker.clear(); this.pendingMakoto=null; this.wisPending?.clear(); this.kalTime=null; this.kalPending=null; this.wolfPulse=null;
    this.consumed.clear();
    // a new field is a new battle: the first operator deployed says 行动出发 again and no cooldown carries over
    this.startVoiceDone = false;
    try { this.voiceGate.reset(); this._stopVoice(); } catch { /* ignore */ }
    for (const u of Array.isArray(units) ? units : []) this._track(u);
  }

  // Restore history silently. The render view may have buffered the start before audio entered this field.
  restoreSkillEvents(events) {
    for (const e of events) {
      if (e?.[0] === 'fx' && e[1] === 'packTalentNotes') packEvent(this, e, null, true);
      if (e?.[0] !== 'skill' && e?.[0] !== 'die') continue;
      const unit = this.units.get(e[1]);
      if (!unit) continue;
      if (e[0] === 'skill') { unit.skillActive = !!e[2]; unit.hasSkillEvent = true; }
      if (e[0] === 'die') { unit.skillActive = false; unit.hasSkillEvent = false; }
    }
  }

  syncSkillSnapshot(tuples) {
    if (!Array.isArray(tuples)) return;
    for (const t of tuples) {
      if (!Array.isArray(t) || !Number.isInteger(t[7])) continue;
      const u = this.units.get(t[0]);
      if (u?.side === 'ally' && !u.hasSkillEvent) u.skillActive = !!(t[7] & UF.SKILL);
    }
  }

  _track(u) {
    if (!u || typeof u !== 'object' || u.id == null) return;
    // UnitInfo.spine is the model id (charId / tokenId / enemyId) — the key of sfx.units; kind/defId pick the
    // official class sounds (operator vs summon vs device). `skillActive` follows the ['skill', id, 1] / 0 events.
    this.units.set(u.id, { def: u.diy?.charId || u.spine || u.defId, voice: u.voice || u.spine || u.defId, defId: u.defId ?? null, kind: u.kind ?? null, side: u.side, boss: !!u.boss, skin:u.skin||null,
      skillIndex: Number.isInteger(u.diy?.skillIndex) ? u.diy.skillIndex : Number.isInteger(u.skillIndex) ? u.skillIndex : null, skillActive: !!u.skillActive });
    const info = this.units.get(u.id);
    if (info.def===PERSONA) {
      info.voice=PERSONA;
      if(this.ctx && !this.volumes.muted && this.volumes.voice>0)
        for(const url of [...makotoLines.start,...(makotoLines['skill'+(info.skillIndex+1)]||[])])this._buffer(url);
    }
    warmPack(this, info);
    extraWarm(this, info);
    if (this.ctx && !this.volumes.muted && this.volumes.sfx > 0) {
      const keys = info.def===WIS && info.skillIndex===2 ? ['cast','fire','hit','blast'] :
        info.def===PERSONA ? ['change','light','dark'] : [];
      for (const key of keys) this._buffer(switchSounds[key]);
    }
    if (info.def === KAL && this.ctx && !this.volumes.muted && this.volumes.sfx > 0) {
      const extra = info.skillIndex === 1 ? ['cast2','damageShot','healShot','damageHit','healHit']
        : info.skillIndex === 2 ? ['cast3','transportShot','depart','land'] : [];
      for (const k of ['normal', ...extra]) this._buffer(kalClips[k]);
    }
    if(info.def==='char_1038_whitw2' && info.skillIndex===2 && this.ctx && !this.volumes.muted && this.volumes.sfx>0)
      for(const url of Object.values(wolfClips))this._buffer(url);
    const preload = this.getManifest()?.audio?.sfx?.units?.[info.def]?.skillPreload?.[info.skillIndex];
    if (this.ctx && !this.volumes.muted && this.volumes.sfx > 0 && Array.isArray(preload)) {
      for (const url of preload) this._buffer(url);
    }
    // a cast that arrived before this unit was known (handleBattleEvents): it sounds now, once
    const held = this.pendingSkill.get(u.id);
    if (held) {
      this.pendingSkill.delete(u.id);
      this.handleBattleEvents([held]);
    }
  }

  /** Play a resolved battle sound for a unit event, limited like unit sounds. */
  _playUnitUrl(url, unitKey, volume = 0.8) {
    if (typeof url === 'string') this._play(url, { volume, limited: true, unitKey });
  }

  /**
   * The landing sound of a prep piece that plays its Start clip again (render/units.js land(), PR #416: the round start's
   * replay of the own board, a purchase, a move onto or across the board): the sound its battle deployment makes
   * (deploySfxUrl — its own ON_UNIT_BORN sound with the bank's mix, else b_char_set / b_char_tokenset) at the same gains,
   * through the SFX channel (volume, mute) and the landing voices (_playLanding: at most LAND_VOICES at once, the oldest
   * taken over by the newest, a cooldown per piece) — every landing is heard, one after another.
   * @param {{ def?: string|null, defId?: string|null, kind?: string|null }} info the piece: its model id (the sfx.units
   *   key), its chess / token id and its kind ('op' | 'token' — the official sound class, unitSoundClass)
   * @param {string|number} key the piece (its cooldown key)
   * @returns {boolean} whether the piece has a landing sound (a silent roll of its bank still counts)
   */
  deployCue(info, key) {
    try {
      const m = this.getManifest();
      const u = { def: info?.def ?? null, defId: info?.defId ?? null, kind: info?.kind ?? null, side: 'ally' };
      const url = deploySfxUrl(m, u);
      if (!url) return false;
      const own = url === m?.audio?.sfx?.units?.[u.def]?.born;
      const mix = own ? m.audio.sfx.units[u.def].mix?.born : null;
      if (unitSoundPlays(mix, this.random())) this._playLanding(url, `land:${key}`, own ? unitGain(0.8, mix) : 0.5);
      return true;
    } catch { return false; }
  }

  /**
   * Play a landing sound in the landing voices: never dropped for want of a voice — over LAND_VOICES (any file) the oldest
   * landing, playing or still loading, gives its voice up (_stealLanding) and the new one starts; only the per-piece
   * cooldown refuses one (the same piece twice within UNIT_COOLDOWN_MS: one landing never sounds twice), checked before
   * anything is taken over. The battle limiter is not touched. Muted or at SFX volume 0, nothing happens.
   * @param {string} url
   * @param {string} unitKey the piece's cooldown key (`land:<view id>`)
   * @param {number} volume gain of this sound under the SFX channel
   */
  _playLanding(url, unitKey, volume) {
    if (!this.ctx || typeof url !== 'string' || !url || this.volumes.muted || this.volumes.sfx <= 0) return;
    const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
    const pool = this.landLimiter;
    if (pool.cooling(now, unitKey)) return;
    while (!pool.tryAcquire(now, unitKey, url)) {
      if (!this.landVoices.length) return;   // (a full pool always holds voices; never loop on a refusal it cannot lift)
      this._stealLanding(this.landVoices[0]);
    }
    const v = { url, src: null, gain: null, over: false, release: null };
    v.release = () => {
      if (v.over) return;
      v.over = true;
      pool.release(url);
      const i = this.landVoices.indexOf(v);
      if (i >= 0) this.landVoices.splice(i, 1);
    };
    this.landVoices.push(v);
    this._buffer(url).then((buf) => {
      if (v.over || !buf || !this.ctx) { v.release(); return; }   // taken over while it loaded: it never starts
      try {
        const s = this.ctx.createBufferSource();
        s.buffer = buf;
        const g = this.ctx.createGain();
        g.gain.value = Math.max(0, Math.min(1.5, volume));
        s.connect(g); g.connect(this.sfxGain);
        v.src = s; v.gain = g;
        let done = false;
        const end = () => { if (done) return; done = true; v.release(); try { g.disconnect(); } catch { /* ignore */ } };
        s.onended = end;
        setTimeout(end, (buf.duration || 0) * 1000 + 250); // safety if onended never fires
        s.start();
        this.landStats.started += 1;
      } catch { v.release(); }
    }, v.release);
  }

  /** A landing sound gives its voice to a newer one: the voice is free at once, the sound fades out over LAND_STEAL_S. */
  _stealLanding(v) {
    v.release();
    this.landStats.stolen += 1;
    if (!v.src || !v.gain || !this.ctx) return;
    try {
      const t = this.ctx.currentTime;
      const g = v.gain.gain;
      g.cancelScheduledValues(t);
      g.setValueAtTime(g.value, t);
      g.linearRampToValueAtTime(0, t + LAND_STEAL_S);
      v.src.stop(t + LAND_STEAL_S + 0.005);
    } catch { /* ignore */ }
  }

  /**
   * Fetch the generic landing sounds ahead (b_char_set / b_char_tokenset, ~30 KB together), so the round start's first
   * landings never wait for a download (a wait would bunch the chain's first sounds together). The field view asks when a
   * match screen comes up (render/app.js createFieldView); before the first gesture, or while the SFX are silent, the wish
   * is kept (`landWarm`) and _unlock / setVolumes fetch then. An own deploy sound loads with the first landing that uses it.
   */
  warmLandings() {
    if (!this.ctx || this.volumes.muted || this.volumes.sfx <= 0) { this.landWarm = true; return; }
    this.landWarm = false;
    const b = this.getManifest()?.audio?.sfx?.battle;
    for (const url of [b?.deploy, b?.tokenDeploy]) if (typeof url === 'string') this._buffer(url);
  }

  /**
   * React to `b.ev` tuples (DESIGN §8.2).
   * @param {any[]} ev
   */
// The S3 kit stops the caster's normal atk. Free wolves also emit 'drone'
  // once a second, so wait for the immediately following damage before biting.
  wolfEvent(e,now) {
    const prev=this.wolfPulse;
    this.wolfPulse=null;
    const play=(id,file,volume)=>this._play(wolfClips[file],{volume,limited:true,unitKey:id+':wolf:'+file});
    if(prev && e[0]==='dmg' && e[3]==='arts' && now-prev.at<180 && this.units.get(prev.id)===prev.source && (!prev.source.wolfTargets || prev.source.wolfTargets.has(e[1]))) {
      if(!prev.source.wolfAttached?.has(e[1])){
        play(prev.id,'arrive',.48);
        (prev.source.wolfAttached??=new Set()).add(e[1]);
      }
      play(prev.id,'bite',.55);
    }
    if(e[0]!=='fx')return;
    const id=e[1]==='droneLock'?e[4]?.src:e[4]?.id;
    const u=this.units.get(id);
    if(u?.def!=='char_1038_whitw2'||u.skillIndex!==2)return;
    if(e[1]==='drones'){
      u.wolfTargets??=new Set();
      play(id,'launch',.6);
    } else if(e[1]==='droneLock'){
      u.wolfTargets?.add(e[4].id);
      u.wolfAttached?.delete(e[4].id);
      play(id,'mark',.38);
    } else if(e[1]==='drone' && u.skillActive){
      this.wolfPulse={id,source:u,at:now};
    }
  }

// Advance delayed secondary bursts on the battle clock (including pause and double speed).
  // One pending impact per shot, independent of the target's last damage source.
  // The last round can close the skill before the projectile arrives.
  wisShot(id, u) {
    const skin = this.getManifest()?.chars?.[WIS]?.skins?.[u.skin]?.sfx;
    const shot = skin?.attacks?.[2] || switchSounds.fire;
    this._play(shot, {volume:.68, limited:true, unitKey:id+':wisFire', fallback:switchSounds.fire});
    const hit = skin?.hits?.[2] || switchSounds.hit;
    const queue = this.wisPending ??= new Map();
    if (queue.has(id)) this.wisImpact(id);
    queue.set(id,{hit, at:this.kalTime, field:this.poolFieldToken});
    if (!Number.isFinite(this.kalTime)) this.wisImpact(id);
  }

  wisImpact(id) {
    const p = this.wisPending?.get(id);
    if (!p) return;
    this.wisPending.delete(id);
    if (p.field !== this.poolFieldToken) return;
    if (p.hit !== switchSounds.blast)
      this._play(p.hit,{volume:.48,limited:true,unitKey:id+':wisHit',fallback:switchSounds.hit});
    this._play(switchSounds.blast,{volume:.78,limited:true,unitKey:id+':wisBlast'});
  }

  personaSound(id, form) {
    // The sound bank has separate field cues, but only one shared change sound.
    this._play(switchSounds.change,{volume:.82,limited:true,unitKey:id+':persona'});
    const field = form==='doll3p2' ? 'light' : form==='doll2'||form==='doll3p1' ? 'dark' : null;
    if (field) this._play(switchSounds[field],{volume:.66,limited:true,unitKey:id+':personaField'});
  }

  kalClock(t) {
    if (!Number.isFinite(t)) return;
    if(this.pendingMakoto){
      const {id,slot,unit,expires}=this.pendingMakoto, now=performance.now();
      if(now>expires || this.units.get(id)!==unit || this.volumes.muted || this.volumes.voice<=0)
        this.pendingMakoto=null;
      else if(this.voiceGate.request(slot,id,now)!=='drop'){
        this.pendingMakoto=null;
        this.voice(PERSONA,slot,{unitKey:id});
      }
    }
    this.kalTime = t;
    // No projectile callbacks on the 2D board or with visuals off. Use battle time.
    if (this.wisPending?.size) for (const [id,p] of this.wisPending) {
      if (t < p.at || t-p.at > 2) this.wisPending.delete(id);
      else if (t-p.at >= .65) this.wisImpact(id);
    }
    const pending = this.kalPending;
    if (!pending?.length) return;
    let n = 0;
    for (const p of pending) {
      if (p.field !== this.poolFieldToken) continue;
      if (p.at > t + 1e-6) pending[n++] = p;
      else this.kalPlay(p.id, p.sound);
    }
    pending.length = n;
  }

  kalPlay(id, sound) {
    this._play(kalClips[sound], {volume:.55, limited:true, unitKey:id+':kal:'+sound});
  }

  kalAttack(id, src, target) {
    const active = src.skillActive;
    if (active && src.skillIndex === 1) {
      const heal = target?.side === src.side;
      src.kalHeal = heal;
      this.kalPlay(id, heal ? 'healShot' : 'damageShot');
    } else {
      this.kalPlay(id, active && src.skillIndex === 2 ? 'transportShot' : 'normal');
    }
  }

  kalEvent(e) {
    const id = e[4]?.id;
    if (id == null) return;
    const src = this.units.get(id);
    if (src?.def !== KAL) return;
    if (e[1] === 'aoe' && e[4].skill === 'kalts2:s2') {
      // Both aoe and healAoe are emitted for one shell. Only aoe owns its sounds.
      const heal = !!src.kalHeal;
      this.kalPlay(id, heal ? 'healHit' : 'damageHit');
      const sound = heal ? 'damageHit' : 'healHit';
      if (Number.isFinite(this.kalTime)) {
        (this.kalPending ??= []).push({id, sound, at:this.kalTime + .4, field:this.poolFieldToken});
      } else this.kalPlay(id, sound);
    } else if (src.skillIndex === 2 && e[1] === 'disappear') this.kalPlay(id,'depart');
    else if (src.skillIndex === 2 && e[1] === 'teleport') this.kalPlay(id,'land');
  }

  handleBattleEvents(ev) {
    if (!this.ctx || !Array.isArray(ev)) return;
    try {
      const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
      let applying=null;
      for (let i = 0; i < ev.length; i++) {
        const e = ev[i];
        if (!Array.isArray(e)) continue;
        const kind = e[0];
        if(kind==='skill') {
          const caster=e[2] && this.units.get(e[1]);
          applying=caster?.def==='char_4244_tocka' && caster.skillIndex<2 ? {id:e[1],i:caster.skillIndex} : null;
        }
        if(kind==='fx' && e[1]==='buff') {
          const x=e[4];
          if(x?.skill==='tocka:apply' && applying) {
            this._play(extraAt('char_4244_tocka','apply',applying.i),{limited:true,unitKey:applying.id+':apply',volume:.56});
            applying=null;
          }
          if(x?.skill==='tocka:trigger' && this.units.get(x.id)?.def==='char_4244_tocka')
            this._play(extraAt('char_4244_tocka','trigger',2),{limited:true,unitKey:x.id+':trigger',volume:.56});
        }
        if(kind==='fx' && e[1]==='zone'  && e[4]?.skill==='bdhkgt:s2') wheelAudio(this,e);
        if(this.wolfPulse || (kind==='fx' && (e[1]==='drones'||e[1]==='drone'||e[1]==='droneLock')))this.wolfEvent(e,now);
        if (kind === 'fx' && (e[1] === 'aoe' || e[1] === 'disappear' || e[1] === 'teleport')) this.kalEvent(e);
        // Makoto's sound is driven by the visible pose change, including the return to base.
        if (kind==='fx' && e[1]==='packMask' && e[4]?.skill?.startsWith('skchr_makoto_')) continue;
        if (kind === 'fx' || kind === 'skill') packEvent(this, e, ev[i-1]);
        if (kind === 'spawn') { this._track(e[1]); continue; }
        if (kind === 'layer') {
          this.layerGain(e[2], e[3], 'battle');
        } else if (kind === 'atk') {
          // a chain bounce: its first id is the previous target, whose attack sound this is not (see header)
          if (CHAIN_KINDS.has(e[3])) { this.lastAttacker.delete(e[2]); continue; }
          const src = this.units.get(e[1]);
          if (!src) continue;
          // only a hostile attack authors the target's next impact (a heal — an ally aiming at an ally — never does)
          const tgt = this.units.get(e[2]);
          if (src.def===WIS && src.skillIndex===2 && src.skillActive) {
            this.lastAttacker.delete(e[2]);
            this.wisShot(e[1],src);
            continue;
          }
          if (tgt && tgt.side==='ally' && src.side==='ally' && src.def!==KAL) {
            const q=resolveUnitCue(this.getManifest(),src.def,'hit',src.skillIndex,src.skillActive,src.skin,null);
            if(q.url) (this.lastHealer??=new Map()).set(e[2],{...src,at:now});
            else this.lastHealer?.delete(e[2]);
          }
          if (tgt && tgt.side !== src.side) this.lastAttacker.set(e[2], { def: src.def, skin: src.skin, at: now, skillIndex: src.skillIndex ?? null, skillActive: !!src.skillActive });
          if (src.def === KAL) { this.kalAttack(e[1],src,tgt); continue; }
          if (!this.unit(src.def, 'attack', e[1], src.skillIndex ?? undefined, src.skillActive, src.skin) && src.side === 'enemy') this.battle('enemyHit', { unitKey: `${e[1]}:atk`, volume: 0.35 });
        } else if (kind === 'dmg') {
          const by = this.lastAttacker.get(e[1]);
          if (!by || !IMPACT_TYPES.has(e[3])) continue;
          this.lastAttacker.delete(e[1]); // one impact per attack
          if (now - by.at <= IMPACT_WINDOW_MS) this.unit(by.def, 'hit', `h${e[1]}`, by.skillIndex ?? undefined, by.skillActive, by.skin);
        } else if (kind === 'heal') {
          const healer=this.lastHealer?.get(e[1]);
          if(healer) {
            this.lastHealer.delete(e[1]);
            if(now-healer.at<=IMPACT_WINDOW_MS && this.unit(healer.def,'hit','heal:'+e[1],healer.skillIndex,healer.skillActive,healer.skin)) continue;
          }
          this.battle('heal', { unitKey: `heal:${e[1]}`, volume: 0.35 });
        } else if (kind === 'skill' && e[2]) {
          const u = this.units.get(e[1]);
          if (u) {
            // the running skill's own swing / impact (`attacks` / `hits`, header) follow this flag
            u.hasSkillEvent = true;
            u.skillActive = true;
            this.unit(u.def, 'skill', e[1], u.skillIndex ?? undefined,false,u.skin);
            // 作战中N: the equipped skill's own slot (0-based; 作战中4 is the fallback of a 4th slot)
            if (unitSoundClass(u) === 'char') {
              const n = Number.isInteger(u.skillIndex) ? Math.min(4, u.skillIndex + 1) : 1;
              const slot='skill'+n, id=e[1];
              const spoken=this.voice(u.voice,slot,{unitKey:id});
              // His opening skill often fires during the departure line. Keep just one
              // short-lived request, respecting the existing shared channel and cooldown.
              if(u.def===PERSONA){
                const now=performance.now();
                if(spoken)this.pendingMakoto=null;
                else if(this.ctx && !this.volumes.muted && this.volumes.voice>0 &&
                        !(this.voiceGate.unitUntil.get(id+':'+slot)>now) &&
                        this.voiceGate.request(slot,id,now)==='drop' &&
                        this.pendingMakoto?.unit!==u)
                  this.pendingMakoto={id,slot,unit:u,expires:now+3500};
              }
            }
          } else {
            // The unit is not tracked yet. The sim emits the cast of a deployment that fires inside its own first tick
            // (`initSp` already at `spCost`, 宴's deploy-timed skill) BEFORE the unit's `['spawn', unitInfo]` — the same
            // batch or the next one — so the cue waits here and `_track` plays it when the spawn arrives. Only a skill
            // turning ON is a cast; a hold for a unit that never appears goes with the field (`setFieldUnits`).
            if (this.pendingSkill.size >= PENDING_SKILL_MAX) this.pendingSkill.delete(this.pendingSkill.keys().next().value);
            this.pendingSkill.set(e[1], e);
          }
        } else if (kind === 'skill') {
          this._stopSkillLoop(e[1]);
          // ['skill', id, 0] = the skill ENDED (the sim's skills.js: `b._ev(['skill', u.id, 0])`): back to the unit's own
          // attack / impact. The end carries no sound of its own (the activation sound belongs to the start).
          const u = this.units.get(e[1]);
          if (u) { u.skillActive = false; u.hasSkillEvent = true; }
          this.pendingSkill.delete(e[1]);
        } else if (kind === 'engage') {
          // 行动开始: the first attack a unit makes on an enemy (the sim's ENGAGE, official ENCOUNTER_ENEMY, 3 s apart)
          const u = this.units.get(e[1]);
          if (u && unitSoundClass(u) === 'char') this.voice(u.voice, 'faceEnemy', { unitKey: e[1] });
        } else if (kind === 'die') {
          this._stopSkillLoop(e[1]);
          const u = this.units.get(e[1]);
          if (!u) continue;
          const consumed = this.consumed.delete(e[1]);
          const m = this.getManifest();
          const url = deathSfxUrl(m, u, { consumed, reason: typeof e[2] === 'string' ? e[2] : null });
          if (!url) continue;
          const own = url === m?.audio?.sfx?.units?.[u.def]?.die;
          const mix = own ? m.audio.sfx.units[u.def].mix?.die : null;
          if (!unitSoundPlays(mix, this.random())) continue;
          this._playUnitUrl(url, own ? `${e[1]}:die` : `die:${e[1]}`, own ? unitGain(0.8, mix) : 0.7);
        } else if (kind === 'leak') {
          this.leakCue?.leak();
          // 漏怪: an enemy reached its goal (Battle.leak emits the sim's own EV.LEAK — it is NOT a `die`, so until now a
          // leak was completely silent, for the player's own field and for a 联防 the helpers could not hold alike).
          // The cue is the ORIGINAL Arknights stage alarm — the one an enemy entering the exit plays in any normal
          // stage (manifest `sfx.battle.leak`, bank battle.ON_ENEMY_REACHED_EXIT, file b_ui_alarmenter).
          // `LEAK_SFX_GAP_MS` keeps it to one alarm at a time (the official bank's own maxSoundAllowed 1).
          if (now - (this.lastLeakSfxAt ?? -Infinity) < LEAK_SFX_GAP_MS) continue;
          if (typeof this.getManifest()?.audio?.sfx?.battle?.leak !== 'string') continue;
          this.lastLeakSfxAt = now;
          this.battle('leak', { unitKey: 'leak', volume: 0.85 });
        } else if (kind === 'deploy') {
          const u = this.units.get(e[1]);
          if (!u || u.side === 'enemy') continue;
          const m = this.getManifest();
          const url = deploySfxUrl(m, u);
          // 行动出发 / 部署: the first operator of the battle says the battle-start line, the others their deploy line
          // (a knocked-out operator redeploying in the same battle is one of the others; a summon says nothing).
          // Kept ahead of the deploy-SFX guards below: the voice channel is independent of the unit sound's roll.
          if (unitSoundClass(u) === 'char') {
            if (!this.startVoiceDone) {
              this.startVoiceDone = true;
              if (!this.voice(u.voice, 'start')) this.voice(u.voice, 'place', { unitKey: e[1] });
            } else this.voice(u.voice, 'place', { unitKey: e[1] });
          }
          if (!url) continue;
          const own = url === m?.audio?.sfx?.units?.[u.def]?.born;
          const mix = own ? m.audio.sfx.units[u.def].mix?.born : null;
          if (!unitSoundPlays(mix, this.random())) continue;
          this._playUnitUrl(url, own ? `${e[1]}:born` : 'deploy', own ? unitGain(0.8, mix) : 0.5);
        } else if (kind === 'fx') {
          // a summon used up by its own effect (香槟炸弹 exploding: `consumed`): its impact sound now, no death sound
          const ex = e[4];
          if (e[1] === 'aoe' && ex?.skill === 'svash2' && ex.id != null) {
            const slash = silverAshSlash(ev, i, ex.id, this.units);
            const skin = slash.inherited ? null : this.units.get(ex.id)?.skin;
            this.unit('char_1045_svash2', slash.inherited ? 's2AllySwing' : 's2Swing', ex.id, 1, true, skin);
            if (slash.hit) this.unit('char_1045_svash2', 's2Impact', ex.id, 1, true, skin);
            continue;
          }
          if (e[1] === 'beam' && ex?.skill === 'svash2:eye') {
            const owner = this.units.get(ex.id);
            if (owner?.def === 'char_1045_svash2') this.unit(owner.def, 'eyeLaunch', ex.id, owner.skillIndex, true, owner.skin);
            continue;
          }
          if(e[1]==='aoe' && ex?.skill==='cqbw:d12' && this.units.get(ex.id)?.def==='char_113_cqbw')
            this._play(extraAt('char_113_cqbw','d12',2),{volume:.62,limited:true,unitKey:ex.id+':d12'});
          if (!ex || typeof ex !== 'object' || !ex.consumed || ex.id == null) continue;
          const u = this.units.get(ex.id);
          if (!u || u.side === 'enemy') continue;
          this.consumed.add(ex.id);
          if (this.consumed.size > 200) this.consumed.delete(this.consumed.values().next().value);
          const trap = u.def==='token_10025_doroth_recttp' && e[1]==='explode'
            ? extraAt('char_4048_doroth','trap',{'doroth:clear':0,'doroth:quicksand':1,'doroth:resonance':2}[ex.kind])
            : u.def==='token_10008_cqbw_box' && ex.skill==='cqbw:mine' && extraAt('char_113_cqbw','mine',1);
          if(trap) { this._play(trap,{volume:.64,limited:true,unitKey:ex.id+':boom'});continue; }
          this.unit(u.def, 'hit', `${ex.id}:boom`,undefined,false,u.skin);
        } else if (kind === 'bounty') {
          this.battle('killCoin', { unitKey: 'coin' });
        }
      }
    } catch (err) { this._warn('events', err); }
  }
}

let manifestGetter = () => null;
/** App-wide audio manager. */
export const audio = new AudioManager({ getManifest: () => manifestGetter() });

/**
 * Wire the singleton to the app (called once by main.js): manifest source, settings and store-driven BGM.
 * @param {{ getManifest: () => any, subscribe: (fn: (s:any, prev:any) => void) => () => void, getState: () => any,
 *   selectRoute: (s:any) => string, settings?: { bgm:number, sfx:number, voice:number, muted:boolean, voiceLang?:string, voiceOverrides?:Record<string,string>, voiceNative?:boolean },
 *   onFailed?: (url: string) => boolean }} deps  onFailed: a sound did not load (the cosmetic layers: see the header)
 */
export function installAudio(deps) {
  try {
    manifestGetter = typeof deps?.getManifest === 'function' ? deps.getManifest : manifestGetter;
    if (typeof deps?.onFailed === 'function') audio.onFailed = deps.onFailed;
    audio.install();
    if (deps?.settings) { audio.setVolumes(deps.settings); audio.setVoiceLang(deps.settings.voiceLang, deps.settings.voiceOverrides); audio.setVoiceNative(deps.settings.voiceNative); }
    if (typeof deps?.subscribe === 'function' && typeof deps?.getState === 'function') {
      let leakStorage;try{leakStorage=audio.win?.sessionStorage;}catch{}
      audio.leakCue ??= installLeakMusic(audio,{storage:leakStorage,root:"/custom-audio/leak-cue-b6025058edbd",phases:PHASE,getState:deps.getState,selectRoute:deps.selectRoute,trackKey:(route,pub)=>bgmKeyFor(route,pub,combatTrackFor(pub?.round))});
      const sync = (s) => {
        try {
          const pub = s.match?.public ?? null;
          if (deps.selectRoute(s) !== 'game') audio.stopBondCue();
          else if (![PHASE.COMBAT, PHASE.UNITE, PHASE.FINAL_ASSAULT, PHASE.HIDDEN_CORE].includes(pub?.phase)) {
            // A new prep gain can precede its m.public phase update. Cancel only the previous battle's cue.
            audio.stopBondCue('battle');
          }
          // 开战 BGM: the round's own track out of bgm.combatAlts (骑士之日 / 无畏者 are fixed per round, not drawn),
          // so every client of a room hears the same one, a mid-fight re-render (or a teammate view) never switches,
          // and the next round moves on by the table. 联防 shares its round ⇒ same key ⇒ the loop keeps playing.
          audio.playBgm(bgmKeyFor(deps.selectRoute(s), pub, combatTrackFor(pub?.round)));
        } catch { /* ignore */ }
      };
      sync(deps.getState());
      audio.leakCue.sync(deps.getState());
      return deps.subscribe((s, prev) => {
        if(s.match?.public!==prev?.match?.public || s.match?.battle?.battleId!==prev?.match?.battle?.battleId || s.match?.field?.battleId!==prev?.match?.field?.battleId)audio.leakCue.sync(s);
        if (deps.selectRoute(prev) === 'game' && deps.selectRoute(s) !== 'game') audio.trimIdleBuffers();
        if (s.match?.public?.phase !== prev?.match?.public?.phase || s.room !== prev?.room || s.session !== prev?.session
          || s.match?.public?.bossId !== prev?.match?.public?.bossId) sync(s);
      });
    }
  } catch (err) { console.warn('[audio] install failed', err); }
  return () => {};
}
