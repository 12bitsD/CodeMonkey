import { useMemo } from "react";
import { Button, Modal } from "../../components/ui";
import LocalizedDateInput
  from "../../components/common/LocalizedDateInput";
import { useLanguage } from "../../contexts/LanguageContext";
import { getPurposeOptions } from "./homeUtils";

const MODAL_LABEL_CLASS =
  "text-[0.65625rem] font-semibold uppercase tracking-[0.075em] text-[#8f8e8b]";
const MODAL_INPUT_CLASS =
  "w-full rounded-xl border border-zinc-200 px-4 py-3 text-sm outline-none " +
  "transition-colors focus:border-zinc-400";

function PurposeOption({ option, selected, onSelect }) {
  return (
    <button
      type="button"
      onClick={() => onSelect(option.id)}
      className={
        "rounded-xl border p-3.5 text-left " +
        "transition-[background-color,border-color,color,transform,box-shadow] " +
        "duration-150 active:scale-[0.98] " +
        (selected
          ? "border-[#202020] bg-[#202020] text-white shadow-[0_4px_12px_rgba(15,15,15,0.12)]"
          : "border-black/[0.1] bg-white text-[#5f5e5b] hover:border-black/25")
      }
    >
      <p className="text-[0.8125rem] font-semibold leading-5">
        {option.label}
      </p>
      <p
        className={`mt-2 text-xs leading-5 ${
          selected ? "text-zinc-300" : "text-zinc-500"
        }`}
      >
        {option.description}
      </p>
    </button>
  );
}

function ConfirmGoalModal({ generator }) {
  const { t } = useLanguage();
  const purposeOptions = useMemo(() => getPurposeOptions(t), [t]);
  const close = () => generator.setShowConfirmModal(false);
  return (
    <Modal
      isOpen={generator.showConfirmModal}
      onClose={close}
      title={t("home.goal.confirmTitle")}
      className="max-w-2xl"
      footer={
        <>
          <Button variant="ghost" onClick={close}>
            {t("home.goal.edit")}
          </Button>
          <Button onClick={generator.confirmGeneration}>
            {t("home.goal.confirm")}
          </Button>
        </>
      }
    >
      <div className="space-y-5">
        <div className="rounded-xl border border-black/[0.07] bg-[#fbfbfa] p-5">
          <h4 className={`mb-2 ${MODAL_LABEL_CLASS}`}>
            {t("home.goal.interpreted")}
          </h4>
          <p className="text-[0.9375rem] font-normal leading-6 text-[#202020]">
            {generator.parsedGoal?.interpretation}
          </p>
        </div>
        <div className="space-y-3">
          <h4 className={MODAL_LABEL_CLASS}>{t("home.goal.purpose")}</h4>
          <div className="grid grid-cols-1 gap-2.5 md:grid-cols-3">
            {purposeOptions.map((option) => (
              <PurposeOption
                key={option.id}
                option={option}
                selected={generator.learningPurpose === option.id}
                onSelect={generator.setLearningPurpose}
              />
            ))}
          </div>
        </div>
      </div>
    </Modal>
  );
}

function DeadlineModal({ planActions }) {
  const { t } = useLanguage();
  const { deadlinePlan, deadlineInput, isSavingDeadline } = planActions;
  const discard = () => {
    planActions.setDeadlineInput("");
  };
  return (
    <Modal
      isOpen={Boolean(deadlinePlan)}
      onClose={planActions.closeDeadlineModal}
      title={t("home.deadline.title")}
      footer={
        <>
          <Button
            variant="ghost"
            onClick={planActions.closeDeadlineModal}
            disabled={isSavingDeadline}
          >
            {t("common.cancel")}
          </Button>
          <Button
            onClick={planActions.saveDeadline}
            disabled={isSavingDeadline}
          >
            {t(isSavingDeadline ? "common.saving" : "home.deadline.save")}
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <p className="text-sm leading-6 text-zinc-500">
          {t("home.deadline.help", {
            name: deadlinePlan?.title || t("home.plans"),
          })}
        </p>
        <LocalizedDateInput
          aria-label={t("home.deadline.title")}
          className={MODAL_INPUT_CLASS}
          value={deadlineInput}
          onChange={(event) =>
            planActions.setDeadlineInput(event.target.value)
          }
        />
        {deadlinePlan?.targetEndDate ? (
          <button
            type="button"
            onClick={discard}
            className="text-xs font-medium text-zinc-400 transition-colors hover:text-zinc-700"
          >
            {t("home.deadline.clear")}
          </button>
        ) : null}
      </div>
    </Modal>
  );
}

function RenamePlanModal({ planActions }) {
  const { t } = useLanguage();
  const close = () => planActions.setShowRenameModal(false);
  return (
    <Modal
      isOpen={planActions.showRenameModal}
      onClose={close}
      title={t("home.rename.title")}
      footer={
        <>
          <Button variant="ghost" onClick={close}>
            {t("common.cancel")}
          </Button>
          <Button
            onClick={planActions.saveNewName}
            disabled={!planActions.newName.trim()}
          >
            {t("common.save")}
          </Button>
        </>
      }
    >
      <input
        type="text"
        className={MODAL_INPUT_CLASS}
        value={planActions.newName}
        onChange={(event) => planActions.setNewName(event.target.value)}
        placeholder={t("home.rename.placeholder")}
        autoFocus
      />
    </Modal>
  );
}

export function HomeModals({ generator, planActions }) {
  return (
    <>
      <ConfirmGoalModal generator={generator} />
      <DeadlineModal planActions={planActions} />
      <RenamePlanModal planActions={planActions} />
    </>
  );
}
