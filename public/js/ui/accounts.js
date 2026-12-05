// Local games use the server's guest nicknames. No account service or passwords.
export const timeoutSignal = ms => AbortSignal.timeout(ms);
export const currentAccount = () => null;
export const onAccountChange = () => () => {};
export const refreshAccount = async () => null;
export const ensureAccountBound = async () => false;
export const accountOf = currentAccount, useAccount = currentAccount;
export const AccountTag = currentAccount;
export const AccountNickname = ({name}) => name;
export const AccountName = AccountNickname, PlayerName = AccountNickname;
export const decorateChatName = () => {};
export const mountAuthForm = onAccountChange;
export const useCurrentAccount = () => ({me:null,loaded:true});
export const logoutAccount = async () => {};
export const AccountTitleForm = currentAccount, AccountTitleCard = currentAccount;
export const openAccountPanel = () => {};
export const mountAccountButton = onAccountChange;
export const AccountMeChip = ({player}) => player?.name ?? null;
export const startAccounts = () => {};
