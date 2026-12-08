// The imperative dialog engine, re-created on HeroUI: ported views keep the
// vanilla client's calling convention — `await confirmModal({...})` resolves a
// boolean, `await promptModal({...})` resolves the typed string or null.
// One <DialogHost/> is mounted in App; requests queue through module state.
// Native window.confirm/prompt/alert remain forbidden everywhere.

import { useEffect, useRef, useState, type ReactNode } from "react";
import { Button, Modal, TextField, Input } from "@heroui/react";

interface ConfirmRequest {
  kind: "confirm";
  title: string;
  body?: ReactNode;
  confirmLabel?: string;
  cancelLabel?: string;
  danger?: boolean;
  resolve: (ok: boolean) => void;
}

interface PromptRequest {
  kind: "prompt";
  title: string;
  body?: ReactNode;
  value?: string;
  placeholder?: string;
  confirmLabel?: string;
  cancelLabel?: string;
  danger?: boolean;
  resolve: (value: string | null) => void;
}

export interface FormField {
  name: string;
  label: string;
  type?: "text" | "select" | "number" | "date";
  placeholder?: string;
  value?: string | number;
  options?: { value: string | number; label: string }[];
  hint?: string;
  disabled?: boolean;
  min?: number;
  max?: number;
}

interface FormRequest {
  kind: "form";
  title: string;
  intro?: string;
  fields: FormField[];
  confirmLabel?: string;
  cancelLabel?: string;
  resolve: (values: Record<string, string> | null) => void;
}

type DialogRequest = ConfirmRequest | PromptRequest | FormRequest;

let queue: DialogRequest[] = [];
let notifyHost: (() => void) | null = null;

function push(req: DialogRequest) {
  queue = [...queue, req];
  notifyHost?.();
}

export function confirmModal(opts: Omit<ConfirmRequest, "kind" | "resolve">): Promise<boolean> {
  return new Promise((resolve) => push({ kind: "confirm", ...opts, resolve }));
}

export function promptModal(opts: Omit<PromptRequest, "kind" | "resolve">): Promise<string | null> {
  return new Promise((resolve) => push({ kind: "prompt", ...opts, resolve }));
}

export function formModal(opts: Omit<FormRequest, "kind" | "resolve">): Promise<Record<string, string> | null> {
  return new Promise((resolve) => push({ kind: "form", ...opts, resolve }));
}

export function DialogHost() {
  const [, bump] = useState(0);
  const [open, setOpen] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const current = queue[0] ?? null;

  useEffect(() => {
    notifyHost = () => {
      bump((n) => n + 1);
      setOpen(true);
    };
    return () => {
      notifyHost = null;
    };
  }, []);

  useEffect(() => {
    if (open && current?.kind === "prompt") {
      // Focus + select after the dialog animates in.
      const t = setTimeout(() => {
        inputRef.current?.focus();
        inputRef.current?.select();
      }, 50);
      return () => clearTimeout(t);
    }
  }, [open, current]);

  if (!current) return null;

  const finish = (settle: () => void) => {
    settle();
    queue = queue.slice(1);
    setOpen(false);
    bump((n) => n + 1);
    if (queue.length) setTimeout(() => setOpen(true), 80);
  };

  const cancel = () =>
    finish(() => {
      if (current.kind === "confirm") current.resolve(false);
      else current.resolve(null);
    });

  const submit = () => {
    if (current.kind === "confirm") return finish(() => current.resolve(true));
    if (current.kind === "form") {
      const values: Record<string, string> = {};
      for (const field of current.fields) {
        const el = document.querySelector<HTMLInputElement | HTMLSelectElement>(
          `[data-dialog-field="${field.name}"]`
        );
        values[field.name] = el?.value ?? "";
      }
      return finish(() => current.resolve(values));
    }
    const value = inputRef.current?.value ?? "";
    finish(() => current.resolve(value));
  };

  return (
    <Modal>
      <Modal.Backdrop isOpen={open} onOpenChange={(next: boolean) => (next ? setOpen(true) : cancel())}>
        <Modal.Container>
          <Modal.Dialog>
            <Modal.Header>
              <Modal.Heading>{current.title}</Modal.Heading>
            </Modal.Header>
            <Modal.Body>
              {current.kind !== "form" && current.body}
              {current.kind === "form" && (
                <div className="flex flex-col gap-3">
                  {current.intro && <p>{current.intro}</p>}
                  {current.fields.map((field) => (
                    <label key={field.name} className="flex flex-col gap-1 text-[13px]">
                      <span className="text-(--muted)">{field.label}</span>
                      {field.type === "select" ? (
                        <select
                          aria-label={field.label}
                          data-dialog-field={field.name}
                          defaultValue={field.value !== undefined ? String(field.value) : undefined}
                          disabled={field.disabled}
                          className="rounded-lg border border-(--border) bg-(--field-background) px-3 py-2 text-[14px] text-(--field-foreground) disabled:opacity-60"
                        >
                          {(field.options ?? []).map((o) => (
                            <option key={String(o.value)} value={String(o.value)}>
                              {o.label}
                            </option>
                          ))}
                        </select>
                      ) : (
                        <input
                          aria-label={field.label}
                          type={field.type === "number" ? "number" : field.type === "date" ? "date" : "text"}
                          data-dialog-field={field.name}
                          defaultValue={field.value !== undefined ? String(field.value) : ""}
                          placeholder={field.placeholder ?? ""}
                          disabled={field.disabled}
                          min={field.min}
                          max={field.max}
                          className="rounded-lg border border-(--border) bg-(--field-background) px-3 py-2 text-[14px] text-(--field-foreground) outline-none placeholder:text-(--field-placeholder) focus:border-(--progress-fill) disabled:opacity-60"
                        />
                      )}
                      {field.hint && <span className="text-[12px] text-(--field-placeholder)">{field.hint}</span>}
                    </label>
                  ))}
                </div>
              )}
              {current.kind === "prompt" && (
                <TextField aria-label={current.title} defaultValue={current.value ?? ""}>
                  <Input
                    ref={inputRef}
                    placeholder={current.placeholder ?? ""}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") {
                        e.preventDefault();
                        submit();
                      }
                    }}
                  />
                </TextField>
              )}
            </Modal.Body>
            <Modal.Footer>
              <Button variant="ghost" onPress={cancel}>
                {current.cancelLabel ?? "ביטול"}
              </Button>
              <Button variant={"danger" in current && current.danger ? "danger" : "primary"} onPress={submit}>
                {current.confirmLabel ?? "אישור"}
              </Button>
            </Modal.Footer>
          </Modal.Dialog>
        </Modal.Container>
      </Modal.Backdrop>
    </Modal>
  );
}
