import { beforeEach, expect, it, vi } from "vitest";
import type { Change } from "./domain/types";

/** Just enough React to run the hook, and a folder whose reads and writes can fail. */
const fake = vi.hoisted(() => ({ slots: [] as unknown[], at: 0, log: [] as string[], full: false, unreadable: false }));
vi.mock("react", () => {
  const slot = <T>(initial: () => T) => {
    const i = fake.at++;
    if (!(i in fake.slots)) fake.slots[i] = initial();
    return i;
  };
  return {
    useState: (initial: unknown) => {
      const i = slot(() => initial);
      return [fake.slots[i], (next: unknown) => (fake.slots[i] = typeof next === "function" ? next(fake.slots[i]) : next)];
    },
    useRef: (current: unknown) => fake.slots[slot(() => ({ current }))],
    useCallback: (callback: unknown) => callback,
    useEffect: (effect: () => void) => slot(effect),
  };
});
vi.mock("./ui/motion", () => ({ transition: async (update: () => void) => update() }));
vi.mock("@tauri-apps/api/core", () => ({
  invoke: async (command: string, args: { lines: string[] }) => {
    if (command === "load_config") return { dir: "/data", device: "desktop" };
    if (command === "append_events") {
      if (fake.full) throw "disk full";
      fake.log.push(...args.lines);
    }
    if (command === "load_folder") {
      if (fake.unreadable) throw "unreadable";
      return { logs: [fake.log.join("\n")], fingerprint: "", devices: [], synced: true };
    }
  },
}));

import { useRegimen } from "./store";

const render = () => {
  fake.at = 0;
  return useRegimen();
};
const weigh = (date: string, kg: number): Change => ({ type: "weight", date, kg });
const weights = () => Object.fromEntries(render().state!.weights);

beforeEach(async () => {
  Object.assign(fake, { slots: [], log: [], full: false, unreadable: false });
  vi.stubGlobal("document", { addEventListener() {} });
  vi.stubGlobal("window", { addEventListener() {} });
  vi.stubGlobal("setInterval", () => 0);
  render();
  await vi.waitFor(() => expect(render().state).toBeDefined());
});

it("retries every change that failed, not just the last", async () => {
  fake.full = true;
  await render().commit(weigh("2026-11-01", 80));
  await render().commit(weigh("2026-11-02", 81));
  fake.full = false;
  await render().retrySave();
  expect(weights()).toEqual({ "2026-11-01": 80, "2026-11-02": 81 });
  expect(render().saveError).toBeUndefined();
});

it("drops a failed change once a newer one replaces it", async () => {
  fake.full = true;
  await render().commit(weigh("2026-11-01", 70), weigh("2026-11-02", 71));
  fake.full = false;
  await render().commit(weigh("2026-11-01", 75));
  expect(render().saveError?.changes).toEqual([weigh("2026-11-02", 71)]);
  await render().retrySave();
  expect(weights()).toEqual({ "2026-11-01": 75, "2026-11-02": 71 });
});

it("keeps what's loaded when a reload fails", async () => {
  await render().commit(weigh("2026-11-01", 80));
  fake.unreadable = true;
  await render().reload();
  expect(render().error).toBe("unreadable");
  expect(weights()).toEqual({ "2026-11-01": 80 });
});
