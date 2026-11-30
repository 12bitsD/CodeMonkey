export const ZH_CN_LOCALE = "zh-CN";
export const EN_US_LOCALE = "en-US";

export const isChineseLocale = (language) => language === ZH_CN_LOCALE;

export const resolveLocale = (language) =>
  isChineseLocale(language) ? ZH_CN_LOCALE : EN_US_LOCALE;
