import {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useState,
} from "react";
import { ZH_CN_LOCALE as ZH_CN } from "../config/locales";
import { translate } from "../i18n/translate";

const STORAGE_KEY = "concept_tree_language";
const DEFAULT_LANGUAGE = "en";

const fallbackValue = {
  // Isolated renders (unit tests, stories) keep their historical locale.
  // The application always uses LanguageProvider and defaults to English.
  language: ZH_CN,
  setLanguage: () => {},
  toggleLanguage: () => {},
  t: (key, variables) => translate(ZH_CN, key, variables),
};

export const LanguageContext = createContext(fallbackValue);

const getInitialLanguage = () => {
  if (typeof window === "undefined") {
    return DEFAULT_LANGUAGE;
  }
  const savedLanguage = window.localStorage.getItem(STORAGE_KEY);
  return savedLanguage === ZH_CN || savedLanguage === DEFAULT_LANGUAGE
    ? savedLanguage
    : DEFAULT_LANGUAGE;
};

export const LanguageProvider = ({ children }) => {
  const [language, setLanguage] = useState(getInitialLanguage);

  useEffect(() => {
    window.localStorage.setItem(STORAGE_KEY, language);
    document.documentElement.lang = language;
  }, [language]);

  const value = useMemo(
    () => ({
      language,
      setLanguage,
      toggleLanguage: () =>
        setLanguage((current) =>
          current === DEFAULT_LANGUAGE ? ZH_CN : DEFAULT_LANGUAGE,
        ),
      t: (key, variables) => translate(language, key, variables),
    }),
    [language],
  );

  return (
    <LanguageContext.Provider value={value}>
      {children}
    </LanguageContext.Provider>
  );
};

export const useLanguage = () => useContext(LanguageContext);

export { DEFAULT_LANGUAGE, STORAGE_KEY };
