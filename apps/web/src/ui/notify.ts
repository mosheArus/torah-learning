// Toast wrappers: same vocabulary the vanilla client used (toast/actionToast),
// backed by HeroUI's global toast queue. <Toast.Provider/> is mounted in App.

import { toast } from "@heroui/react";

export function notify(message: string) {
  toast.success(message);
}

export function notifyError(message: string) {
  toast.danger(message);
}

// A toast carrying one action — the undo after a pack merge.
export function actionToast(message: string, action: { label: string; run: () => void }) {
  let key = "";
  key = toast.success(message, {
    timeout: 10000,
    actionProps: {
      children: action.label,
      onPress: () => {
        toast.close(key);
        action.run();
      },
    },
  });
}

// The vanilla attempt() helper: run, toast on success, surface the error.
export async function attempt(run: () => Promise<void>, successMessage?: string) {
  try {
    await run();
    if (successMessage) notify(successMessage);
  } catch (err) {
    notifyError(err instanceof Error ? err.message : "שגיאה לא צפויה");
  }
}
