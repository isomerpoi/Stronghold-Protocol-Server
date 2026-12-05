import {createStore,loadPref,savePref} from '/js/store.js';
const ids=value=>[...new Set((Array.isArray(value)?value:[]).filter(id=>typeof id==='string'&&/^[A-Za-z][A-Za-z0-9_-]{0,63}$/.test(id)))];
export const bondHighlightStore=createStore({enabled:loadPref('bondShopHighlight',true)!==false,trackedIds:ids(loadPref('bondTrackedIds',[]))});
export function setBondHighlight(enabled){const value=enabled!==false;savePref('bondShopHighlight',value);bondHighlightStore.set({enabled:value});}
export function setTrackedBonds(value){const trackedIds=ids(value);savePref('bondTrackedIds',trackedIds);bondHighlightStore.set({trackedIds});}
export function toggleTrackedBond(id){const current=bondHighlightStore.get().trackedIds;setTrackedBonds(current.includes(id)?current.filter(x=>x!==id):[...current,id]);}
