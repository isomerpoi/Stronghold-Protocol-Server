import {html} from '/js/ui/components.js';
import {useEffect,useState} from '/vendor/hooks.module.js';
// Planned dates only. This display never disables the event or invalidates an ongoing match.
// The ranking cutoff is enforced by the leaderboard service; the entry stays open.
export const CRISIS_RANK_CUTOFF_AT = Date.parse('2026-11-01T10:00:00+08:00');
export function crisisRankClosed(now=Date.now()){ return now>=CRISIS_RANK_CUTOFF_AT; }
export function eventSchedule(now=Date.now()){
 const closed=crisisRankClosed(now);
 const text=closed
  ? '10月21日上线 · 排行榜已封榜 · 活动入口继续开放'
  : '10月21日上线 · 排行榜 11月1日10:00 封榜 · 活动入口继续开放';
 return {closed,text};
}
export function CrisisActivityTime({compact=false}){const [at,setAt]=useState(Date.now());useEffect(()=>{const id=setInterval(()=>setAt(Date.now()),60000);return()=>clearInterval(id);},[]);const plan=eventSchedule(at);const short=plan.closed?'已封榜 · 入口开放':'11月1日10:00封榜 · 入口开放';return html`<span class="cc-planned-time" title=${plan.text}>${compact?short:plan.text}</span>`;}
