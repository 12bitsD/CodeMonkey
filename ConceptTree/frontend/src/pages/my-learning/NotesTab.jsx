import { useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { BookOpen, Search, X } from "lucide-react";
import MarkdownContent from "../../components/common/MarkdownContent";
import { useLanguage } from "../../contexts/LanguageContext";
import { useNoteContext } from "../../contexts/NoteContext";
import { usePlanContext } from "../../contexts/PlanContext";
import { compactPlanTitle } from "../../utils/planTitle";
import { groupNotesByPlan, matchesNoteSearch } from "./learningUtils";

function NotesToolbar({ plans, planFilter, onPlanChange, query, onQuery }) {
  const { t } = useLanguage();
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 border-b border-zinc-50 pb-6">
      <div className="flex items-center gap-3">
        <h2
          className={
            "text-sm font-bold uppercase tracking-widest text-zinc-400"
          }
        >
          {t("learning.tab.notes")}
        </h2>
        <select
          value={planFilter}
          onChange={(event) => onPlanChange(event.target.value)}
          className="rounded-lg border border-zinc-100 bg-zinc-50 px-3 py-1.5 text-xs text-zinc-500 outline-none focus:ring-1 focus:ring-zinc-200"
        >
          <option value="all">{t("learning.notes.allPlans")}</option>
          {plans.map((plan) => (
            <option key={plan.id} value={plan.id}>
              {compactPlanTitle(plan.title)}
            </option>
          ))}
        </select>
      </div>
      <div className="relative">
        <Search
          size={16}
          className="absolute left-3 top-1/2 -translate-y-1/2 text-zinc-400"
        />
        <input
          type="text"
          placeholder={t("learning.notes.search")}
          value={query}
          onChange={(event) => onQuery(event.target.value)}
          className="w-56 rounded-full bg-zinc-50 py-2 pl-10 pr-4 text-sm transition-all focus:ring-1 focus:ring-zinc-200"
        />
      </div>
    </div>
  );
}

function NoteCard({ note, onDelete }) {
  const navigate = useNavigate();
  const { t } = useLanguage();
  const deepLearnTarget = note.content.match(
    /\]\((\/deep-learn\/[^)\s]+)\)/,
  )?.[1];
  const graphTarget = `/graph/${note.planId}${
    note.nodeId ? `?node=${note.nodeId}` : ""
  }`;
  const target = deepLearnTarget || graphTarget;

  return (
    <div
      className={
        "group relative rounded-2xl border border-zinc-100/50 bg-zinc-50 " +
        "p-6 transition-all hover:bg-white hover:shadow-md"
      }
    >
      <button
        type="button"
        onClick={() => onDelete(note.id).catch(() => {})}
        className={
          "absolute right-3 top-3 rounded-full p-1 text-zinc-300 opacity-0 " +
          "transition-all hover:bg-red-50 hover:text-red-400 " +
          "group-hover:opacity-100"
        }
        title={t("learning.notes.delete")}
      >
        <X size={13} />
      </button>
      <div className="cursor-pointer" onClick={() => navigate(target)}>
        <div className="mb-3 flex justify-between pr-4">
          <div className="flex flex-col gap-0.5">
            {note.nodeName ? (
              <span className="text-[10px] font-medium text-teal-500">
                {note.nodeName}
              </span>
            ) : null}
            <span className="text-[10px] text-zinc-400">{note.date}</span>
          </div>
        </div>
        <div className="max-h-28 overflow-hidden">
          <MarkdownContent
            content={note.content}
            className="space-y-2 text-sm leading-6 text-zinc-600"
          />
        </div>
      </div>
    </div>
  );
}

export default function NotesTab() {
  const { t } = useLanguage();
  const { plans } = usePlanContext();
  const { allNotes, actions: noteActions } = useNoteContext();
  const [selectedPlanFilter, setSelectedPlanFilter] = useState("all");
  const [searchQuery, setSearchQuery] = useState("");

  const filteredNotes = useMemo(
    () =>
      allNotes.filter((note) =>
        matchesNoteSearch(note, selectedPlanFilter, searchQuery),
      ),
    [allNotes, searchQuery, selectedPlanFilter],
  );
  const notesByPlan = useMemo(
    () => groupNotesByPlan(filteredNotes),
    [filteredNotes],
  );
  const hasFilter = Boolean(
    searchQuery || selectedPlanFilter !== "all",
  );

  return (
    <div className="space-y-6 animate-in fade-in slide-in-from-bottom-4 duration-500">
      <NotesToolbar
        plans={plans}
        planFilter={selectedPlanFilter}
        onPlanChange={setSelectedPlanFilter}
        query={searchQuery}
        onQuery={setSearchQuery}
      />
      {filteredNotes.length > 0 ? (
        <div className="space-y-8">
          {Object.entries(notesByPlan).map(([planId, group]) => (
            <div key={planId}>
              <h3 className="mb-4 text-xs font-semibold uppercase tracking-widest text-zinc-400">
                {group.title}
              </h3>
              <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                {group.notes.map((note) => (
                  <NoteCard
                    key={note.id}
                    note={note}
                    onDelete={noteActions.deleteNote}
                  />
                ))}
              </div>
            </div>
          ))}
        </div>
      ) : (
        <div className="py-20 text-center text-zinc-400">
          <BookOpen
            size={48}
            className="mx-auto mb-4 opacity-20"
            strokeWidth={1}
          />
          {t(hasFilter ? "learning.notes.noMatch" : "learning.notes.empty")}
        </div>
      )}
    </div>
  );
}
