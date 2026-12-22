import { useCallback, useEffect, useMemo, useState } from "react";
import { countedFood, dayOf, entriesOn, intake, listedEntries, localDate, missingStaples, ratesOn, shiftDate, targets, toggleDone, trendWeight } from "../domain/day";
import { allFoods, entryFood, parseAmount, pickableFoods, scale, toggleFav, usedName } from "../domain/nutrition";
import { currentVersion } from "../domain/recipes";
import { recentFoodIds } from "../domain/search";
import { newId, type State } from "../domain/state";
import type { Change, Day, Entry, Food, Nutrients, Phase, Variant } from "../domain/types";
import type { Commit } from "../store";
import { NumberField, Tick } from "./fields";
import { FoodPicker } from "./FoodPicker";
import { DateNav } from "./Header";
import { transition } from "./motion";
import { Remaining } from "./Remaining";
import { useReorder } from "./reorder";
import { useOfferUndo } from "./undo";

/** The day is shared with Training. */
type Props = { state: State; commit: Commit; date: string; onDate: (date: string) => void };

export function Today({ state, commit, date, onDate }: Props) {
  const [picking, setPicking] = useState(false);
  // The phase changes rarely, so its control opens from the line under the date.
  const [phasing, setPhasing] = useState(false);
  const [extras, setExtras] = useState(false);
  const offerUndo = useOfferUndo();
  const [shown, setShown] = useState<keyof Nutrients>();

  const foods = useMemo(() => allFoods(state), [state]);
  const pickable = useMemo(() => pickableFoods(state), [state]);
  const day = dayOf(state, date);
  const rowFood = (entry: Entry) => {
    const food = entryFood(entry, foods);
    return food && countedFood(state, food);
  };
  const entries = listedEntries(state, date);
  // Planned and eaten foods each reorder among themselves; ticking moves one between them.
  const saveOrder = (next: Entry[]) =>
    commit(...next.flatMap((entry, order): Change[] => (entry.order === order ? [] : [{ type: "entry.upsert", entry: { ...entry, order } }])));
  const planned = useReorder(entries.filter((entry) => !entry.done), (entry) => entry.id, saveOrder);
  const eaten = useReorder(entries.filter((entry) => entry.done), (entry) => entry.id, saveOrder);
  const holdList = useCallback(
    (list: HTMLElement | null) => {
      const stops = [planned.holdList(list), eaten.holdList(list)];
      return () => stops.forEach((stop) => stop?.());
    },
    [planned.holdList, eaten.holdList],
  );
  // Staples are planned anyway, so "Plan yesterday's" copies the rest.
  const yesterday = entriesOn(state, shiftDate(date, -1)).filter((entry) => !entry.staple);
  const onlyStaples = entries.every((entry) => entry.staple);
  const trend = trendWeight(state, date);
  const target = targets(state, date);
  const customOffset = day.offset !== undefined && day.offset !== ratesOn(state, date).phaseOffsets[day.phase] ? day.offset : undefined;
  const showExtras = extras || day.extraKcal !== 0 || (day.rolloverKcal ?? 0) !== 0;

  // Today and later days get their staples when opened; past days stay as they were.
  useEffect(() => {
    if (date < localDate()) return;
    const missing = missingStaples(state, date);
    if (missing.length) commit((state) => missingStaples(state, date).map((entry): Change => ({ type: "entry.upsert", entry, ifMissing: true })));
  }, [state, date, commit]);

  // Built on the newest day, so a field committed by tapping another control isn't lost to it.
  const setDay = (patch: Partial<Day>) => commit((state) => [{ type: "day.upsert", day: { ...dayOf(state, date), ...patch } }]);
  const putEntry = async (entry: Entry) => {
    if (entry.amount > 0) return commit({ type: "entry.upsert", entry });
    const before = state.entries.get(entry.id);
    if ((await commit({ type: "entry.delete", entryId: entry.id })) && before) {
      offerUndo(`Removed ${usedName(entryFood(before, foods))}`, { type: "entry.upsert", entry: before });
    }
  };
  const add = async (food: Food, amount: number, done: boolean, variant?: Variant) => {
    const entry = { id: newId(), date, foodId: food.id, amount, done, variant: variant?.name, factor: variant?.factor };
    // A reference-table food becomes one of yours, synced like any other.
    const save: Change[] = foods.has(food.id) ? [] : [{ type: "food.upsert", food }];
    if (await commit(...save, { type: "entry.upsert", entry })) setPicking(false);
  };
  const tick = (entry: Entry) =>
    commit((state) => toggleDone(state, state.entries.get(entry.id) ?? entry).map((entry): Change => ({ type: "entry.upsert", entry })));
  const show = (key: keyof Nutrients) => transition(() => setShown(shown === key ? undefined : key));
  // Planned by what the food counts now: no frozen values, and an edited recipe's newest version.
  const copyYesterday = () =>
    commit(...yesterday.map(({ frozen: _, ...entry }): Change => ({
      type: "entry.upsert",
      entry: { ...entry, id: newId(), date, done: false, foodId: currentVersion(state, entry.foodId) },
    })));

  return (
    <div className="flex flex-col gap-4 pb-24">
      <div>
        <DateNav date={date} onChange={onDate} />
        <button onClick={() => transition(() => setPhasing(!phasing))} aria-expanded={phasing} aria-label={`Phase: ${day.phase}`} className="-mt-1 flex min-h-8 items-center gap-1 text-sm text-muted">
          <span className="capitalize">{day.phase}</span>
          {customOffset !== undefined && ` ${customOffset > 0 ? "+" : ""}${customOffset}`} · {Math.round(target.kcal)} kcal
          <svg aria-hidden="true" viewBox="0 0 24 24" className={`size-4 transition-transform ${phasing ? "rotate-180" : ""}`} fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <path d="m6 9 6 6 6-6" />
          </svg>
        </button>
        {phasing && (
          <div className="rise mt-2 flex gap-1 rounded-xl bg-line/50 p-1 text-sm">
            {(["cut", "maintain", "bulk"] as Phase[]).map((phase) => (
              <button
                key={phase}
                onClick={() => {
                  setDay({ phase, offset: undefined });
                  transition(() => setPhasing(false));
                }}
                aria-pressed={day.phase === phase}
                className={`min-h-9 flex-1 rounded-lg capitalize transition-colors ${day.phase === phase ? "bg-surface font-medium shadow-sm" : "text-muted"}`}
              >
                {phase}
              </button>
            ))}
          </div>
        )}
      </div>

      <Remaining target={target} eaten={intake(state, date, true)} planned={intake(state, date, false)} shown={shown} onShow={show} />

      <div className="grid grid-cols-2 gap-2">
        <NumberField
          label={state.weights.has(date) || trend === undefined ? "weight" : "weight · trend"}
          unit="kg"
          value={state.weights.get(date)}
          placeholder={trend?.toFixed(1)}
          onCommit={(kg) => kg >= 0 && commit({ type: "weight", date, kg })}
        />
        <NumberField label="steps" unit="k" value={day.steps / 1000 || undefined} placeholder="0" onCommit={(k) => setDay({ steps: Math.round(k * 1000) })} />
        {showExtras && (
          <>
            <NumberField label="extra burned" unit="kcal" value={day.extraKcal || undefined} placeholder="0" onCommit={(extraKcal) => setDay({ extraKcal })} hint="Calories burned today beyond your steps." />
            <NumberField label="rollover" unit="kcal" value={day.rolloverKcal || undefined} placeholder="0" onCommit={(rolloverKcal) => setDay({ rolloverKcal })} hint="Calories moved from the previous day. Negative if you went over." />
          </>
        )}
      </div>
      {!showExtras && (
        <button onClick={() => transition(() => setExtras(true))} className="-mt-3 min-h-9 self-start px-1 text-sm text-accent">
          + Extra burned or rollover
        </button>
      )}

      <ul ref={holdList} className="flow overflow-hidden rounded-2xl border border-line bg-surface">
        {[planned, eaten].flatMap((group) =>
          group.shown.map((entry) => <EntryRow key={entry.id} entry={entry} food={rowFood(entry)} shown={shown} onChange={putEntry} onTick={tick} reorder={group} />),
        )}
        {onlyStaples && (entries.length === 0 || yesterday.length > 0) && (
          <li className="flex items-center justify-between px-4 py-3 text-sm text-muted">
            {entries.length === 0 ? "Nothing logged" : "Only staples so far"}
            {yesterday.length > 0 && (
              <button onClick={copyYesterday} className="text-accent">
                Plan yesterday's {yesterday.length}
              </button>
            )}
          </li>
        )}
      </ul>

      <button
        data-enter
        onClick={() => setPicking(true)}
        className="page-actions fixed right-4 bottom-[calc(var(--tabs)+0.75rem)] left-4 z-[2] mx-auto max-w-md rounded-2xl bg-accent py-3.5 font-medium text-bg shadow-lg"
      >
        Add food
      </button>
      {picking && (
        <FoodPicker
          foods={pickable}
          recentIds={recentFoodIds(state)}
          containers={state.settings.containers}
          onAdd={add}
          onToggleFav={(food) => commit((state) => toggleFav(state, food.id))}
          onClose={() => setPicking(false)}
        />
      )}
    </div>
  );
}

type RowProps = {
  entry: Entry;
  food?: Food;
  shown?: keyof Nutrients;
  onChange: (entry: Entry) => void;
  onTick: (entry: Entry) => void;
  /** The row's group, which it's dragged within by its handle or by holding its name. */
  reorder: ReturnType<typeof useReorder<Entry>>;
};

/** An entry's food and amount, or with `shown`, its share of that total. */
function EntryRow({ entry, food, shown, onChange, onTick, reorder }: RowProps) {
  const [open, setOpen] = useState(false);
  const unit = food?.basis === "item" ? "×" : "g";
  return (
    <li data-row={entry.id} data-glide className={`border-b border-line last:border-b-0 ${reorder.dragging === entry.id ? "relative z-10 bg-surface shadow-lg" : ""}`}>
      <div className={`flex items-center gap-3 py-2.5 pr-3 pl-1 ${entry.done ? "" : "text-muted"}`}>
        <button {...reorder.handle(entry, usedName(food))} />
        <Tick done={entry.done} onClick={() => onTick(entry)} label={`${entry.done ? "Unmark" : "Mark"} ${food?.name ?? "food"} eaten`} />
        <button {...reorder.hold(entry)} onClick={() => setOpen(!open)} className="flex min-w-0 flex-1 items-baseline gap-2 text-left select-none">
          <span className="truncate">
            {usedName(food)}
            {entry.variant && <span className="text-muted"> · {entry.variant}</span>}
          </span>
          {shown ? (
            <Share food={food} entry={entry} shown={shown} />
          ) : (
            <span className="ml-auto shrink-0 text-sm">
              {+entry.amount.toFixed(1)}
              <span className="text-muted">{unit}</span>
            </span>
          )}
        </button>
        <button onClick={() => onChange({ ...entry, amount: 0 })} aria-label={`Remove ${food?.name ?? "food"}`} className="-my-2 -mr-2 grid size-10 shrink-0 place-items-center text-muted">
          ×
        </button>
      </div>
      {open && (
        <AmountEditor
          amount={entry.amount}
          unit={unit}
          onCommit={(amount) => {
            onChange({ ...entry, amount });
            setOpen(false);
          }}
        />
      )}
    </li>
  );
}

/** What an entry adds to a total: kcal whole, grams to a tenth below 10; "?" when the food doesn't say. */
function Share({ food, entry, shown }: { food?: Food; entry: Entry; shown: keyof Nutrients }) {
  const known = food && food[shown] !== undefined;
  const n = known ? scale(food, entry.amount, entry.factor)[shown] : 0;
  return (
    <span className={`ml-auto shrink-0 text-sm ${entry.done ? "text-accent" : "text-accent/60"}`}>
      {known ? (
        <>
          {shown === "kcal" || n >= 10 ? Math.round(n) : +n.toFixed(1)}
          <span className="text-muted">{shown === "kcal" ? "kcal" : "g"}</span>
        </>
      ) : (
        "?"
      )}
    </span>
  );
}

/** Adds to, removes from, or replaces an entry's amount. "+50" / "-20" typed directly also work. */
function AmountEditor({ amount, unit, onCommit }: { amount: number; unit: string; onCommit: (amount: number) => void }) {
  const [text, setText] = useState("");
  const value = parseAmount(text);
  const apply = (next: number | undefined) => next !== undefined && onCommit(Math.max(0, next));
  return (
    <div className="rise flex items-center gap-2 px-3 pb-3">
      <input
        autoFocus
        inputMode="text"
        value={text}
        placeholder={unit}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => e.key === "Enter" && apply(parseAmount(text, amount))}
        className="w-20 rounded-lg border border-line bg-bg px-2 py-1.5 text-right outline-none focus:border-accent"
      />
      <button disabled={value === undefined} onClick={() => apply(amount - value!)} className="flex-1 rounded-lg border border-line py-1.5 text-sm disabled:opacity-40">
        − Remove
      </button>
      <button disabled={value === undefined} onClick={() => apply(amount + value!)} className="flex-1 rounded-lg border border-line py-1.5 text-sm disabled:opacity-40">
        + Add
      </button>
      <button disabled={value === undefined} onClick={() => apply(value)} className="flex-1 rounded-lg border border-line py-1.5 text-sm disabled:opacity-40">
        Set
      </button>
    </div>
  );
}
