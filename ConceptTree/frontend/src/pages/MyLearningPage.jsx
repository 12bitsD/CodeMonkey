import { createElement, useMemo, useState } from "react";
import { Archive, BarChart3, BookOpen, User } from "lucide-react";
import WorkspaceShell from "../components/common/WorkspaceShell";
import { useLanguage } from "../contexts/LanguageContext";
import { useNoteContext } from "../contexts/NoteContext";
import NotesTab from "./my-learning/NotesTab";
import PlansTab from "./my-learning/PlansTab";
import ProfileTab from "./my-learning/ProfileTab";
import StatsTab from "./my-learning/StatsTab";

const TAB_COMPONENTS = {
  profile: ProfileTab,
  plans: PlansTab,
  notes: NotesTab,
  stats: StatsTab,
};

const getTabs = (t) => [
  { id: "profile", label: t("learning.tab.profile"), icon: User },
  { id: "plans", label: t("learning.tab.plans"), icon: Archive },
  { id: "notes", label: t("learning.tab.notes"), icon: BookOpen },
  { id: "stats", label: t("learning.tab.stats"), icon: BarChart3 },
];

function LearningTabs({ tabs, activeTab, onSelect }) {
  return (
    <div
      className={
        "flex w-full flex-wrap gap-1 border-b border-black/[0.1] pb-2"
      }
    >
      {tabs.map((tab) => (
        <button
          key={tab.id}
          type="button"
          onClick={() => onSelect(tab.id)}
          className={
            "flex items-center gap-2 rounded-md px-3 py-2 text-sm " +
            "font-medium transition-[background-color,color,transform] " +
            "duration-150 active:scale-[0.98] " +
            (activeTab === tab.id
              ? "bg-black/[0.055] text-zinc-900"
              : "text-zinc-500 hover:bg-black/[0.035] hover:text-zinc-900")
          }
        >
          <tab.icon size={18} strokeWidth={1.5} />
          {tab.label}
        </button>
      ))}
    </div>
  );
}

export default function MyLearningPage() {
  const { t } = useLanguage();
  const { actions: noteActions } = useNoteContext();
  const [activeTab, setActiveTab] = useState("profile");
  const tabs = useMemo(() => getTabs(t), [t]);
  const activePanel = TAB_COMPONENTS[activeTab] || ProfileTab;
  const selectTab = (tab) => {
    setActiveTab(tab);
    if (tab === "notes") {
      noteActions.refreshNotes();
    }
  };

  return (
    <WorkspaceShell active="learning">
      <div className="notion-page">
        <h1 className="mb-10 text-[clamp(2.25rem,5vw,3.75rem)] font-bold leading-none tracking-[-0.04em] text-[#202020]">
          {t("learning.title")}
        </h1>
        <div className="flex flex-col gap-8">
          <LearningTabs
            tabs={tabs}
            activeTab={activeTab}
            onSelect={selectTab}
          />
          <div className="min-h-[600px] flex-1 py-2">
            {createElement(activePanel)}
          </div>
        </div>
      </div>
    </WorkspaceShell>
  );
}
