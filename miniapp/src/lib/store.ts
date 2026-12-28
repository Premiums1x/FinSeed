const SESSION = "finseed.replay.session";
const ACCOUNT = "finseed.invest.sample.account";

function read(key: string) {
  try {
    const value = uni.getStorageSync(key);
    return typeof value === "string" && value ? value : null;
  } catch {
    return null;
  }
}

function write(key: string, value: string | null) {
  try {
    if (value) uni.setStorageSync(key, value);
    else uni.removeStorageSync(key);
  } catch {
    /* 存储不可用时，下次需要重新进入 */
  }
}

export const store = {
  sessionId: () => read(SESSION),
  setSessionId: (id: string | null) => write(SESSION, id),
  accountId: () => read(ACCOUNT),
  setAccountId: (id: string | null) => write(ACCOUNT, id),
};
