import { useEffect, useId, useRef, useState } from "react";
import type { Food } from "../domain/types";

/** A search field with an inline clear button that returns focus to the input. */
export function SearchInput({ value, onChange, placeholder, label = "Search foods", autoFocus, onKeyDown, className = "" }: {
  value: string;
  onChange: (value: string) => void;
  placeholder: string;
  label?: string;
  autoFocus?: boolean;
  onKeyDown?: React.KeyboardEventHandler<HTMLInputElement>;
  className?: string;
}) {
  const input = useRef<HTMLInputElement>(null);
  return (
    <div className={`relative min-w-0 ${className}`}>
      <input
        ref={input}
        autoFocus={autoFocus}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={onKeyDown}
        enterKeyHint="go"
        placeholder={placeholder}
        aria-label={label}
        className="min-h-11 w-full rounded-xl border border-line bg-surface py-2 pr-11 pl-3 outline-none focus:border-accent"
      />
      {value && (
        <button
          type="button"
          aria-label="Clear search"
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => {
            onChange("");
            input.current?.focus();
          }}
          className="absolute inset-y-0 right-0 flex w-11 items-center justify-center rounded-xl text-xl text-muted hover:text-fg focus-visible:ring-2 focus-visible:ring-accent"
        >
          <span aria-hidden="true">×</span>
        </button>
      )}
    </div>
  );
}

/** Enter finishes a field through its normal blur path. */
export function blurOnEnter(e: React.KeyboardEvent<HTMLInputElement>) {
  if (e.key !== "Enter" || e.nativeEvent.isComposing) return;
  e.preventDefault();
  e.currentTarget.blur();
}

/**
 * Edits locally and commits on blur or Enter, so typing doesn't write an event per
 * keystroke. Clearing commits 0, or undefined with `optional`. `format` only
 * changes how the value reads while it isn't being edited.
 */
function useDraft(
  value: number | undefined,
  onCommit: (value: number | undefined) => void,
  optional = false,
  format: (value: number) => string = String,
  parse: (text: string, current?: number) => number | undefined = readNumber,
) {
  const [draft, setDraft] = useState<string>();
  const commit = () => {
    if (draft === undefined) return;
    const text = draft.trim();
    const blank = optional ? undefined : 0;
    const next = text ? parse(text, value) : blank;
    const understood = !text || next !== undefined;
    if (understood && next !== (value ?? blank)) onCommit(next);
    setDraft(undefined);
  };
  return {
    inputMode: "decimal" as const,
    value: draft ?? (value === undefined ? "" : format(value)),
    onChange: (e: React.ChangeEvent<HTMLInputElement>) => setDraft(e.target.value),
    onFocus: (e: React.FocusEvent<HTMLInputElement>) => e.target.select(),
    onBlur: commit,
    onKeyDown: blurOnEnter,
  };
}

function readNumber(text: string) {
  const parsed = Number(text.replace(",", "."));
  return Number.isFinite(parsed) ? parsed : undefined;
}

type Props = {
  value: number | undefined;
  onCommit: (value: number) => void;
  placeholder?: string;
  className?: string;
  "aria-label"?: string;
};

export function NumberInput({ value, onCommit, format, placeholder, className = "", "aria-label": label }: Props & { format?: (value: number) => string }) {
  return (
    <input
      {...useDraft(value, (v) => v !== undefined && onCommit(v), false, format)}
      placeholder={placeholder}
      aria-label={label}
      className={`bg-transparent outline-none ${className}`}
    />
  );
}

type Optional = Omit<Props, "onCommit"> & {
  onCommit: (value?: number) => void;
  format?: (value: number) => string;
  /** Reads what was typed, given the value before; undefined leaves the value as it was. */
  parse?: (text: string, current?: number) => number | undefined;
};

/** A number that may be left blank. */
export function OptionalNumberInput({ value, onCommit, format, parse, placeholder, className = "", "aria-label": label }: Optional) {
  return <input {...useDraft(value, onCommit, true, format, parse)} placeholder={placeholder} aria-label={label} className={`bg-transparent outline-none ${className}`} />;
}

/**
 * A labelled number with its unit right after it. The input is as wide as what it shows,
 * measured by an invisible copy of the text, so the unit follows the number.
 */
export function NumberField({ label, unit, value, onCommit, placeholder, hint }: Omit<Props, "className" | "aria-label"> & { label: string; unit: string; hint?: string }) {
  const draft = useDraft(value, (v) => v !== undefined && onCommit(v));
  const input = useRef<HTMLInputElement>(null);
  const id = useId();
  return (
    <div onClick={() => input.current?.focus()} className="field relative cursor-text rounded-xl border border-line bg-surface px-3 py-2">
      <label htmlFor={`${id}-input`} className="block text-xs text-muted">{label}</label>
      {/* Only the corner icon opens help, so taps meant for the number reach it. */}
      {hint && (
        <span onClick={(e) => e.stopPropagation()} className="absolute top-0 right-0 cursor-auto">
          <Info id={id} label={label} hint={hint} />
        </span>
      )}
      <span className="flex items-baseline text-lg">
        <span className="inline-grid min-w-0">
          <span aria-hidden className="invisible col-start-1 row-start-1 whitespace-pre">
            {/* A zero-width space keeps a line when empty, so the unit stays on the number's baseline. */}
            {draft.value || placeholder || "​"}
          </span>
          <input {...draft} ref={input} id={`${id}-input`} aria-label={label} placeholder={placeholder} aria-describedby={hint ? id : undefined} className="col-start-1 row-start-1 w-0 min-w-full bg-transparent outline-none placeholder:text-muted/50" />
        </span>
        <span className="text-sm text-muted">{unit}</span>
      </span>
    </div>
  );
}

/** Opens help on hover, focus or tap, floating below without moving the layout. */
export function Info({ id, label, hint, className = "relative", wide = false, children }: { id?: string; label: string; hint: string; className?: string; wide?: boolean; children?: React.ReactNode }) {
  const generatedId = useId();
  const helpId = id ?? generatedId;
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLSpanElement>(null);
  const close = () => setOpen(false);

  useEffect(() => {
    if (!open) return;
    const outside = (e: PointerEvent) => { if (!root.current?.contains(e.target as Node)) close(); };
    const escape = (e: KeyboardEvent) => { if (e.key === "Escape") { e.preventDefault(); close(); } };
    document.addEventListener("pointerdown", outside);
    document.addEventListener("keydown", escape);
    return () => {
      document.removeEventListener("pointerdown", outside);
      document.removeEventListener("keydown", escape);
    };
  }, [open]);

  return (
    <span
      ref={root}
      className={`${children ? "flex" : "inline-flex"} shrink-0 font-normal tracking-normal normal-case ${className}`}
      onPointerEnter={(e) => e.pointerType === "mouse" && setOpen(true)}
      onPointerLeave={(e) => {
        if (e.pointerType === "mouse" && !root.current?.querySelector(":focus-visible")) close();
      }}
    >
      <button
        type="button"
        aria-label={`About ${label}`}
        aria-expanded={open}
        aria-controls={helpId}
        aria-describedby={helpId}
        onFocus={(e) => { if (e.currentTarget.matches(":focus-visible")) setOpen(true); }}
        onBlur={close}
        onClick={(e) => setOpen(e.nativeEvent instanceof PointerEvent && e.nativeEvent.pointerType === "mouse" ? true : !open)}
        className={`flex min-h-11 items-center gap-2 rounded-lg text-muted outline-none focus-visible:ring-2 focus-visible:ring-accent ${children ? "w-full justify-between px-3 text-left" : "min-w-11 justify-center"}`}
      >
        {children}
        <svg aria-hidden viewBox="0 0 20 20" className="size-4 shrink-0" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round">
          <circle cx="10" cy="10" r="7.5" />
          <path d="M10 9v5M10 6v.1" />
        </svg>
      </button>
      <span id={helpId} role="tooltip" hidden={!open} className={`absolute top-full right-0 z-[3] max-w-[calc(100vw-2rem)] pt-1 ${wide ? "w-64" : "w-36"}`}>
        <span className="block rounded-xl border border-line bg-surface p-3 text-left text-xs text-muted shadow-lg">{hint}</span>
      </span>
    </span>
  );
}

/** Text that commits on blur or Enter, like NumberInput. Blank leaves it as it was. */
export function TextInput({ value, onCommit, placeholder, className = "", "aria-label": label }: { value: string; onCommit: (value: string) => void; placeholder?: string; className?: string; "aria-label"?: string }) {
  const [draft, setDraft] = useState<string>();
  const commit = () => {
    const text = draft?.trim();
    if (text && text !== value) onCommit(text);
    setDraft(undefined);
  };
  return (
    <input
      value={draft ?? value}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={commit}
      onKeyDown={blurOnEnter}
      placeholder={placeholder}
      aria-label={label}
      className={`bg-transparent outline-none ${className}`}
    />
  );
}

/**
 * A note that saves on blur. Until it's typed in it follows the saved value, and it keeps
 * what was typed if saving fails or typing goes on during the save.
 */
export function useTextDraft(value: string, onSave: (text: string) => Promise<boolean>) {
  const [draft, setDraft] = useState<string>();
  const save = async () => {
    if (draft === undefined) return;
    if (draft === value || (await onSave(draft))) setDraft((current) => (current === draft ? undefined : current));
  };
  return { value: draft ?? value, onChange: (e: React.ChangeEvent<HTMLTextAreaElement>) => setDraft(e.target.value), onBlur: save };
}

/** A circle that fills with the accent and a black tick when done. */
export function Tick({ done, label, onClick, onPointerDown, className = "size-5" }: { done: boolean; label: string; onClick: () => void; onPointerDown?: () => void; className?: string }) {
  return (
    <button onClick={onClick} onPointerDown={onPointerDown} aria-label={label} className={`${className} shrink-0 rounded-full border-2 transition-colors ${done ? "border-accent bg-accent" : "border-line"}`}>
      {done && (
        <svg viewBox="0 0 16 16" aria-hidden className="block size-full" fill="none" stroke="black" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
          <path d="M3.5 8.5l3 3 6-6.5" />
        </svg>
      )}
    </button>
  );
}

/** A favourite toggle at the start of a food's row; className gives it the row's padding. */
export function Star({ fav, name, onToggle, className }: { fav: boolean; name: string; onToggle: () => void; className: string }) {
  return (
    <button onClick={onToggle} aria-label={`Favourite ${name}`} aria-pressed={fav} className={`shrink-0 transition-colors ${className} ${fav ? "text-accent" : "text-line"}`}>
      ★
    </button>
  );
}

/** An on/off switch; a `<label>` around it makes its whole row the target. */
export function Switch({ checked, label, onChange }: { checked: boolean; label: string; onChange: (checked: boolean) => void }) {
  return (
    <button role="switch" aria-checked={checked} aria-label={label} onClick={() => onChange(!checked)}
      className={`relative h-6 w-10 shrink-0 rounded-full transition-colors ${checked ? "bg-accent" : "bg-line"}`}>
      <span aria-hidden className={`absolute top-0.5 left-0.5 size-5 rounded-full bg-white shadow-sm transition-transform ${checked ? "translate-x-4" : ""}`} />
    </button>
  );
}

export function Remove({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <button onClick={onClick} aria-label={`Remove ${label}`} className="-my-2 -mr-2.5 grid size-10 shrink-0 place-items-center text-lg leading-none text-muted">
      ×
    </button>
  );
}

/** A titled card of rows. */
export function Section({ title, aside, children }: { title: string; aside?: React.ReactNode; children: React.ReactNode }) {
  return (
    <section>
      <h2 className="mb-2 flex items-baseline justify-between px-1 text-xs font-medium tracking-wide text-muted uppercase">
        {title}
        {aside}
      </h2>
      <div className="flow divide-y divide-line overflow-hidden rounded-2xl border border-line bg-surface">{children}</div>
    </section>
  );
}

/** A bordered input or text area in a form. */
export const box = "field rounded-xl border bg-surface px-3 py-2 outline-none focus:border-accent";

/** A form section's title, with an optional hint across from it. */
export function Heading({ hint, children }: { hint?: string; children: React.ReactNode }) {
  return (
    <h3 className="mb-2 flex justify-between px-1 text-xs text-muted">
      <span className="font-medium tracking-wide uppercase">{children}</span>
      {hint}
    </h3>
  );
}

type SegmentedProps<T> = { options: readonly T[]; value: T; onChange: (value: T) => void; label: (value: T) => string; className?: string; disabled?: boolean };

/** A row of exclusive choices; the chosen one shows pressed. */
export function Segmented<T extends string | number>({ options, value, onChange, label, className = "", disabled }: SegmentedProps<T>) {
  return (
    <div className={`flex gap-1 rounded-xl bg-line/50 p-1 ${className}`}>
      {options.map((option) => (
        <button
          key={option}
          onClick={() => onChange(option)}
          aria-pressed={value === option}
          disabled={disabled}
          className={`flex-1 rounded-lg py-1 transition-colors disabled:opacity-60 ${value === option ? "bg-surface font-medium shadow-sm" : "text-muted"}`}
        >
          {label(option)}
        </button>
      ))}
    </div>
  );
}

/** What a food's or recipe's values are for. */
export function BasisPicker({ value, onChange, locked }: { value: Food["basis"]; onChange: (basis: Food["basis"]) => void; locked: boolean }) {
  return (
    <Segmented options={["100g", "item"] as const} value={value} onChange={onChange} disabled={locked}
      label={(basis) => (basis === "item" ? "per item" : "per 100 g")} className="text-sm [&>button]:flex-auto [&>button]:px-3 [&>button]:py-2" />
  );
}

/** Why the basis can't change. */
export const BASIS_LOCKED = "It's planned or used by amount, so it can't switch between grams and items. Make a new one for that.";

/** A rarely changed choice inside a line of text: each tap steps to the next option. */
export function Cycle<T extends string | number>({ options, value, onChange, label }: Omit<SegmentedProps<T>, "className" | "disabled">) {
  const next = options[(options.indexOf(value) + 1) % options.length];
  return (
    <button onClick={() => onChange(next)} aria-label={`${label(value)}. Change to ${label(next)}`} className="text-accent underline decoration-accent/40 decoration-dotted underline-offset-4">
      {label(value)}
    </button>
  );
}

/**
 * Runs an editor's save one at a time: `saving` holds while it writes, so Save can't
 * send it twice. A save that fails leaves the editor open to try again.
 */
export function useSaving() {
  const [saving, setSaving] = useState(false);
  const run = async (save: () => Promise<unknown>) => {
    if (saving) return;
    setSaving(true);
    try {
      await save();
    } finally {
      setSaving(false);
    }
  };
  return [saving, run] as const;
}
