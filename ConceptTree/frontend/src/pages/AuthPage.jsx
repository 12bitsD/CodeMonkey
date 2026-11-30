import { useState } from "react";
import { useNavigate, useSearchParams, Link } from "react-router-dom";
import LanguageToggle from "../components/common/LanguageToggle";
import { useAuth } from "../contexts/AuthContext";
import { useLanguage } from "../contexts/LanguageContext";
import learningMapIllustration from "../assets/illustrations/learning-map.jpg";
import learningMasterMark from "../assets/branding/learningmaster-mark.png";

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const MIN_PASSWORD_LENGTH = 8;
const LETTER_PATTERN = /[A-Za-z]/;
const DIGIT_PATTERN = /\d/;

const isStrongPassword = (password) =>
  password.length >= MIN_PASSWORD_LENGTH &&
  LETTER_PATTERN.test(password) &&
  DIGIT_PATTERN.test(password);

const SUBMIT_LABEL_KEYS = {
  login: { idle: "auth.login", loading: "auth.loggingIn" },
  register: { idle: "auth.register", loading: "auth.registering" },
};

const SEGMENT_BUTTON_CLASS =
  "min-h-10 flex-1 rounded-[5px] py-2.5 text-sm font-medium " +
  "transition-[background-color,color,box-shadow,transform] duration-150 " +
  "active:scale-[0.98]";

function validateCredentials(email, password, mode, t) {
  if (!email || !password) {
    return t("auth.error.required");
  }
  if (!EMAIL_PATTERN.test(email)) {
    return t("auth.error.email");
  }
  if (mode === "register" && !isStrongPassword(password)) {
    return t("auth.error.password");
  }
  return "";
}

function useAuthForm(redirectTo) {
  const navigate = useNavigate();
  const { t } = useLanguage();
  const { login, register } = useAuth();
  const [mode, setMode] = useState("login");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [isLoading, setIsLoading] = useState(false);

  const switchMode = (nextMode) => {
    setMode(nextMode);
    setError("");
  };

  const submit = async (event) => {
    event.preventDefault();
    const validationError = validateCredentials(email, password, mode, t);
    setError(validationError);
    if (validationError) {
      return;
    }
    setIsLoading(true);
    try {
      const authenticate = mode === "login" ? login : register;
      const result = await authenticate(email, password);
      if (result.success) {
        navigate(redirectTo);
      } else {
        setError(result.error || t("auth.error.generic"));
      }
    } catch {
      setError(t("auth.error.network"));
    } finally {
      setIsLoading(false);
    }
  };

  return {
    mode,
    email,
    password,
    error,
    isLoading,
    setEmail,
    setPassword,
    switchMode,
    submit,
  };
}

const AuthHeader = ({ onHome, subtitle }) => (
  <div className="mb-8 flex flex-col items-center text-center">
    <button
      type="button"
      onClick={onHome}
      className={
        "mb-4 flex h-14 w-14 items-center justify-center rounded-2xl " +
        "bg-white p-1.5 shadow-[0_4px_16px_rgba(15,15,15,0.08)] " +
        "ring-1 ring-black/[0.08] transition-transform duration-150 " +
        "active:scale-[0.97]"
      }
      aria-label="LearningMaster home"
    >
      <img
        src={learningMasterMark}
        alt=""
        aria-hidden="true"
        className="h-full w-full object-contain"
      />
    </button>
    <h1 className="mb-2 text-3xl font-semibold tracking-[-0.04em] text-[var(--color-label)]">
      LearningMaster
    </h1>
    <p className="text-[var(--color-label-secondary)]">{subtitle}</p>
    <LanguageToggle className="mt-5" />
  </div>
);

const ModeTabs = ({ mode, onSwitch, t }) => (
  <div className="apple-segmented mb-8 flex p-1">
    {["login", "register"].map((item) => (
      <button
        key={item}
        type="button"
        className={`${SEGMENT_BUTTON_CLASS} ${
          mode === item
            ? "bg-white text-zinc-900 shadow-[0_1px_3px_rgba(0,0,0,0.12)]"
            : "text-zinc-500 hover:text-zinc-900"
        }`}
        onClick={() => onSwitch(item)}
      >
        {t(`auth.${item}`)}
      </button>
    ))}
  </div>
);

const AuthForm = ({ form, t }) => {
  const labelKeys = SUBMIT_LABEL_KEYS[form.mode];
  const submitLabel = t(
    form.isLoading ? labelKeys.loading : labelKeys.idle,
  );
  return (
    <form onSubmit={form.submit} className="space-y-4">
      <div>
        <label className="mb-2 block text-sm font-medium text-zinc-700">
          {t("auth.email")}
        </label>
        <input
          type="email"
          value={form.email}
          onChange={(event) => form.setEmail(event.target.value)}
          className="apple-input w-full rounded-lg px-4 py-3 outline-none"
          placeholder="your@email.com"
          disabled={form.isLoading}
        />
      </div>
      <div>
        <label className="mb-2 block text-sm font-medium text-zinc-700">
          {t("auth.password")}
        </label>
        <input
          type="password"
          value={form.password}
          onChange={(event) => form.setPassword(event.target.value)}
          className="apple-input w-full rounded-lg px-4 py-3 outline-none"
          placeholder={t("auth.passwordHint")}
          disabled={form.isLoading}
        />
      </div>
      {form.error && (
        <div className="rounded-lg bg-red-50 px-4 py-3 text-sm text-red-600">
          {form.error}
        </div>
      )}
      <button
        type="submit"
        disabled={form.isLoading}
        className={
          "mt-2 min-h-11 w-full rounded-lg bg-[#202020] py-3 text-sm " +
          "font-medium text-white shadow-[0_1px_2px_rgba(0,0,0,0.12)] " +
          "transition-[background-color,transform] duration-150 " +
          "hover:bg-black active:scale-[0.98] " +
          "disabled:cursor-not-allowed disabled:opacity-50"
        }
      >
        {submitLabel}
      </button>
      {form.mode === "login" && (
        <div className="text-right text-sm">
          <Link
            to="/forgot-password"
            className="font-medium text-zinc-500 hover:text-zinc-900"
          >
            {t("auth.forgotTitle")}
          </Link>
        </div>
      )}
    </form>
  );
};

const ModeSwitchHint = ({ mode, onSwitch, t }) => {
  const isLogin = mode === "login";
  return (
    <div className="mt-6 text-center text-sm text-zinc-500">
      {t(isLogin ? "auth.noAccount" : "auth.haveAccount")}
      <button
        type="button"
        className="ml-1 font-medium text-zinc-900 hover:underline"
        onClick={() => onSwitch(isLogin ? "register" : "login")}
      >
        {t(isLogin ? "auth.register" : "auth.login")}
      </button>
    </div>
  );
};

export default function AuthPage() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const redirectTo = searchParams.get("redirect") || "/";
  const { t } = useLanguage();
  const form = useAuthForm(redirectTo);

  return (
    <div className="flex min-h-screen items-center justify-center bg-[var(--color-canvas)] p-5 sm:p-8">
      <div className="grid w-full max-w-5xl items-center gap-12 lg:grid-cols-[minmax(0,1fr)_420px] lg:gap-20">
        <div className="hidden lg:block">
          <img
            src={learningMapIllustration}
            alt=""
            className="notion-illustration w-full"
          />
        </div>
        <div className="w-full max-w-md justify-self-center">
          <AuthHeader
            onHome={() => navigate("/")}
            subtitle={t("auth.subtitle")}
          />
          <div
            className={
              "rounded-xl border border-black/[0.12] bg-white p-6 " +
              "shadow-[0_1px_2px_rgba(0,0,0,0.04)] sm:p-8"
            }
          >
            <ModeTabs mode={form.mode} onSwitch={form.switchMode} t={t} />
            <AuthForm form={form} t={t} />
            <ModeSwitchHint
              mode={form.mode}
              onSwitch={form.switchMode}
              t={t}
            />
          </div>
          <p className="mt-6 text-center text-sm text-zinc-500">
            {t("auth.agreement")}
          </p>
        </div>
      </div>
    </div>
  );
}
