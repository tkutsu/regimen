import { invoke } from "@tauri-apps/api/core";
import { useCallback, useEffect, useRef, useState } from "react";
import { applyEvents, fold, notReplaced, parseLogs, stamp, stampAfter, type State } from "./domain/state";
import type { Change, Event } from "./domain/types";
import { transition } from "./ui/motion";

/** Where this device keeps the logs and the name of its own log. */
export type Config = { dir: string; device: string };

/** A device's check-in: where it keeps the folder and when it last checked in (Unix seconds). */
export type Device = { name: string; platform: "desktop" | "mobile"; dir: string; seen: number };

/** Who syncs this folder, and whether Syncthing shares it here (null when unknown, on Android). */
export type Peers = { devices: Device[]; synced: boolean | null };

/**
 * Writes changes to this device's log; false when the write failed, so an editor can stay open.
 * A function builds its changes from the newest state, edits still being saved included, so a
 * quick second edit builds on the first instead of undoing it.
 */
export type Commit = (...changes: (Change | ((state: State) => Change[]))[]) => Promise<boolean>;

/** Every change that failed to save, kept to try again unless a later save replaces it. */
export type SaveError = { message: string; changes: Change[] };

type Loaded = Peers & { logs: string[]; fingerprint: string };

/** How often a visible app checks whether another device's log or check-in changed. */
const POLL_MS = 20_000;
/** An app left open checks in again this often, so the others don't think it stopped syncing. */
const CHECK_IN_MS = 3600_000;

/**
 * Loads the merged state from the sync folder and keeps it current. Opening the app (or
 * coming back to it) reads everything and checks this device in, and so does every hour
 * it stays open. Focusing the window, and every 20 s while it's visible, only compares
 * the folder's fingerprint (names, sizes, change times) and reads it again when something
 * changed.
 * `config` is null on first run, before a folder is chosen.
 */
export function useRegimen() {
  const [config, setConfig] = useState<Config | null>();
  const [state, setState] = useState<State>();
  const [peers, setPeers] = useState<Peers>();
  const [error, setError] = useState<string>();
  const [saveError, setSaveError] = useState<SaveError>();
  const loaded = useRef<{ dir: string; fingerprint: string }>(undefined);
  /** When this device last checked in (ms). */
  const checkedIn = useRef(0);
  /** Counts reloads, so only the latest one started shows what it read. */
  const generation = useRef(0);
  /** The newest state, ahead of what's shown while a change animates in. */
  const current = useRef<State>(undefined);
  /** The logs as the latest reload read them. */
  const logs = useRef<string[]>([]);
  /**
   * Events written since the latest reload began. Its read may have missed them, so
   * they're merged into what it read; ids keep them from counting twice.
   */
  const written = useRef<Event[]>([]);
  /** Events shown but still being written. */
  const pending = useRef<Event[]>([]);
  /** The latest write. Each waits for the one before, so they land in the order they were made. */
  const queue = useRef<Promise<unknown>>(Promise.resolve());

  const show = useCallback((next: State | undefined) => {
    current.current = next;
    setState(next);
  }, []);
  /** What was read, with everything written since and what's still being written. */
  const refold = useCallback(() => {
    const events = parseLogs(logs.current, [...written.current, ...pending.current]);
    stampAfter(events);
    show(fold(events));
  }, [show]);

  const reload = useCallback(
    async (checkIn = true) => {
      const run = ++generation.current;
      const before = written.current.length;
      try {
        const config = await invoke<Config | null>("load_config");
        if (run !== generation.current) return;
        setConfig(config);
        if (!config) return;
        const { logs: read, fingerprint, ...peers } = await invoke<Loaded>("load_folder", { dir: config.dir, device: config.device, checkIn });
        if (run !== generation.current) return;
        // Written before this read began, so they're in the logs already.
        written.current = written.current.slice(before);
        logs.current = read;
        loaded.current = { dir: config.dir, fingerprint };
        if (checkIn) checkedIn.current = Date.now();
        refold();
        setPeers(peers);
        setError(undefined);
      } catch (e) {
        if (run === generation.current) setError(String(e));
      }
    },
    [refold],
  );

  /** Checks in when it is due, and otherwise reads the folder again only if something in it changed. */
  const refresh = useCallback(async () => {
    const last = loaded.current;
    if (!last) return;
    if (Date.now() - checkedIn.current > CHECK_IN_MS) return reload();
    if (document.hidden) return;
    try {
      if ((await invoke<string>("folder_fingerprint", { dir: last.dir })) !== last.fingerprint) await reload(false);
    } catch {
      // A folder that can't be read shows up on the next full reload.
    }
  }, [reload]);

  useEffect(() => {
    reload();
    const onVisible = () => document.visibilityState === "visible" && reload();
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("focus", refresh);
    const timer = setInterval(refresh, POLL_MS);
    return () => {
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("focus", refresh);
      clearInterval(timer);
    };
  }, [reload, refresh]);

  /**
   * Shows the change at once, animating it in, and writes it after any write still going.
   * A write that fails comes back off the screen. Resolves once it's saved and shown.
   */
  const commit: Commit = useCallback(
    async (...parts) => {
      const base = current.current;
      if (!config || !base) return false;
      const changes = parts.flatMap((part) => (typeof part === "function" ? part(base) : [part]));
      if (!changes.length) return true;
      const events = changes.map((change) => stamp(change, config.device));
      current.current = applyEvents(base, events);
      pending.current.push(...events);
      const shown = transition(() => setState(current.current));
      const write = queue.current.then(() =>
        invoke("append_events", { dir: config.dir, device: config.device, lines: events.map((event) => JSON.stringify(event)) }),
      );
      queue.current = write.catch(() => {});
      const saved = await write.then(
        () => true,
        (e) => {
          setSaveError((failed) => ({ message: String(e), changes: [...notReplaced(failed?.changes ?? [], changes), ...changes] }));
          return false;
        },
      );
      pending.current = pending.current.filter((event) => !events.includes(event));
      if (!saved) {
        refold();
        return false;
      }
      written.current.push(...events);
      setSaveError((failed) => {
        const left = notReplaced(failed?.changes ?? [], changes);
        return failed && left.length ? { ...failed, changes: left } : undefined;
      });
      await shown;
      return true;
    },
    [config, refold],
  );

  const retrySave = useCallback(async () => {
    if (!saveError) return;
    setSaveError(undefined);
    await commit(...saveError.changes);
  }, [commit, saveError]);

  /**
   * Switching folders reads everything again from the new one. A new name takes this
   * device's log with it, in the folder it has been writing to.
   */
  const saveConfig = useCallback(
    async (next: Config) => {
      // Writes still going land in the old folder, under the old name, before the log moves.
      await queue.current;
      if (config && config.device !== next.device) await invoke("rename_device", { dir: config.dir, from: config.device, to: next.device });
      await invoke("save_config", { config: next });
      // A failed write was meant for the old folder.
      setSaveError(undefined);
      written.current = [];
      show(undefined);
      await reload();
    },
    [config, reload, show],
  );

  return {
    config, state, peers, error, saveError, reload, commit, retrySave, saveConfig,
    dismissError: () => setError(undefined),
    dismissSaveError: () => setSaveError(undefined),
  };
}
