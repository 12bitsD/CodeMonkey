import { Check, Loader2 } from "lucide-react";

function StageIcon({ done, active }) {
  if (done) {
    return <Check size={15} strokeWidth={2} className="text-[#448361]" />;
  }
  if (active) {
    return (
      <Loader2
        size={15}
        strokeWidth={1.8}
        className="animate-spin text-[#2383e2]"
      />
    );
  }
  return <span className="h-1.5 w-1.5 rounded-full bg-black/[0.14]" />;
}

export default function StageList({ stages, activeIndex, getKey, getLabel }) {
  return (
    <ol className="space-y-0.5">
      {stages.map((stage, index) => {
        const done = index < activeIndex;
        const active = index === activeIndex;
        const rowClass = active
          ? "bg-white text-[#202020] shadow-[0_1px_2px_rgba(15,15,15,0.05)]"
          : "text-[#8f8e8b]";
        return (
          <li
            key={getKey(stage)}
            className={
              "flex min-h-10 items-center gap-3 rounded-md " +
              `px-2.5 py-2 text-[0.8125rem] ${rowClass}`
            }
          >
            <span className="flex h-5 w-5 shrink-0 items-center justify-center">
              <StageIcon done={done} active={active} />
            </span>
            <span className={active ? "font-medium" : "font-normal"}>
              {getLabel(stage)}
            </span>
          </li>
        );
      })}
    </ol>
  );
}
