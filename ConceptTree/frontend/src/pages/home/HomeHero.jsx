import { Sparkles } from "lucide-react";
import { Button } from "../../components/ui";
import GoalAnalysisLoader from "../../components/loaders/GoalAnalysisLoader";
import GraphGenerationLoader
  from "../../components/loaders/GraphGenerationLoader";
import { useLanguage } from "../../contexts/LanguageContext";
import { usePlanContext } from "../../contexts/PlanContext";
import learningMapIllustration
  from "../../assets/illustrations/learning-map.jpg";
import { ZH_CN_LOCALE } from "./homeUtils";

const SUGGESTION_KEYS = [
  "home.suggestion.backprop",
  "home.suggestion.python",
  "home.suggestion.transformer",
];

const COMPOSER_CLASS =
  "group relative overflow-hidden rounded-[22px] border border-black/[0.12] " +
  "bg-white/95 shadow-[0_14px_40px_rgba(15,15,15,0.07),0_2px_8px_rgba(15,15,15,0.04)] " +
  "transition-[border-color,box-shadow,transform] duration-200 " +
  "focus-within:border-black/40 " +
  "focus-within:shadow-[0_0_0_4px_rgba(0,0,0,0.07),0_18px_48px_rgba(15,15,15,0.09)]";

function HeroIntro() {
  const { language, t } = useLanguage();
  const isZh = language === ZH_CN_LOCALE;
  const gridClass = isZh
    ? "lg:grid-cols-[minmax(0,1fr)_280px] lg:gap-10"
    : "lg:grid-cols-[minmax(0,1fr)_340px] lg:gap-16";
  return (
    <section className={`mb-14 grid items-center gap-10 ${gridClass}`}>
      <div>
        <p className="notion-section-label mb-3">{t("home.eyebrow")}</p>
        <h1
          className={
            "max-w-3xl text-[clamp(2.65rem,6vw,4.65rem)] font-bold " +
            "leading-[1.02] tracking-[-0.05em] text-[#1d1d1f] " +
            (isZh ? "lg:whitespace-nowrap" : "")
          }
        >
          {t("home.title.before")}
          <span>{t("home.title.emphasis")}</span>
          {t("home.title.after")}
        </h1>
        <p className="mt-5 max-w-2xl text-base leading-7 text-[var(--color-label-secondary)] sm:text-lg">
          {t("home.subtitle")}
        </p>
      </div>
      <img
        src={learningMapIllustration}
        alt=""
        className={`notion-illustration mx-auto hidden w-full lg:block ${
          isZh ? "max-w-[280px]" : "max-w-[330px]"
        }`}
      />
    </section>
  );
}

function GenerationScene({ generator }) {
  return (
    <div
      className={
        "relative min-h-[500px] overflow-hidden rounded-xl border " +
        "border-black/[0.1] bg-[#fbfbfa] sm:min-h-[460px]"
      }
    >
      {generator.isAnalyzing ? (
        <GoalAnalysisLoader step={generator.analysisStep} />
      ) : null}
      {generator.isGenerating ? (
        <GraphGenerationLoader
          readyCount={generator.streamProgress?.received || 0}
          totalCount={generator.streamProgress?.total || 0}
        />
      ) : null}
    </div>
  );
}

function GoalComposer({ generator, busy, t }) {
  const { userProfile } = usePlanContext();
  return (
    <div className={COMPOSER_CLASS}>
      <textarea
        className={
          "h-40 w-full resize-none bg-transparent px-6 pb-4 pt-6 text-base " +
          "font-normal leading-7 text-[#1d1d1f] outline-none " +
          "placeholder:text-[#9a9aa0] focus-visible:outline-none " +
          "sm:h-44 sm:px-7 sm:pt-7 sm:text-lg"
        }
        placeholder={t("home.goal.placeholder")}
        value={generator.inputText}
        onChange={(event) => generator.setInputText(event.target.value)}
        disabled={busy}
      />
      <div
        className={
          "flex min-h-[68px] items-center justify-between gap-4 border-t " +
          "border-black/[0.06] bg-[#fbfbfd]/80 px-4 py-3 sm:px-5"
        }
      >
        <div className="flex min-w-0 flex-1 items-center gap-2 overflow-hidden">
          {userProfile?.abilities?.slice(0, 2).map((tag) => (
            <span
              key={tag}
              className="truncate rounded-full bg-black/[0.045] px-3 py-1.5 text-xs font-medium text-[#6e6e73]"
            >
              {tag}
            </span>
          ))}
        </div>
        <Button
          onClick={generator.startAnalysis}
          disabled={!generator.inputText.trim() || busy}
          size="lg"
          icon={Sparkles}
          className={
            "shrink-0 rounded-full bg-[#1d1d1f] px-5 shadow-none " +
            "hover:bg-black focus-visible:outline-black"
          }
        >
          {t(
            generator.isAnalyzing
              ? "home.goal.analyzing"
              : "home.goal.generate",
          )}
        </Button>
      </div>
    </div>
  );
}

function SuggestionChips({ onSelect, t }) {
  return (
    <div className="mt-4 flex flex-wrap items-center gap-2">
      {SUGGESTION_KEYS.map((key) => {
        const text = t(key);
        return (
          <button
            key={key}
            type="button"
            onClick={() => onSelect(text)}
            className={
              "min-h-9 rounded-full border border-black/[0.09] bg-white/80 " +
              "px-3.5 py-1.5 text-sm text-[#6e6e73] " +
              "shadow-[0_1px_2px_rgba(15,15,15,0.025)] " +
              "transition-[background-color,border-color,color,transform] " +
              "duration-150 hover:border-black/[0.15] hover:bg-white " +
              "hover:text-[#1d1d1f] active:scale-[0.98]"
            }
          >
            {text}
          </button>
        );
      })}
    </div>
  );
}

export function HomeHero({ generator }) {
  const { t } = useLanguage();
  const busy = generator.isAnalyzing || generator.isGenerating;
  const showSuggestions = !generator.inputText && !busy;
  return (
    <>
      <HeroIntro />
      <section className="mb-20 w-full max-w-4xl">
        {busy ? (
          <GenerationScene generator={generator} />
        ) : (
          <GoalComposer generator={generator} busy={busy} t={t} />
        )}
        {showSuggestions ? (
          <SuggestionChips onSelect={generator.setInputText} t={t} />
        ) : null}
      </section>
    </>
  );
}
