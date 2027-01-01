let offset = 0;
export const setServerTime = (time: number) => void (offset = time - Date.now());
export const serverNow = () => Date.now() + offset;
