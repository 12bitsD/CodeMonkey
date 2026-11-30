import { useEffect, useState } from "react";
import { Plus } from "lucide-react";
import { Badge } from "../../components/ui";
import { useLanguage } from "../../contexts/LanguageContext";
import { usePlanContext } from "../../contexts/PlanContext";

const PROFILE_INPUT_CLASS =
  "w-full rounded-lg border border-zinc-100 bg-zinc-50 p-3 text-sm " +
  "outline-none transition-colors focus:border-zinc-300 focus:bg-white";
const SECTION_HEADING_CLASS =
  "mb-6 text-sm font-bold uppercase tracking-widest text-zinc-400";

const LEVEL_OPTIONS = [
  ["无基础", "none"],
  ["入门", "beginner"],
  ["熟练", "proficient"],
];

function ProfileTextField({ labelKey, placeholderKey, field }) {
  const { t } = useLanguage();
  const { userProfile, actions } = usePlanContext();
  const initialValue = userProfile?.[field] || "";
  const [value, setValue] = useState(initialValue);
  const [isComposing, setIsComposing] = useState(false);

  useEffect(() => {
    setValue(initialValue);
  }, [initialValue]);

  const commit = (nextValue) =>
    actions.setUserProfile({ ...userProfile, [field]: nextValue });

  return (
    <div className="space-y-2">
      <label className="text-xs font-semibold text-zinc-500">
        {t(labelKey)}
      </label>
      <input
        type="text"
        value={value}
        onChange={(event) => {
          setValue(event.target.value);
          if (!isComposing) {
            commit(event.target.value);
          }
        }}
        onBlur={() => commit(value)}
        onCompositionStart={() => setIsComposing(true)}
        onCompositionEnd={() => setIsComposing(false)}
        placeholder={t(placeholderKey)}
        className={PROFILE_INPUT_CLASS}
      />
    </div>
  );
}

function ProfileLevelSelect({ labelKey, field }) {
  const { t } = useLanguage();
  const { userProfile, actions } = usePlanContext();
  return (
    <div className="space-y-2">
      <label className="text-xs font-semibold text-zinc-500">
        {t(labelKey)}
      </label>
      <select
        value={userProfile?.[field] || "入门"}
        onChange={(event) =>
          actions.setUserProfile({
            ...userProfile,
            [field]: event.target.value,
          })
        }
        className={PROFILE_INPUT_CLASS}
      >
        {LEVEL_OPTIONS.map(([level, key]) => (
          <option key={level} value={level}>
            {t(`learning.level.${key}`)}
          </option>
        ))}
      </select>
    </div>
  );
}

function AbilitiesSection() {
  const { t } = useLanguage();
  const { userProfile, actions } = usePlanContext();
  const abilities = userProfile?.abilities || [];

  const handleAdd = () => {
    const newAbility = prompt(t("learning.profile.addPrompt"));
    if (!newAbility?.trim()) {
      return;
    }
    actions.setUserProfile({
      ...userProfile,
      abilities: [...abilities, newAbility.trim()],
    });
  };

  const handleRemove = (index) => {
    const nextAbilities = [...abilities];
    nextAbilities.splice(index, 1);
    actions.setUserProfile({ ...userProfile, abilities: nextAbilities });
  };

  return (
    <section>
      <h2 className={SECTION_HEADING_CLASS}>
        {t("learning.profile.abilities")}
      </h2>
      <div className="flex flex-wrap gap-2">
        {abilities.map((tag, index) => (
          <Badge
            key={`${tag}-${index}`}
            onDelete={() => handleRemove(index)}
          >
            {tag}
          </Badge>
        ))}
        <button
          type="button"
          onClick={handleAdd}
          className={
            "flex items-center gap-1 rounded-full border border-dashed " +
            "border-zinc-300 bg-white px-3 py-1 text-xs font-medium " +
            "text-zinc-400 transition-colors hover:border-zinc-400 " +
            "hover:text-zinc-900"
          }
        >
          <Plus size={12} /> {t("learning.profile.add")}
        </button>
      </div>
    </section>
  );
}

function MasteredKnowledgeSection() {
  const { t } = useLanguage();
  const { userProfile } = usePlanContext();
  const mastered = userProfile?.masteredKnowledge || [];
  if (!mastered.length) {
    return null;
  }
  return (
    <section>
      <h2 className={SECTION_HEADING_CLASS}>
        {t("learning.profile.mastered")}
      </h2>
      <div className="flex flex-wrap gap-2">
        {mastered.map((knowledge) => (
          <span
            key={knowledge}
            className="rounded-full border border-teal-100 bg-teal-50 px-3 py-1 text-xs font-medium text-teal-700"
          >
            {knowledge}
          </span>
        ))}
      </div>
    </section>
  );
}

export default function ProfileTab() {
  const { t } = useLanguage();
  return (
    <div className="max-w-2xl space-y-12 animate-in fade-in slide-in-from-bottom-4 duration-500">
      <section>
        <h2 className={SECTION_HEADING_CLASS}>
          {t("learning.profile.info")}
        </h2>
        <div className="grid grid-cols-1 gap-8 md:grid-cols-2">
          <ProfileTextField
            labelKey="learning.profile.occupation"
            placeholderKey="learning.profile.occupationPlaceholder"
            field="occupation"
          />
          <ProfileTextField
            labelKey="learning.profile.education"
            placeholderKey="learning.profile.educationPlaceholder"
            field="education"
          />
          <ProfileLevelSelect
            labelKey="learning.profile.programming"
            field="programmingLevel"
          />
          <ProfileLevelSelect
            labelKey="learning.profile.math"
            field="mathLevel"
          />
        </div>
      </section>
      <AbilitiesSection />
      <MasteredKnowledgeSection />
    </div>
  );
}
