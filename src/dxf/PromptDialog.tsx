// In-app replacement for window.prompt in the CAD reader: styled,
// touch-friendly, trilingual labels supplied by the caller, Enter to
// confirm, Escape / backdrop tap to cancel. Semantics match prompt():
// onSubmit receives the entered string, or null when cancelled.

import { useEffect, useRef, useState } from "react";
import { Check, X } from "lucide-react";

export interface PromptRequest {
  title: string;
  initial: string;
  /** "decimal" shows the numeric keypad on phones. */
  inputMode?: "text" | "decimal" | "numeric";
  onSubmit: (value: string | null) => void;
}

export function PromptDialog({
  request, okLabel, cancelLabel,
}: {
  request: PromptRequest;
  okLabel: string;
  cancelLabel: string;
}) {
  const [value, setValue] = useState(request.initial);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    setValue(request.initial);
    const id = window.setTimeout(() => {
      inputRef.current?.focus();
      inputRef.current?.select();
    }, 30);
    return () => window.clearTimeout(id);
  }, [request]);

  const submit = () => request.onSubmit(value);
  const cancel = () => request.onSubmit(null);

  return (
    <div
      className="fixed inset-0 z-[90] flex items-end justify-center bg-black/55 p-4 pb-[calc(env(safe-area-inset-bottom)+16px)] sm:items-center"
      role="presentation"
      onClick={cancel}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={request.title}
        className="w-full max-w-sm rounded-3xl bg-[var(--surface)] p-5 shadow-2xl ring-1 ring-[var(--border)]"
        onClick={(e) => e.stopPropagation()}
        onKeyDown={(e) => {
          if (e.key === "Escape") cancel();
        }}
      >
        <label
          htmlFor="topox-prompt-input"
          className="mb-3 block whitespace-pre-line text-base font-bold text-[var(--text)]"
        >
          {request.title}
        </label>
        <input
          ref={inputRef}
          id="topox-prompt-input"
          type="text"
          inputMode={request.inputMode ?? "text"}
          value={value}
          onChange={(e) => setValue(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              submit();
            }
          }}
          className="num h-12 w-full rounded-2xl bg-[var(--bg)] px-4 text-base font-semibold text-[var(--text)] ring-1 ring-[var(--border)] outline-none focus:ring-2 focus:ring-[var(--accent)]"
        />
        <div className="mt-4 flex gap-2">
          <button
            type="button"
            onClick={submit}
            className="flex h-12 flex-1 items-center justify-center gap-1.5 rounded-full bg-[#0B5D3B] font-bold text-white active:scale-95"
          >
            <Check size={19} aria-hidden /> {okLabel}
          </button>
          <button
            type="button"
            onClick={cancel}
            className="flex h-12 flex-1 items-center justify-center gap-1.5 rounded-full bg-[var(--bg)] font-bold text-[var(--text)] ring-1 ring-[var(--border)] active:scale-95"
          >
            <X size={19} aria-hidden /> {cancelLabel}
          </button>
        </div>
      </div>
    </div>
  );
}
