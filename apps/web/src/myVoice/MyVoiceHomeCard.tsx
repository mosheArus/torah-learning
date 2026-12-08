import { ArrowLeft, Footprints, Lightbulb, MessageCircleQuestion, PenLine, UserRound } from "lucide-react";
import type { ReactNode } from "react";
import { go } from "../useRoute";
import { useVoiceData } from "./voiceData";

function Snapshot({ icon, label, text }: { icon: ReactNode; label: string; text?: string | null }) {
  return (
    <div className="voice-snapshot">
      <span className="voice-snapshot__icon" aria-hidden="true">{icon}</span>
      <span className="min-w-0">
        <span className="block text-[11.5px] font-medium text-(--muted)">{label}</span>
        <span className="mt-1 block line-clamp-2 text-[13.5px] leading-relaxed">{text || "עדיין פתוח — אפשר להתחיל ממשפט אחד"}</span>
      </span>
    </div>
  );
}

export function MyVoiceHomeCard() {
  const { data, loading } = useVoiceData({ quiet: true });
  if (loading) return null;
  const empty = !data || (!data.entries.length && !data.questions.length && !data.practices.length && !data.creations.length);
  return (
    <section className="voice-home-card mb-6 rounded-2xl border border-(--border) bg-(--surface) p-5" aria-labelledby="voice-home-title">
      <div className="mb-4 flex items-start justify-between gap-4">
        <div>
          <p className="mb-1 flex items-center gap-2 text-[12px] font-medium text-(--progress-fill)"><UserRound size={18} /> תמונת הדרך שלי</p>
          <h2 id="voice-home-title" className="font-display text-[24px] font-semibold">הקול שלי</h2>
          <p className="mt-1 text-[13px] text-(--muted)">{empty ? "לא צריך למלא הכול. אפשר להתחיל משאלה אחת או ממשפט שפגש אותך." : "מה אני מברר, מנסה לחיות ויוצר לצד הלימוד."}</p>
        </div>
        <button type="button" onClick={() => go({ view: "voice", compose: empty })} className="voice-link-button">
          {empty ? "להתחיל" : "למרחב המלא"}<ArrowLeft size={16} aria-hidden="true" />
        </button>
      </div>
      {!empty && data && (
        <div className="grid gap-2 md:grid-cols-2 xl:grid-cols-4">
          <Snapshot icon={<MessageCircleQuestion size={17} />} label="שאלה שמעסיקה אותי" text={data.featured.question?.wording} />
          <Snapshot icon={<Lightbulb size={17} />} label="מה אני רוצה לזכור" text={data.featured.entry?.content} />
          <Snapshot icon={<Footprints size={17} />} label="צעד שבחרתי לנסות" text={data.featured.practice?.title} />
          <Snapshot icon={<PenLine size={17} />} label="יצירה בתהליך" text={data.featured.creation?.title} />
        </div>
      )}
    </section>
  );
}
