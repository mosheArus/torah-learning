// The single source of lesson-row capabilities: every place a local lesson
// appears (series list, playlist, search) offers the same actions — mark done,
// dismiss from the continue list, reset, add-to-playlist, rename, re-transcribe,
// delete-transcript, trash. Port of the vanilla videoActions(v, {inPlaylist}).

import { apiJson, postJson, refreshLibrary, getLibrary, type Video } from "./api";
import {
  progress,
  setProgress,
  clearProgress,
  renameKey,
  flushNow,
  isOnline,
  refreshProgress,
} from "./lib/progressStore";
import { confirmModal, promptModal, formModal } from "./ui/dialogs";
import { attempt, notify, notifyError } from "./ui/notify";
import type { RowAction } from "./ui/icons";
import { closePlayerIfCurrent } from "./player/playerStore";
import { startTranscriptionJob, transcribingIds } from "./jobs/jobsStore";
import { go } from "./useRoute";
import { favoriteAction, lessonFavoriteKey } from "./favorites";

// One dialog for both entry points — the bulk selection and the per-row icon.
// Lands inside the playlist afterwards, so the result of the add is visible.
export async function addToPlaylistDialog(uids: string[]) {
  if (!uids.length) return notifyError("לא נבחרו שיעורים");
  const playlists = getLibrary().playlists;

  let playlistId: number | null = null;
  let newTitle: string | null = null;
  if (playlists.length) {
    const values = await formModal({
      title: "הוספה לפלייליסט",
      intro: uids.length === 1 ? "לאן להוסיף את השיעור?" : `לאן להוסיף ${uids.length} שיעורים?`,
      fields: [
        {
          name: "target",
          label: "פלייליסט",
          type: "select",
          options: [
            ...playlists.map((p) => ({ value: p.playlistId, label: `${p.title} (${p.total})` })),
            { value: "new", label: "+ פלייליסט חדש" },
          ],
        },
        { name: "name", label: "שם לפלייליסט חדש", placeholder: "רק אם בחרת ליצור חדש" },
      ],
      confirmLabel: "הוסף",
    });
    if (!values) return;
    if (values.target === "new") newTitle = values.name.trim();
    else playlistId = Number(values.target);
  } else {
    const name = await promptModal({
      title: "פלייליסט חדש",
      body: <p>{uids.length === 1 ? "השיעור ייכנס" : `${uids.length} השיעורים ייכנסו`} לפלייליסט חדש.</p>,
      placeholder: "שם הפלייליסט",
      confirmLabel: "צור והוסף",
    });
    if (name === null) return;
    newTitle = name.trim();
  }
  if (playlistId === null && !newTitle) return notifyError("צריך שם לפלייליסט");

  await attempt(async () => {
    let result: { added: number; skipped: number };
    if (playlistId === null) {
      const created = await postJson<{ playlistId: number; total: number }>("/api/playlists", {
        title: newTitle,
        uids,
      });
      playlistId = created.playlistId;
      result = { added: created.total, skipped: uids.length - created.total };
    } else {
      result = await postJson(`/api/playlists/${playlistId}/items`, { uids });
    }
    await refreshLibrary();
    go({ view: "playlist", playlistId: playlistId! });
    notify(
      result.skipped
        ? `נוספו ${result.added} שיעורים · ${result.skipped} כבר היו בפלייליסט`
        : `נוספו ${result.added} שיעורים לפלייליסט`
    );
  });
}

export function videoActions(
  v: Video,
  { inPlaylist = false }: { inPlaylist?: boolean } = {},
  refresh: () => void = () => {}
): RowAction[] {
  const p = progress[v.id];
  const actions: RowAction[] = [];

  actions.push(favoriteAction("lesson", lessonFavoriteKey(v)));

  if (v.uid) {
    actions.push({
      label: "מה פגש אותי כאן?",
      icon: "voicePerson",
      run: () => go({ view: "voice", sourceUid: v.uid, sourceTitle: v.title }),
    });
  }

  actions.push({
    label: p && p.done ? "בטל סימון ״הושלם״" : "סמן כהושלם",
    icon: p && p.done ? "undo" : "check",
    active: !!(p && p.done),
    run: () => {
      setProgress(
        v.id,
        p && p.done ? { done: false, updatedAt: Date.now() } : { done: true, dismissed: false, updatedAt: Date.now() }
      );
      refresh();
    },
  });

  if (p && !p.done && (p.time ?? 0) > 5 && !p.dismissed) {
    actions.push({
      label: "הסר מרשימת ההמשך",
      icon: "hide",
      run: () => {
        setProgress(v.id, { dismissed: true });
        refresh();
      },
    });
  }

  if (p) {
    actions.push({
      label: "אפס את ההתקדמות בשיעור והתחל מהתחלה",
      icon: "reset",
      alwaysVisible: true,
      run: () => {
        clearProgress(v.id);
        refresh();
        notify("התקדמות השיעור אופסה");
      },
    });
  }

  if (v.uid && !inPlaylist) {
    actions.push({
      label: "הוסף לפלייליסט",
      icon: "playlistAdd",
      run: () => addToPlaylistDialog([v.uid!]),
    });
  }

  actions.push({
    label: "שנה שם",
    icon: "pencil",
    run: async () => {
      // Same rule as the pack merge: the transcriber holds the file by name.
      if (transcribingIds([v.id]).length) {
        return notifyError("יש תמלול פעיל על השיעור — המתן לסיומו או בטל אותו קודם");
      }
      const next = await promptModal({
        title: "שינוי שם לשיעור",
        body: <p>{v.title}</p>,
        value: v.title,
        placeholder: "שם השיעור",
        confirmLabel: "שמור",
      });
      if (next === null) return;
      if (!next.trim()) return notifyError("צריך למלא שם לשיעור");
      if (next.trim() === v.title) return;
      await attempt(async () => {
        // Anything still queued is addressed by the old filename, which stops
        // resolving the moment the rename lands.
        await flushNow();
        const res = await postJson<{ id: string }>(`/api/videos/${encodeURIComponent(v.id)}/rename`, {
          title: next,
        });
        renameKey(v.id, res.id);
        closePlayerIfCurrent(v.id);
        await refreshLibrary();
        refresh();
      }, "השם עודכן");
    },
  });

  if (v.hasSubtitles) {
    actions.push({
      label: "תמלל מחדש",
      icon: "restore",
      run: async () => {
        const ok = await confirmModal({
          title: "תמלול מחדש",
          body: (
            <>
              <p>התמלול הקיים של ״{v.title}״ יוחלף בתמלול חדש.</p>
              <p>התמלול רץ ברקע — אפשר להמשיך ללמוד בינתיים.</p>
            </>
          ),
          confirmLabel: "תמלל מחדש",
        });
        if (!ok) return;
        await attempt(async () => {
          await startTranscriptionJob(v.id);
          notify("השיעור נוסף לתור התמלול");
        });
      },
    });
    actions.push({
      label: "מחק תמלול",
      icon: "caption",
      run: async () => {
        const ok = await confirmModal({
          title: "מחיקת התמלול",
          body: <p>התמלול של ״{v.title}״ יימחק. אפשר ליצור אותו מחדש מתוך הנגן.</p>,
          confirmLabel: "מחק תמלול",
        });
        if (!ok) return;
        await attempt(async () => {
          await apiJson(`/api/transcript/${encodeURIComponent(v.id)}`, { method: "DELETE" });
          await refreshLibrary();
          refresh();
        }, "התמלול נמחק");
      },
    });
  }

  actions.push({
    label: "מחק שיעור",
    icon: "trash",
    danger: true,
    run: async () => {
      const ok = await confirmModal({
        title: "מחיקת שיעור",
        body: (
          <>
            <p>״{v.title}״ יעבור לסל המיחזור.</p>
            <p>אפשר לשחזר אותו מדף ההגדרות; רק ריקון הסל מפנה בפועל את השטח בדיסק.</p>
          </>
        ),
        confirmLabel: "מחק שיעור",
        danger: true,
      });
      if (!ok) return;
      await attempt(async () => {
        closePlayerIfCurrent(v.id);
        await flushNow();
        if (!isOnline()) throw new Error('יש התקדמות שעדיין לא נשמרה. נסה שוב אחרי חידוש החיבור.');
        await apiJson(`/api/videos/${encodeURIComponent(v.id)}`, { method: "DELETE" });
        await refreshProgress();
        await refreshLibrary();
        refresh();
      }, "השיעור הועבר לסל המיחזור");
    },
  });

  return actions;
}
