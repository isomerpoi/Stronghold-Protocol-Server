const KEY=Symbol.for('sp.lobby-activity-20261027');

export function activityCounts(lobby){
 let activeRoomsCount=0,activeMatchesCount=0,retainedMatchesCount=0;
 for(const room of lobby.rooms.values()){
  if(room.disposed)continue;
  const humans=room.activeHumans();
  const online=humans.some(seat=>{
   const session=lobby.registry.byId(seat.playerId);
   return session?.connected===true&&session.ws?.readyState===1&&session.roomCode===room.code;
  });
  const playing=!!room.match&&!room.match.ended&&!room.match.disposed;
  if(online){activeRoomsCount++;if(playing)activeMatchesCount++;}
  else if(playing&&humans.length)retainedMatchesCount++;
 }
 return {activeRoomsCount,activeMatchesCount,retainedMatchesCount};
}

// Add display counters; keep capacity/administration totals and reconnect rules intact.
export function installActivityCounts(lobby){
 if(lobby[KEY])return lobby[KEY];
 for(const name of ['stats','getLobbyStats','listRooms']){
  const old=lobby[name];
  lobby[name]=function(...args){return {...old.apply(this,args),...activityCounts(this)};};
 }
 const state={installed:true};Object.defineProperty(lobby,KEY,{value:state});return state;
}
