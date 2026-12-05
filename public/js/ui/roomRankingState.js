import {createStore} from '/js/store.js';
const KEY='sp.roomDamageRanking.collapsed';
const read=()=>{try{return localStorage.getItem(KEY)==='1';}catch{return false;}};
export const roomRankingStore=createStore({collapsed:read()});
export function setRoomRankingCollapsed(value){const collapsed=!!value;roomRankingStore.set({collapsed});try{localStorage.setItem(KEY,collapsed?'1':'0');}catch{}}
