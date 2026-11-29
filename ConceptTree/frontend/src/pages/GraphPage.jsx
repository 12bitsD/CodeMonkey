import { useRef } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { Button } from "../components/ui";
import { useLanguage } from "../contexts/LanguageContext";
import { createAiRequestRegistry } from "../utils/aiRequestRegistry";
import {
  GraphCanvas,
  GraphFloatingHint,
  GraphZoomControls,
} from "./graph/GraphCanvas";
import { GraphModals } from "./graph/GraphModals";
import { GraphToolbar } from "./graph/GraphToolbar";
import { NodeChatPanel } from "./graph/NodeChatPanel";
import { NodeDetailDrawer } from "./graph/NodeDetailDrawer";
import { useGoalClarification } from "./graph/useGoalClarification";
import { useGraphNotes } from "./graph/useGraphNotes";
import { useGraphPlanData } from "./graph/useGraphPlanData";
import { useNodeChat } from "./graph/useNodeChat";
import { useNodeDeadline } from "./graph/useNodeDeadline";
import { useNodeMastery } from "./graph/useNodeMastery";
import { useNodeResources } from "./graph/useNodeResources";
import { usePlanLifecycle } from "./graph/usePlanLifecycle";
import { useTopicExplain } from "./graph/useTopicExplain";

function PlanNotFound() {
  const navigate = useNavigate();
  const { t } = useLanguage();
  return (
    <div className="flex h-screen items-center justify-center bg-[var(--color-canvas)]">
      <div className="text-center">
        <h2 className="mb-2 text-xl font-semibold text-zinc-900">
          {t("graph.notFound")}
        </h2>
        <Button onClick={() => navigate("/")}>{t("graph.home")}</Button>
      </div>
    </div>
  );
}

export default function GraphPage() {
  const { planId } = useParams();
  const registryRef = useRef(createAiRequestRegistry());
  const graphData = useGraphPlanData(planId);
  const { plan, planTitle, loading, interaction } = graphData;
  const { selectedNode, selectedNodeId, setNodes } = interaction;
  const lifecycle = usePlanLifecycle({ planId, plan, planTitle });
  const clarifyState = useGoalClarification({
    planId,
    plan,
    applyGraphSnapshot: graphData.applyGraphSnapshot,
  });
  const notesState = useGraphNotes({ planId, selectedNodeId });
  const mastery = useNodeMastery({ planId, selectedNode });
  const resourceState = useNodeResources({
    planId,
    selectedNode,
    setNodes,
  });
  const deadline = useNodeDeadline({ planId, selectedNode, setNodes });
  const sharedNodeProps = {
    planId,
    planTitle,
    plan,
    selectedNode,
    selectedNodeId,
    nodeNotes: notesState.nodeNotes,
    registryRef,
  };
  const explain = useTopicExplain({
    ...sharedNodeProps,
    nodes: interaction.nodes,
    setNodes,
  });
  const chat = useNodeChat(sharedNodeProps);

  if (!plan && !loading) {
    return <PlanNotFound />;
  }

  return (
    <div className="relative flex h-screen flex-col overflow-hidden bg-[var(--color-canvas)]">
      <GraphToolbar
        graphData={graphData}
        lifecycle={lifecycle}
        onEditGoal={clarifyState.openEditor}
      />
      <GraphCanvas graphData={graphData} />
      <GraphFloatingHint graphData={graphData} />
      <GraphZoomControls graphData={graphData} />
      <NodeDetailDrawer
        planId={planId}
        graphData={graphData}
        deadline={deadline}
        explain={explain}
        mastery={mastery}
        resourceState={resourceState}
        notesState={notesState}
      />
      <NodeChatPanel node={selectedNode} chat={chat} />
      <GraphModals
        plan={plan}
        clarifyState={clarifyState}
        lifecycle={lifecycle}
        notesState={notesState}
        mastery={mastery}
      />
    </div>
  );
}
