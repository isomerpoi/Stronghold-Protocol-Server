import {html} from '/js/ui/components.js';
export const isCrisisRoom=r=>!!r?.crisis&&['solo','quad'].includes(r.crisis.mode)&&Number.isSafeInteger(r.crisis.total)&&r.crisis.total>=0&&r.crisis.total<=1000;
export function CrisisRoomBadge({room}){return isCrisisRoom(room)?html`<span class="lobby-crisis-badge">危机合约 <b>${room.crisis.total}</b> 级</span>`:null;}
