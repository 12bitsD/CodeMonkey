const storageAvailable = () =>
  typeof window !== "undefined" && Boolean(window.localStorage);

export const readLocalCache = (key, fallback) => {
  if (!storageAvailable()) {
    return fallback;
  }
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) {
      return fallback;
    }
    return JSON.parse(raw);
  } catch {
    return fallback;
  }
};

export const writeLocalCache = (key, value) => {
  if (!storageAvailable()) {
    return false;
  }
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
    return true;
  } catch {
    return false;
  }
};
