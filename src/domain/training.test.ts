import { describe, expect, it } from "vitest";
import { fold, stamp } from "./state";
import {
  addSet,
  bestSet,
  byExercise,
  formatAmount,
  lastSets,
  logAmount,
  merge,
  muscleSets,
  newestFirst,
  planExercise,
  restoreSet,
  startSession,
  summarize,
  supersets,
  usedExercises,
  volumeSeries,
  weekStart,
  workoutOn,
} from "./training";
import type { Session, SetLog, Workout } from "./types";

const set = (exerciseId: string, reps: number, kg?: number, done = true): SetLog => ({ exerciseId, reps, kg, done });
const session = (id: string, date: string, sets: SetLog[]): Session => ({ id, date, name: id, sets, finished: true });

const push: Workout = {
  id: "push",
  name: "Push",
  targets: [
    { exerciseId: "bench", sets: 3, reps: 8 },
    { exerciseId: "dips", sets: 2, reps: 10 },
  ],
};

describe("startSession", () => {
  it("lists each line's sets, all empty", () => {
    const started = startSession(push, "2026-11-01", "s");
    expect(started).toMatchObject({ id: "s", date: "2026-11-01", workoutId: "push", name: "Push" });
    expect(started.sets).toEqual([...Array(3).fill({ exerciseId: "bench", done: false }), ...Array(2).fill({ exerciseId: "dips", done: false })]);
  });

  it("copies supersets in, counting an exercise's link only where it first appears", () => {
    const linked = (exerciseId: string) => ({ exerciseId, sets: 1, linked: true as const });
    const circuit: Workout = { id: "c", name: "Circuit", targets: [linked("bench"), linked("row"), { exerciseId: "dips", sets: 1 }, linked("bench")] };
    expect(startSession(circuit, "2026-11-01", "s").linked).toEqual(["row"]);
    expect(startSession(push, "2026-11-01", "s")).not.toHaveProperty("linked");
  });
});

describe("sets per muscle", () => {
  const tagged = () => {
    const state = fold([]);
    state.exercises.set("bench", { id: "bench", name: "Bench", measure: "reps", muscles: ["Chest"], secondary: { Triceps: 50 } });
    state.exercises.set("rdl", { id: "rdl", name: "RDL", measure: "reps", libraryId: "romanian-deadlift" });
    state.exercises.set("plank", { id: "plank", name: "Plank", measure: "reps" });
    return state;
  };

  it("counts primary muscles whole and secondary ones by share, most this week first, then by the average of the weeks before", () => {
    const state = tagged();
    state.sessions.set("old", session("old", "2026-09-01", [set("bench", 8, 60)]));
    state.sessions.set("a", session("a", "2026-10-20", [set("bench", 8, 60), set("bench", 8, 60), set("rdl", 8, 80)]));
    state.sessions.set("b", session("b", "2026-11-03", [set("bench", 8, 60), set("bench", 8, 60, false), set("plank", 1), set("plank", 1)]));
    // The library copy follows its entry: hamstrings and glutes whole, lower back and adductors by half.
    expect(muscleSets(state, "2026-11-04", 2)).toEqual({
      muscles: [
        { muscle: "Chest", week: 1, avg: 1 },
        { muscle: "Triceps", week: 0.5, avg: 0.5 },
        { muscle: "Glutes", week: 0, avg: 0.5 },
        { muscle: "Hamstrings", week: 0, avg: 0.5 },
        { muscle: "Lower back", week: 0, avg: 0.25 },
        { muscle: "Adductors", week: 0, avg: 0.25 },
      ],
      untagged: 2,
    });
  });

  it("has no average in the first week, and averages only the weeks since the first session", () => {
    const state = tagged();
    state.sessions.set("b", session("b", "2026-11-03", [set("bench", 8, 60)]));
    expect(muscleSets(state, "2026-11-04", 4).muscles[0]).toEqual({ muscle: "Chest", week: 1, avg: undefined });
    state.sessions.set("a", session("a", "2026-10-27", [set("bench", 8, 60), set("bench", 8, 60)]));
    expect(muscleSets(state, "2026-11-04", 4).muscles[0]).toEqual({ muscle: "Chest", week: 1, avg: 2 });
  });
});

describe("daily volume", () => {
  const history = () => {
    const state = fold([]);
    state.exercises.set("dips", { id: "dips", name: "Dips", measure: "reps", bodyweightPct: 50 });
    state.weights = new Map([["2026-11-03", 200], ["2026-10-26", 79], ["2026-11-01", 81]]);
    return state;
  };

  it("sums actual reps and loads per day, counting done sets and drops, up to the given day", () => {
    const state = history();
    state.sessions.set("a", session("a", "2026-10-26", [set("bench", 8, 60), set("bench", 7, 60), { ...set("bench", 10, 40), drop: true }, set("bench", 20, 60, false)]));
    state.sessions.set("b", session("b", "2026-11-01", [set("bench", 5, 100)]));
    state.sessions.set("c", { ...session("c", "2026-11-02", [set("bench", 6, 100)]), finished: undefined });
    state.sessions.set("future", session("future", "2026-11-04", [set("bench", 10, 1000)]));
    const series = volumeSeries(state, "2026-11-02", 2);
    expect(series.map((p) => p.date)).toEqual(["2026-10-26", "2026-10-27", "2026-10-28", "2026-10-29", "2026-10-30", "2026-10-31", "2026-11-01", "2026-11-02"]);
    expect(series.map((p) => p.kg)).toEqual([1300, 0, 0, 0, 0, 0, 500, 600]);
  });

  it("uses each session day's latest weigh-in plus 3 kg, and adds external load before multiplying reps", () => {
    const state = history();
    state.sessions.set("a", session("a", "2026-10-27", [set("dips", 10, 20)]));
    state.sessions.set("b", session("b", "2026-11-01", [set("dips", 10)]));
    state.sessions.set("c", session("c", "2026-11-02", [set("dips", 10)]));
    expect(volumeSeries(state, "2026-11-02").map((p) => p.kg)).toEqual([610, 0, 0, 0, 0, 420, 420]);
    state.exercises.set("dips", { ...state.exercises.get("dips")!, bodyweightPct: 100 });
    expect(volumeSeries(state, "2026-11-02").map((p) => p.kg)).toEqual([1020, 0, 0, 0, 0, 840, 840]);
  });

  it("counts a unilateral exercise's logged kg twice but its bodyweight share once", () => {
    const state = history();
    state.exercises.set("dips", { ...state.exercises.get("dips")!, unilateral: true });
    state.sessions.set("a", session("a", "2026-10-27", [set("dips", 10, 20)]));
    expect(volumeSeries(state, "2026-11-02").map((p) => p.kg)).toEqual([810, 0, 0, 0, 0, 0, 0]);
  });

  it("flags bodyweight without a prior weigh-in and retains added load; legacy exercises default to 0%", () => {
    const state = history();
    state.sessions.set("a", session("a", "2026-10-25", [set("dips", 10, 20), set("bench", 8, 60), set("unweighted", 12)]));
    expect(volumeSeries(state, "2026-10-25")).toEqual([{ date: "2026-10-25", kg: 680, avg: undefined, missingBodyweight: 1 }]);
  });

  it("includes rest days and averages over the last weeks of days before range filtering", () => {
    const state = history();
    state.sessions.set("a", session("a", "2026-10-12", [set("bench", 10, 100)]));
    state.sessions.set("b", session("b", "2026-10-26", [set("bench", 10, 200)]));
    const series = volumeSeries(state, "2026-11-02", 2);
    expect(series).toHaveLength(22);
    expect(series.filter((p) => p.kg).map((p) => [p.date, p.kg])).toEqual([["2026-10-12", 1000], ["2026-10-26", 2000]]);
    expect(series.slice(0, 13).every((p) => p.avg === undefined)).toBe(true);
    // 14 days back from 10-25 still holds the first session; from 10-26 it has dropped out.
    expect(series[13].avg).toBe(1000 / 14);
    expect(series[14].avg).toBe(2000 / 14);
    expect(volumeSeries(state, "2026-11-02", 1)[7].avg).toBe(0);
  });

  it.each([1, 2, 4])("waits for a full %i-week window before averaging daily volume", (weeks) => {
    const state = history();
    state.sessions.set("a", session("a", "2026-10-12", [set("bench", 10, 140)]));
    const series = volumeSeries(state, "2026-11-09", weeks);
    const days = weeks * 7;
    expect(series.slice(0, days - 1).map((p) => p.avg)).toEqual(Array(days - 1).fill(undefined));
    expect(series[0].kg).toBe(1400);
    expect(series[days - 1].avg).toBe(1400 / days);
    expect(series[days].avg).toBe(0);
  });

  it("has no series for planned sets or completed sets without reps", () => {
    const state = history();
    expect(volumeSeries(state, "2026-11-02")).toEqual([]);
    state.sessions.set("a", session("a", "2026-11-01", [set("bench", 8, 60, false), { exerciseId: "bench", kg: 60, done: true }]));
    expect(volumeSeries(state, "2026-11-02")).toEqual([]);
  });

  it("keeps Sunday and Monday apart across a year boundary and DST", () => {
    expect(weekStart("2027-01-03")).toBe("2026-12-28");
    expect(weekStart("2027-01-04")).toBe("2027-01-04");
    expect(weekStart("2026-10-25")).toBe("2026-10-19");
    expect(weekStart("2026-10-26")).toBe("2026-10-26");
  });
});

describe("lastSets", () => {
  const sessions = newestFirst([session("a", "2026-10-20", [set("bench", 8, 55)]), session("b", "2026-10-27", [set("bench", 8, 60)])]);

  it("finds the newest session that did the exercise", () => {
    expect(lastSets(sessions, "bench")[0].kg).toBe(60);
    expect(lastSets(sessions, "row")).toEqual([]);
  });

  it("only looks at sessions before the day, with or without one of its own", () => {
    expect(lastSets(sessions, "bench", "2026-10-27")[0].kg).toBe(55);
    expect(lastSets(sessions, "bench", "2026-10-20")).toEqual([]);
    expect(lastSets(sessions, "bench", "2026-10-22")[0].kg).toBe(55);
  });

  it("orders the same day by when each was started", () => {
    const sameDay = newestFirst([session("first", "2026-11-01", [set("bench", 8, 60)]), session("second", "2026-11-01", [set("bench", 8, 65)])]);
    expect(sameDay.map((s) => s.id)).toEqual(["second", "first"]);
  });
});

describe("editing a session", () => {
  it("ticks a set once it has reps or kg, and unticks it once it has neither", () => {
    const empty: SetLog = { exerciseId: "bench", done: false };
    const typed = logAmount(empty, { kg: 60 });
    expect(typed).toMatchObject({ kg: 60, done: true });
    expect(logAmount({ ...typed, reps: 8 }, { kg: undefined })).toMatchObject({ reps: 8, done: true });
    expect(logAmount(typed, { kg: undefined }).done).toBe(false);
  });

  it("adds an empty set after the exercise's last", () => {
    const sets = [set("bench", 8, 60), set("dips", 10)];
    expect(addSet(sets, "bench")).toEqual([sets[0], { exerciseId: "bench", done: false }, sets[1]]);
    expect(addSet(sets, "bench", true)[1]).toEqual({ exerciseId: "bench", done: false, drop: true });
    expect(addSet(sets, "row").at(-1)).toEqual({ exerciseId: "row", done: false });
  });

  it("plans an added exercise with as many empty sets as last time, or one", () => {
    const sessions = [session("a", "2026-10-30", [set("curl", 12, 12), { ...set("curl", 10, 8), drop: true }])];
    expect(planExercise(sessions, "curl")).toEqual([{ exerciseId: "curl", done: false }, { exerciseId: "curl", done: false, drop: true }]);
    expect(planExercise(sessions, "row")).toEqual([{ exerciseId: "row", done: false }]);
  });

  it("groups sets by exercise where each first appears", () => {
    const sets = [set("bench", 8), set("dips", 10), set("bench", 8)];
    expect(byExercise(sets)).toEqual([
      { exerciseId: "bench", at: [0, 2] },
      { exerciseId: "dips", at: [1] },
    ]);
  });

  it("puts each linked exercise with the one above it", () => {
    const sets = [set("bench", 8), set("row", 8), set("dips", 10), set("curl", 12)];
    expect(supersets(sets, ["row", "curl"]).map((block) => block.map((group) => group.exerciseId))).toEqual([["bench", "row"], ["dips", "curl"]]);
    expect(supersets(sets, ["bench"])).toHaveLength(4);
  });

});

describe("a day's workout", () => {
  it("is the session on that date, or an empty one keyed by the date", () => {
    const sessions = [session("a", "2026-11-01", [set("bench", 8, 60)])];
    expect(workoutOn(sessions, "2026-11-01").id).toBe("a");
    expect(workoutOn(sessions, "2026-11-02")).toEqual({ id: "2026-11-02", date: "2026-11-02", name: "Workout", sets: [] });
  });

  it("merges another session's sets after its own, joining different names, links and notes", () => {
    const morning: Session = { ...session("a", "2026-11-23", [set("bench", 8, 60)]), linked: ["row"], note: "felt good" };
    const evening: Session = { ...session("b", "2026-11-23", [set("curl", 12, 12)]), name: "Arms", linked: ["curl"] };
    expect(merge(morning, evening)).toEqual({
      ...morning,
      name: "a + Arms",
      sets: [set("bench", 8, 60), set("curl", 12, 12)],
      linked: ["row", "curl"],
      note: "felt good",
    });
    expect(merge(morning, { ...evening, name: "a", linked: undefined }).name).toBe("a");
  });

  it("takes a template's name when it adds to an empty day", () => {
    const day = workoutOn([], "2026-11-23");
    const planned = startSession(push, day.date, day.id);
    expect(merge(day, planned)).toMatchObject({ id: "2026-11-23", name: "Push", workoutId: "push", sets: planned.sets });
  });
});

describe("bestSet", () => {
  it("is the most kg ever done, then the most reps with it", () => {
    const sessions = [
      session("new", "2026-11-01", [set("bench", 12, 50), set("bench", 1, 100, false), { exerciseId: "bench", kg: 90, done: true }]),
      session("old", "2026-10-01", [set("bench", 5, 60), set("bench", 7, 60), set("bench", 6, 60)]),
    ];
    expect(bestSet(sessions, "bench")).toEqual({ reps: 7, kg: 60 });
  });

  it("goes by reps alone without kg, and is missing for an exercise never done", () => {
    const sessions = [session("a", "2026-11-01", [set("dips", 8), set("dips", 11)])];
    expect(bestSet(sessions, "dips")).toEqual({ reps: 11, kg: undefined });
    expect(bestSet(sessions, "row")).toBeUndefined();
  });
});

describe("drop sets", () => {
  const started = (target: Workout["targets"][number]) => startSession({ id: "c", name: "Arms", targets: [target] }, "2026-11-01", "s").sets.map((s) => s.drop);

  it("follow the line's last set", () => {
    expect(started({ exerciseId: "curl", sets: 2, drops: 2 })).toEqual([undefined, undefined, true, true]);
  });

  it("read a line saved with one drop set as one", () => {
    expect(started({ exerciseId: "curl", sets: 1, drop: true })).toEqual([undefined, true]);
  });
});

describe("text", () => {
  it("writes reps with their load", () => {
    expect(formatAmount({ reps: 8, kg: 62.5 })).toBe("8 @ 62.5 kg");
    expect(formatAmount({ reps: 12 })).toBe("12");
    expect(formatAmount({})).toBe("–");
    expect(formatAmount({ reps: 12, kg: 40, drop: true })).toBe("drop 12 @ 40 kg");
  });

  it("counts alike sets in a row together", () => {
    expect(summarize([{ reps: 8, kg: 60 }, { reps: 8, kg: 60 }, { reps: 6, kg: 60 }])).toBe("2 × 8 @ 60 kg, 6 @ 60 kg");
  });
});

describe("fold", () => {
  it("keeps exercises, workouts and sessions, last write winning", () => {
    const s: Session = { id: "s", date: "2026-11-01", workoutId: "push", name: "Push", sets: [set("bench", 8, 60, false)] };
    const state = fold(
      [
        { type: "exercise.upsert", exercise: { id: "bench", name: "Bench press", measure: "reps" } },
        { type: "exercise.upsert", exercise: { id: "plank", name: "Plank", measure: "reps" } },
        { type: "exercise.delete", exerciseId: "plank" },
        { type: "workout.upsert", workout: push },
        { type: "session.upsert", session: s },
        { type: "session.upsert", session: { ...s, sets: [set("bench", 8, 60)] } },
        { type: "workout.delete", workoutId: "push" },
      ].map((change, i) => stamp(change as never, "desktop", new Date(Date.UTC(2026, 10, 1, 8, 0, i)))),
    );
    expect([...state.exercises.keys()]).toEqual(["bench"]);
    expect(state.workouts.size).toBe(0);
    expect(state.sessions.get("s")!.sets[0].done).toBe(true);
    expect(usedExercises(state)).toEqual(new Set(["bench"]));
  });
});

describe("restoreSet", () => {
  const before: Session = { ...session("a", "2026-10-27", [set("bench", 8, 60), set("row", 8, 50), set("row", 7, 50)]), linked: ["row"] };

  it("puts the set back where it was and keeps what was logged since", () => {
    const since = { ...before, sets: [set("bench", 8, 60), set("row", 9, 55)] };
    expect(restoreSet(since, before, 1).sets).toEqual([set("bench", 8, 60), set("row", 8, 50), set("row", 9, 55)]);
    expect(restoreSet({ ...since, linked: undefined }, before, 1).linked).toBeUndefined();
  });

  it("puts an exercise's only set back into its superset", () => {
    const since = { ...before, sets: [set("bench", 8, 60)], linked: undefined };
    expect(restoreSet(since, before, 1).linked).toEqual(["row"]);
  });
});
