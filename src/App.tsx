import { useCallback, useEffect, useRef, useState } from "react";
import { localDate } from "./domain/day";
import { useRegimen, type Commit } from "./store";
import { OpenSettings } from "./ui/Header";
import { useKeys } from "./ui/keys";
import { Library } from "./ui/Library";
import { useLook, useRemembered } from "./ui/look";
import { transition } from "./ui/motion";
import { Progress } from "./ui/Progress";
import { Settings } from "./ui/Settings";
import { Setup } from "./ui/Sync";
import { Today } from "./ui/Today";
import { Training } from "./ui/Training";
import { OfferUndo, UndoToast, type Undoable } from "./ui/undo";

const TABS = ["today", "training", "progress", "library"] as const;
type Tab = (typeof TABS)[number];
const TAB_ICONS = {
  today: <><rect x="3" y="5" width="18" height="16" rx="2" /><path d="M7 3v4m10-4v4M3 10h18m-13 5 3 3 5-5" /></>,
  training: <path d="M7 12h10M3 9v6m4-9v12m10-12v12m4-9v6M3 12h4m10 0h4" />,
  progress: <path d="M3 3v18h18M7 15l4-4 3 3 6-6" />,
  library: <><rect x="3" y="4" width="5" height="16" rx="1" /><rect x="9.5" y="4" width="5" height="16" rx="1" /><path d="m16 5.5 3.4-1 2.8 14.6-3.4 1z" /></>,
};

export default function App() {
  const { config, state, peers, error, saveError, reload, commit, retrySave, dismissError, dismissSaveError, saveConfig } = useRegimen();
  const [tab, setTab] = useRemembered<Tab>("last-tab", "today", TABS);
  // Settings opens over whichever tab you were on; any tab, or Done, leaves it.
  const [settings, setSettings] = useState(false);
  // Today and Training show the same day, so switching tabs keeps it.
  const [date, setDate] = useDate();
  const [undo, setUndo] = useState<Undoable>();
  const go = useCallback((next: Tab) => transition(() => { setSettings(false); setTab(next); }), [setTab]);
  const openSettings = useCallback(() => transition(() => setSettings(true)), []);
  const pickDate = useCallback((next: string) => transition(() => setDate(next)), [setDate]);
  const offerUndo = useCallback((message: string, ...changes: Parameters<Commit>) => setUndo({ message, changes, at: Date.now() }), []);
  const dismissUndo = useCallback(() => setUndo(undefined), []);
  useLook(state?.settings);
  useKeys(TABS, tab, go);

  if (config === null) return <Setup onSave={saveConfig} />;
  if (error && !state) return config ? <Setup saved={config} error={error} onSave={saveConfig} onRetry={() => reload()} /> : <p className="p-4 text-bad">{error}</p>;
  if (!config || !state || !peers) return null;
  const screen = settings ? (
    <Settings state={state} commit={commit} config={config} peers={peers} onSaveConfig={saveConfig} onDone={() => transition(() => setSettings(false))} />
  ) : tab === "today" ? (
    <Today state={state} commit={commit} date={date} onDate={pickDate} />
  ) : tab === "training" ? (
    <Training state={state} commit={commit} date={date} onDate={pickDate} />
  ) : tab === "progress" ? (
    <Progress state={state} commit={commit} />
  ) : (
    <Library state={state} commit={commit} />
  );
  return (
    // The page scrolls inside <main>, which ends above the tabs and any floating actions.
    // Nothing scrolls behind them, so tools that read the accessibility tree (screen readers,
    // wayhint) never mistake a covered row for a reachable one.
    <div data-app className="flex h-dvh flex-col">
      <main className="min-h-0 flex-1 overflow-y-auto">
        <div className="mx-auto max-w-md px-4 pt-[max(0.5rem,env(safe-area-inset-top))] pb-8">
          <OpenSettings.Provider value={settings ? undefined : openSettings}>
            <OfferUndo.Provider value={offerUndo}>{screen}</OfferUndo.Provider>
          </OpenSettings.Provider>
        </div>
      </main>
      {/* At the bottom, in reach of a thumb. Each tab takes an equal share of the row. */}
      <nav aria-label="Screens" data-tabs className="z-[2] shrink-0 border-t border-line bg-bg pb-[env(safe-area-inset-bottom)]">
        <div className="mx-auto flex h-14 max-w-md px-2">
          {TABS.map((name) => {
            const current = !settings && tab === name;
            return (
              <button
                key={name}
                data-tab={name}
                onClick={() => go(name)}
                aria-current={current ? "page" : undefined}
                className={`flex flex-1 flex-col items-center justify-center gap-1 text-xs capitalize transition-colors ${current ? "font-medium text-accent" : "text-muted"}`}
              >
                <svg aria-hidden="true" viewBox="0 0 24 24" className="size-5 shrink-0" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
                  {TAB_ICONS[name]}
                </svg>
                {name}
              </button>
            );
          })}
        </div>
      </nav>
      {undo && (
        <UndoToast
          undo={undo}
          onUndo={() => {
            // Closed first, so a second tap can't put it back twice. A failed save has its own retry.
            setUndo(undefined);
            commit(...undo.changes);
          }}
          onDismiss={dismissUndo}
        />
      )}
      {saveError ? (
        <Failed message={`Couldn't save: ${saveError.message}`} onRetry={retrySave} onDismiss={dismissSaveError} />
      ) : (
        error && <Failed message={`Couldn't read the folder: ${error}`} onRetry={() => reload()} onDismiss={dismissError} />
      )}
    </div>
  );
}

/** The day shown. Coming back to the app after midnight moves it on, if it was on the day that was today. */
function useDate() {
  const [date, setDate] = useState(localDate);
  const today = useRef(date);
  useEffect(() => {
    const check = () => {
      const now = localDate();
      const before = today.current;
      today.current = now;
      if (now !== before) setDate((date) => (date === before ? now : date));
    };
    document.addEventListener("visibilitychange", check);
    window.addEventListener("focus", check);
    return () => {
      document.removeEventListener("visibilitychange", check);
      window.removeEventListener("focus", check);
    };
  }, []);
  return [date, setDate] as const;
}

/** Above any open editor, which stays open with what was typed. */
function Failed({ message, onRetry, onDismiss }: { message: string; onRetry: () => void; onDismiss: () => void }) {
  return (
    <div
      role="alert"
      className="fixed inset-x-4 top-[max(1rem,env(safe-area-inset-top))] z-20 mx-auto flex max-w-md items-center gap-3 rounded-2xl border border-bad/40 bg-surface px-4 py-2.5 text-sm shadow-lg"
    >
      <span className="min-w-0 flex-1 text-bad">{message}</span>
      <button onClick={onRetry} className="shrink-0 font-medium text-accent">
        Try again
      </button>
      <button onClick={onDismiss} aria-label="Dismiss" className="-mr-1 w-6 shrink-0 text-lg leading-none text-muted">
        ×
      </button>
    </div>
  );
}
