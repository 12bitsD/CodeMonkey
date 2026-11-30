import { messages } from "./messages";

const DEFAULT_LANGUAGE = "en";

const interpolate = (value, variables = {}) =>
  Object.entries(variables).reduce(
    (result, [key, replacement]) =>
      result.replaceAll(`{${key}}`, String(replacement ?? "")),
    value,
  );

export const translate = (language, key, variables) => {
  const localized = messages[language]?.[key];
  const fallback = messages[DEFAULT_LANGUAGE]?.[key];
  return interpolate(localized ?? fallback ?? key, variables);
};
