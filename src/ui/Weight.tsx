import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { localDate, shiftDate } from "../domain/day";
import type { State } from "../domain/state";
import { daysBetween, lastDay, phaseRuns, regionReading, stretches, weightSeries, type Reading, type Region, type Stretch } from "../domain/weight";
import type { Commit } from "../store";
import { Cycle, Info, Segmented } from "./fields";
import { useRemembered } from "./look";
import { TrendChart } from "./TrendChart";

/** `children` go between the readings and the notes. */
type Props = { state: State; commit: Commit; children?: ReactNode };

const RANGES = { "1M": 31, "3M": 92, All: Infinity };
const RANGE_NAMES = Object.keys(RANGES) as (keyof typeof RANGES)[];
/** Days the average line spans. */
const AVERAGES = [3, 7, 14];
/** The most uncertainty, in kcal, a reading can carry and still be offered as maintenance. */
const CONFIDENT = 150;
const short = (date: string) => new Date(`${date}T12:00:00`).toLocaleDateString(undefined, { day: "numeric", month: "short" });

export function Weight({ state, commit, children }: Props) {
  const end = lastDay(state, localDate());
  const [range, setRange] = useRemembered<keyof typeof RANGES>("weight.range", "3M", RANGE_NAMES);
  const [days, setDays] = useRemembered("weight.average", 7, AVERAGES);
  const [edges, setEdges] = useState<string[]>([]);
  // How to pick a stretch is explained until the first time one is picked.
  const [hinted, setHinted] = useRemembered("weight.hinted", 0, [0, 1]);
  const pick = (next: string[]) => {
    setEdges(next);
    if (next.length) setHinted(1);
  };
  const picker = useRef<HTMLDivElement>(null);
  const series = useMemo(() => weightSeries(state, days), [state, days]);
  const phases = useMemo(() => stretches(state, end), [state, end]);
  const shown = series.filter((p) => daysBetween(p.date, end) < RANGES[range]);
  const bands = shown.length ? phaseRuns(state, shown[0].date, shown.at(-1)!.date) : [];
  const [from, to] = [...edges].sort();
  const region = useMemo(() => to && from !== to ? regionReading(state, from, to) : undefined, [state, from, to]);
  const clear = () => setEdges([]);

  // A press anywhere outside the chart and its reading lets go of the stretch.
  useEffect(() => {
    if (!edges.length) return;
    const away = (e: PointerEvent) => !picker.current?.contains(e.target as Node) && clear();
    document.addEventListener("pointerdown", away);
    return () => document.removeEventListener("pointerdown", away);
  }, [edges.length]);
  const onUse = (tdee: number) => commit({ type: "settings", settings: { tdee } });

  const latest = series.at(-1);
  const weekAgo = series.findLast((p) => p.date <= shiftDate(end, -7));
  const change = latest && weekAgo ? latest.avg - weekAgo.avg : undefined;
  const notes = <WeightNotes value={state.settings.weightNotes ?? ""} commit={commit} />;

  if (!latest) return (
    <div className="flex flex-col gap-4 pb-6">
      <p className="py-6 text-center text-sm text-muted">No weigh-ins yet. Add one on Today.</p>
      {children}
      {notes}
    </div>
  );

  return (
    <div className="flex flex-col gap-4 pb-6">
      <section className="rounded-2xl border border-line bg-surface p-4">
        <div className="flex items-baseline justify-between">
          <span className="text-4xl font-semibold">
            {latest.avg.toFixed(1)}
            <span className="text-lg font-normal text-muted">kg</span>
          </span>
          <span className="text-sm text-muted">
            <Cycle options={AVERAGES} value={days} onChange={setDays} label={(n) => `${n}-day average`} />
            {change !== undefined &&
              (Math.abs(change) < 0.05 ? " · steady this week" : ` · ${change > 0 ? "+" : ""}${change.toFixed(1)} this week`)}
          </span>
        </div>
        <div className="mt-4 flex gap-2 text-sm">
          <Segmented options={RANGE_NAMES} value={range} onChange={(next) => { setRange(next); clear(); }} label={(name) => name} className="flex-1" />
        </div>
        {shown.length > 1 ? (
          <div ref={picker}>
            <TrendChart points={shown} bands={bands} averageLabel={`${days}-day average`} valueLabel="weigh-in" format={(kg) => `${kg.toFixed(1)}kg`} edges={edges} onEdges={pick} region={region} />
            {region ? (
              <RegionReading region={region} tdee={state.settings.tdee} onUse={onUse} onClear={clear} />
            ) : (
              <div className="mt-2 flex items-baseline justify-between gap-3 text-xs text-muted">
                <span>
                  {!edges.length ? (hinted ? "" : "Tap or drag on the chart to mark where a stretch starts, then where it ends, to read maintenance over it.")
                    : edges.length === 1 ? `From ${short(edges[0])}: tap the other end. Hold an end to move it.`
                    : "Fewer than two weigh-ins between the ends. Hold an end to move it."}
                </span>
                {edges.length > 0 && (
                  <button onClick={clear} aria-label="Clear the selected stretch" className="shrink-0 text-sm text-accent">
                    Clear
                  </button>
                )}
              </div>
            )}
          </div>
        ) : (
          <p className="py-6 text-center text-sm text-muted">Not enough weigh-ins in this range.</p>
        )}
      </section>

      <Maintenance phases={phases} tdee={state.settings.tdee} settleDays={state.settings.settleDays} onUse={onUse} />
      {children}

      {notes}
    </div>
  );
}

/** Saves notes on blur, keeping the draft if writing fails or typing continues during a save. */
function WeightNotes({ value, commit }: { value: string; commit: Commit }) {
  const [draft, setDraft] = useState<string>();
  const save = async () => {
    if (draft === undefined || draft === value) return;
    const notes = draft;
    if (await commit({ type: "settings", settings: { weightNotes: notes } })) {
      setDraft((current) => current === notes ? undefined : current);
    }
  };

  return (
    <section>
      <h2 className="mb-1 text-xs font-medium tracking-wide text-muted uppercase">
        <Info id="weight-notes-hint" label="weight notes" hint="Saves when you leave this field." wide className="relative flex">
          <span className="font-medium tracking-wide uppercase">Notes</span>
        </Info>
      </h2>
      <textarea
        id="weight-notes"
        aria-label="Weight notes"
        value={draft ?? value}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={save}
        placeholder="Add your weight and progress notes..."
        aria-describedby="weight-notes-hint"
        className="block w-full rounded-2xl border border-line bg-surface p-4 text-sm outline-none placeholder:text-muted/60 focus:border-accent"
      />
    </section>
  );
}

const kcal = (n: number) => Math.round(n / 10) * 10;
const trend = (kgPerWeek: number) =>
  Math.abs(kgPerWeek) < 0.005 ? "held steady" : `went ${kgPerWeek > 0 ? "up" : "down"} ${Math.abs(kgPerWeek).toFixed(2)} kg a week`;

/** A reading's maintenance and how far off it could be. */
function Estimate({ reading }: { reading: Reading }) {
  return (
    <span className="text-3xl font-semibold">
      ≈ {kcal(reading.tdee)}
      <span className="text-base font-normal text-muted"> kcal ± {kcal(reading.spread)}</span>
    </span>
  );
}

/** Says why an unsure reading sits near the setting, or offers a sure one that differs from it. */
function UseReading({ reading, tdee, onUse }: { reading: Reading; tdee: number; onUse: (tdee: number) => void }) {
  const value = kcal(reading.tdee);
  if (reading.spread > CONFIDENT) return (
    <p className="mt-1 text-xs text-muted">
      Too few weigh-ins to be sure: alone they say {kcal(reading.measured)}, so this leans on your setting.
    </p>
  );
  return Math.abs(value - tdee) >= 30 && (
    <button onClick={() => onUse(value)} className="mt-3 w-full rounded-xl border border-line py-2.5 text-accent">
      Use {value} as maintenance
    </button>
  );
}

/** The maintenance a stretch picked on the chart implies, updating as the drag goes. */
function RegionReading({ region, tdee, onUse, onClear }: { region: Region; tdee: number; onUse: (tdee: number) => void; onClear: () => void }) {
  return (
    <div className="mt-3 border-t border-line pt-3">
      <div className="flex items-baseline justify-between">
        <Estimate reading={region} />
        <button onClick={onClear} aria-label="Clear the selected stretch" className="text-sm text-accent">
          Clear
        </button>
      </div>
      <p className="mt-2 text-sm">
        {short(region.from)} – {short(region.to)}. Eating {Math.round(region.intake)} kcal a day, weight {trend(region.kgPerWeek)}.
      </p>
      <p className="mt-1 text-xs text-muted">
        {region.weighIns} weigh-ins over {region.days} days, food ticked on {region.logged}.
      </p>
      <UseReading reading={region} tdee={tdee} onUse={onUse} />
    </div>
  );
}

/** Maintenance shifts with the phase, so each phase gets its own reading; the current one leads. */
function Maintenance({ phases, tdee, settleDays, onUse }: { phases: Stretch[]; tdee: number; settleDays: number; onUse: (tdee: number) => void }) {
  const current = phases.at(-1);
  if (!current) return null;
  const { reading } = current;
  const counted = Math.max(0, daysBetween(current.fitFrom, current.to) + 1);
  const logged = counted > 0 ? ` over the last ${counted === 1 ? "day" : `${counted} days`}. Food ticked on ${current.logged}; the rest count as on target.` : ".";
  const skipped = settleDays > 0 ? ` Skips the first ${settleDays === 1 ? "day" : `${settleDays} days`} of each phase for water weight.` : "";
  return (
    <section className="rounded-2xl border border-line bg-surface p-4">
      <h2 className="text-xs font-medium tracking-wide text-muted uppercase">
        <Info label="real maintenance" wide className="relative -mx-3 flex" hint={`From your weight trend and food${logged}${skipped}`}>
          <span className="font-medium tracking-wide uppercase">Real maintenance</span>
        </Info>
      </h2>
      {reading ? (
        <>
          <div className="mt-1 flex items-baseline justify-between">
            <Estimate reading={reading} />
            <span className="text-sm text-muted">setting {tdee}</span>
          </div>
          <p className="mt-2 text-sm">
            <span className="capitalize">{current.phase}</span> since {short(current.from)}. Eating {Math.round(reading.intake)} kcal a day from{" "}
            {short(current.fitFrom)}, weight {trend(reading.kgPerWeek)}.
          </p>
          <UseReading reading={reading} tdee={tdee} onUse={onUse} />
        </>
      ) : (
        <p className="mt-1 text-sm">
          <span className="capitalize">{current.phase}</span> since {short(current.from)}. Estimated reading around {short(current.readyOn)}.
        </p>
      )}
      {phases.length > 1 && (
        <ul className="mt-4 divide-y divide-line border-t border-line text-sm">
          {phases
            .slice(0, -1)
            .reverse()
            .map((phase) => (
              <li key={phase.from} className="flex items-baseline justify-between gap-3 py-2">
                <span>
                  <span className="capitalize">{phase.phase}</span>
                  <span className="block text-xs text-muted">
                    {short(phase.from)} – {short(phase.to)} · {phase.days} days{phase.reading && ` · eating ${kcal(phase.reading.intake)}`}
                  </span>
                </span>
                {phase.reading ? <span className="font-medium">≈ {kcal(phase.reading.tdee)}</span> : <span className="text-xs text-muted">too short</span>}
              </li>
            ))}
        </ul>
      )}
    </section>
  );
}
