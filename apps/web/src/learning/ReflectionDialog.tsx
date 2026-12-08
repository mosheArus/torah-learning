import { useState } from "react";
import { Button, Modal } from "@heroui/react";
import { postJson } from "../api";
import { notify, notifyError } from "../ui/notify";

const QUESTIONS = ["מה הרעיון המרכזי שלמדת?", "איזה מקור או מושג תרצה לזכור?", "מה עדיין לא ברור לך?"];

export function ReflectionDialog({ uid, title, atSec, onClose }: {
  uid: string; title: string; atSec: number | null; onClose: () => void;
}) {
  const [answers, setAnswers] = useState(["", "", ""]);
  const [saving, setSaving] = useState(false);
  const save = async () => {
    if (saving || !answers.some((a) => a.trim())) return;
    setSaving(true);
    try {
      const text = "סיכום הלימוד\n\n" + QUESTIONS.flatMap((q, i) => answers[i].trim() ? [`${q}\n${answers[i].trim()}`] : []).join("\n\n");
      await postJson("/api/notes", { uid, atSec, text });
      window.dispatchEvent(new Event("torah-notes-changed"));
      notify("הסיכום נשמר במחברת. חזרה ראשונה מחר");
      onClose();
    } catch (e) {
      notifyError(e instanceof Error ? e.message : "שמירת הסיכום נכשלה");
    } finally { setSaving(false); }
  };
  return (
    <Modal>
      <Modal.Backdrop isOpen isDismissable={!saving} onOpenChange={(open: boolean) => !open && !saving && onClose()}>
        <Modal.Container>
          <Modal.Dialog className="max-w-xl">
            <Modal.Header><Modal.Heading>רגע של מחשבה</Modal.Heading></Modal.Header>
            <Modal.Body>
              <p className="font-semibold">{title}</p>
              <p className="mb-4 text-[13px] text-(--muted)">נסה להיזכר במילים שלך. אפשר לענות גם על שאלה אחת — הסיכום יישמר במחברת ויחזור אליך לחזרה.</p>
              <div className="flex flex-col gap-4">
                {QUESTIONS.map((q, i) => (
                  <label key={q} className="flex flex-col gap-1.5 text-[14px]">
                    {q}
                    <textarea rows={2} maxLength={3000} disabled={saving} value={answers[i]}
                      onChange={(e) => setAnswers(answers.map((a, j) => i === j ? e.target.value : a))}
                      className="rounded-lg border border-(--border) bg-(--field-background) p-3 outline-none focus:border-(--focus)" />
                  </label>
                ))}
              </div>
            </Modal.Body>
            <Modal.Footer>
              <Button variant="ghost" isDisabled={saving} onPress={onClose}>דלג הפעם</Button>
              <Button variant="primary" isDisabled={saving || !answers.some((a) => a.trim())} onPress={() => void save()}>{saving ? "שומר…" : "שמור במחברת"}</Button>
            </Modal.Footer>
          </Modal.Dialog>
        </Modal.Container>
      </Modal.Backdrop>
    </Modal>
  );
}
