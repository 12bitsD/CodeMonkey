import MarkdownContent from "../common/MarkdownContent";

export default function NoteStaticView({ title, markdown = "", content = "" }) {
  const body = markdown || content;
  return (
    <article className="w-[820px] rounded-3xl border border-zinc-200 bg-[#fffefa] p-10 text-zinc-900 shadow-sm">
      <h1 className="mb-6 border-b border-zinc-200 pb-4 text-2xl font-semibold tracking-tight">
        {title}
      </h1>
      <MarkdownContent content={body} className="text-[15px] leading-8" />
    </article>
  );
}
