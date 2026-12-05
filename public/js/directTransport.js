export const DIRECT_ENDPOINTS = Object.freeze({});
export const TEST_NODE_ID = 'local';
export const proxyWsUrl = loc => (loc.protocol === 'https:' ? 'wss://' : 'ws://') + loc.host + '/ws';
export const federatedWsUrl = proxyWsUrl;
export const isDirectWsUrl = () => false;
export function rememberDirectFailure(){}
