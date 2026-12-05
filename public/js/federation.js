// Local rooms use the built-in WebSocket lobby and room directory.
export const enabled = false;
export const regionMatching = () => false;
export const currentNode = () => 'local';
export const directoryIsFresh = () => false;
export async function rooms(){ return {rooms:[],nodes:[]}; }
export const roomCounts = rooms;
export function markNode(){}
export function installFederation(){}
export async function prepareEntryConnection(){}
