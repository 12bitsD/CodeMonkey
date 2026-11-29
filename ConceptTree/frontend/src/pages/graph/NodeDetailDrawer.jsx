import { useNavigate } from "react-router-dom";
import {
  Check,
  ChevronRight,
  Copy,
  FileText,
  Minus,
  RotateCcw,
  Sparkles,
  Target,
  X,
} from "lucide-react";
import { Button } from "../../components/ui";
import { InfoSection } from "../../components/common";
import MarkdownContent from "../../components/common/MarkdownContent";
import { MasteryChecklist } from "../../components/node/MasteryChecklist";
import { ResourceList } from "../../components/node/ResourceList";
import { useLanguage } from "../../contexts/LanguageContext";
import { hasExpandedResources } from "../../utils/resourceSearch";
import { NodeDeadlineEditor } from "./NodeDeadlineEditor";
import { CoreContentSection } from "./TopicExplainSection";

const SMALL_LABEL_CLASS =
  "text-[0.65625rem] font-semibold uppercase leading-4 tracking-[0.075em] " +
  "text-[#8f8e8b]";

function DrawerHeader({ node, onClose }) {
  const { t } = useLanguage();
  return (
    <div className="flex items-start justify-between border-b border-black/[0.07] px-6 py-5">
      <div>
        <span className="mb-1.5 block text-[0.65625rem] font-semibold uppercase tracking-[0.075em] text-[#8f8e8b]">
          {t("graph.node")}
        </span>
        <h2 className="text-xl font-semibold leading-tight tracking-[-0.018em] text-[#202020]">
          {node.name}
        </h2>
      </div>
      <button
        type="button"
        onClick={onClose}
        className={
          "-mr-1 flex h-8 w-8 items-center justify-center rounded-md " +
          "text-zinc-400 transition-[background-color,color,transform] " +
          "duration-150 hover:bg-black/[0.05] hover:text-zinc-700 " +
          "active:scale-[0.96]"
        }
      >
        <X size={17} strokeWidth={1.8} />
      </button>
    </div>
  );
}

function NodeStatusActions({ node, planId, onStatusChange }) {
  const navigate = useNavigate();
  const { t } = useLanguage();
  const isLearned = node.status === "learned";
  const isSkipped = node.status === "skipped";
  return (
    <>
      <div className="flex gap-3">
        {isLearned ? (
          <Button
            variant="secondary"
            className="flex-1 border-teal-200 bg-teal-50 text-teal-700 hover:bg-teal-100"
            onClick={() => onStatusChange(node.id, "unlearned")}
          >
            <Check size={16} className="mr-2" /> {t("graph.learned")}
          </Button>
        ) : (
          <Button
            variant="primary"
            className="flex-1 shadow-none"
            onClick={() => onStatusChange(node.id, "learned")}
          >
            {t("graph.markLearned")}
          </Button>
        )}
        <Button
          variant="secondary"
          className="px-3"
          onClick={() =>
            onStatusChange(node.id, isSkipped ? "unlearned" : "skipped")
          }
        >
          {isSkipped ? <RotateCcw size={16} /> : <Minus size={16} />}
        </Button>
      </div>
      {node.what?.length > 0 && (
        <Button
          variant="secondary"
          className="w-full border-black/[0.12] bg-[#f7f6f3] text-zinc-800 hover:bg-black/[0.06]"
          onClick={() => navigate(`/deep-learn/${planId}/${node.id}`)}
        >
          <Sparkles size={16} className="mr-2" /> {t("graph.deepLearn")}
        </Button>
      )}
    </>
  );
}

function NodeWhySection({ node, edges, nodes, onSelectNode }) {
  const { t } = useLanguage();
  if (!node.why) {
    return null;
  }
  const outgoing = edges
    .filter((edge) => edge.from === node.id)
    .map((edge) => nodes.find((item) => item.id === edge.to))
    .filter(Boolean);
  return (
    <InfoSection icon={Target} title={t("graph.why")}>
      {node.why}
      {outgoing.map((target) => (
        <button
          key={target.id}
          type="button"
          onClick={() => onSelectNode(target.id)}
          className="mt-2 flex items-center gap-1 text-xs text-teal-600 transition-colors hover:text-teal-800"
        >
          <ChevronRight size={12} />
          {t("graph.usedFor", { name: target.name })}
        </button>
      ))}
    </InfoSection>
  );
}

function PromptSection({ prompt }) {
  const { t } = useLanguage();
  if (!prompt) {
    return null;
  }
  return (
    <InfoSection icon={Sparkles} title={t("graph.prompt")}>
      <div className="group relative">
        <p
          className={
            "rounded-lg bg-zinc-100/50 p-3 font-mono text-sm text-zinc-600"
          }
        >
          {prompt}
        </p>
        <button
          type="button"
          onClick={() => navigator.clipboard.writeText(prompt)}
          className="absolute right-2 top-2 rounded border border-zinc-200 bg-white p-1.5 text-zinc-400 opacity-0 shadow-sm transition-opacity hover:text-zinc-900 group-hover:opacity-100"
        >
          <Copy size={12} />
        </button>
      </div>
    </InfoSection>
  );
}

function ResourceSearchSection({ node, resourceState }) {
  const { t } = useLanguage();
  const expanded = resourceState.expandedCount > 0;
  const buttonTone = expanded
    ? "border-teal-200 bg-teal-50/60 text-teal-700 hover:border-teal-300 hover:text-teal-800"
    : "border-dashed border-zinc-200 text-zinc-400 hover:border-zinc-300 hover:text-zinc-600";
  return (
    <>
      {resourceState.resources.length > 0 && (
        <ResourceList resources={resourceState.resources} />
      )}
      <button
        type="button"
        onClick={resourceState.searchMore}
        disabled={resourceState.isLoading}
        className={
          "w-full rounded-xl border px-4 py-3 text-xs transition-colors " +
          `disabled:cursor-not-allowed disabled:opacity-60 ${buttonTone}`
        }
      >
        <span className="block font-medium">{resourceState.label}</span>
        {expanded && !resourceState.isLoading && (
          <span className="mt-1 block text-[11px] text-zinc-400">
            {hasExpandedResources(node.resourceSearchCache)
              ? t("graph.resourcesPersist")
              : ""}
          </span>
        )}
      </button>
    </>
  );
}

function NoteCard({ note, notesState }) {
  const { t } = useLanguage();
  return (
    <div
      onClick={() => notesState.openEdit(note)}
      className="group relative cursor-pointer rounded-xl border border-amber-100/50 bg-amber-50/50 p-4 text-sm text-zinc-700 transition-colors hover:border-amber-200"
    >
      <div className="mb-1 flex items-start justify-between">
        <span className="text-[10px] font-bold text-amber-300">
          {note.date}
        </span>
        <button
          type="button"
          onClick={(event) => {
            event.stopPropagation();
            notesState.noteActions.deleteNote(note.id).catch(() => {});
          }}
          className="p-0.5 text-zinc-300 opacity-0 transition-all hover:text-red-400 group-hover:opacity-100"
          title={t("graph.deleteNote")}
        >
          <X size={12} />
        </button>
      </div>
      <div className="mb-2 text-[10px] font-medium text-zinc-400">
        {t("graph.editNoteHint")}
      </div>
      <MarkdownContent
        content={note.content}
        className="space-y-2 leading-6 text-zinc-700"
      />
    </div>
  );
}

function NodeNotesSection({ notesState }) {
  const { t } = useLanguage();
  return (
    <section>
      <div className="mb-4 flex items-center justify-between">
        <h4 className={`flex items-center gap-2 ${SMALL_LABEL_CLASS}`}>
          <FileText size={13} strokeWidth={1.8} /> {t("graph.notes")}
        </h4>
        <button
          type="button"
          onClick={notesState.openNew}
          className="text-xs font-medium text-teal-600 transition-colors hover:text-teal-800"
        >
          + {t("graph.add")}
        </button>
      </div>
      <div className="space-y-3">
        {notesState.nodeNotes.length > 0 ? (
          notesState.nodeNotes.map((note) => (
            <NoteCard key={note.id} note={note} notesState={notesState} />
          ))
        ) : (
          <div
            onClick={notesState.openNew}
            className="cursor-pointer rounded-xl border border-dashed border-zinc-200 p-6 text-center text-sm text-zinc-400 transition-all hover:border-zinc-300 hover:bg-zinc-50"
          >
            {t("graph.notesEmpty")}
          </div>
        )}
      </div>
    </section>
  );
}

export function NodeDetailDrawer({
  planId,
  graphData,
  deadline,
  explain,
  mastery,
  resourceState,
  notesState,
}) {
  const { interaction, handleNodeStatusChange } = graphData;
  const { selectedNode, selectedNodeId, setSelectedNodeId, nodes, edges } =
    interaction;
  const drawerPosition = selectedNodeId
    ? "translate-x-0"
    : "translate-x-[calc(100%+2rem)]";
  return (
    <div
      className={
        "absolute bottom-3 right-3 top-3 z-30 flex w-[420px] " +
        "max-w-[calc(100%-1.5rem)] transform flex-col rounded-[18px] " +
        "border border-black/[0.1] bg-white/95 backdrop-blur-xl " +
        "shadow-[0_16px_48px_rgba(15,15,15,0.13),0_2px_8px_rgba(15,15,15,0.05)] " +
        `transition-transform duration-200 ease-[var(--ease-out-apple)] ${drawerPosition}`
      }
    >
      {selectedNode && (
        <>
          <DrawerHeader
            node={selectedNode}
            onClose={() => setSelectedNodeId(null)}
          />
          <div
            className={
              "custom-scrollbar flex-1 space-y-7 overflow-y-auto px-6 py-5"
            }
          >
            <NodeStatusActions
              node={selectedNode}
              planId={planId}
              onStatusChange={handleNodeStatusChange}
            />
            <NodeDeadlineEditor node={selectedNode} deadline={deadline} />
            <div className="space-y-6">
              <NodeWhySection
                node={selectedNode}
                edges={edges}
                nodes={nodes}
                onSelectNode={setSelectedNodeId}
              />
              <CoreContentSection node={selectedNode} explain={explain} />
              {selectedNode.mastery?.length > 0 && (
                <MasteryChecklist
                  items={selectedNode.mastery}
                  passedKeys={mastery.passedKeys}
                  getItemKey={(item, index) =>
                    mastery.getItemKey(item, index, selectedNode)
                  }
                  onStartQuiz={mastery.startQuiz}
                />
              )}
              <PromptSection prompt={selectedNode.prompt} />
              <ResourceSearchSection
                node={selectedNode}
                resourceState={resourceState}
              />
              <NodeNotesSection notesState={notesState} />
            </div>
          </div>
        </>
      )}
    </div>
  );
}
