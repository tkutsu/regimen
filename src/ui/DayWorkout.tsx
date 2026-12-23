import { useRef, useState } from "react";
import { addSet, bestSet, lastSets, logAmount, planExercise, restoreSet, summarize, supersets } from "../domain/training";
import type { Exercise, Session, SetLog } from "../domain/types";
import { AmountFields, ExerciseDetails, ExercisePicker, LinkToggle } from "./exercises";
import { box, Remove, TextInput, Tick, useTextDraft } from "./fields";
import { useOfferUndo } from "./undo";

type Props = {
  session: Session;
  /** Every session, newest first, for what each exercise was last time. */
  sessions: Session[];
  exercises: Map<string, Exercise>;
  /**
   * Every edit is written as it's made, like Today, built on the newest session so two quick
   * ticks don't each save their own copy of the one on screen.
   */
  onChange: (change: (session: Session) => Session) => Promise<boolean>;
  /** Missing while the day has nothing saved. The caller offers Undo. */
  onDelete?: () => void;
};

/** A day's workout, grouped by exercise and superset: writing in a set ticks it. */
export function DayWorkout({ session, sessions, exercises, onChange: edit, onDelete }: Props) {
  const [picking, setPicking] = useState(false);
  const note = useTextDraft(session.note ?? "", (text) => edit((session) => ({ ...session, note: text.trim() || undefined })));
  const offerUndo = useOfferUndo();

  const editSets = (change: (sets: SetLog[]) => SetLog[]) => edit((session) => withSets(session, change(session.sets)));
  const editLinked = (change: (linked: string[]) => string[]) => edit((session) => ({ ...session, linked: only(change(session.linked ?? [])) }));
  const editSet = (i: number, change: (set: SetLog) => SetLog) => editSets((sets) => sets.map((set, j) => (i === j ? change(set) : set)));
  const add = (exerciseId: string) =>
    editSets((sets) => (sets.some((set) => set.exerciseId === exerciseId) ? addSet(sets, exerciseId) : [...sets, ...planExercise(sessions, exerciseId, session.date)]));
  const done = session.sets.filter((set) => set.done).length;

  return (
    <section aria-label="Workout" className="flex flex-col gap-4">
      {session.sets.length > 0 ? (
        <div>
          <TextInput value={session.name} onCommit={(name) => edit((session) => ({ ...session, name }))} aria-label="Name" className={`${box} w-full border-line text-lg`} />
          <p className="mt-1 px-1 text-sm text-muted">
            {done} of {session.sets.length} {session.sets.length === 1 ? "set" : "sets"} done
          </p>
        </div>
      ) : (
        <p className="rounded-2xl border border-line bg-surface px-4 py-3 text-sm text-muted">Nothing logged. Add a template or an exercise.</p>
      )}

      {supersets(session.sets, session.linked).map((block, b) => (
        <section key={block[0].exerciseId} className={`rounded-2xl border bg-surface ${block.length > 1 ? "border-accent/60" : "border-line"}`}>
          {block.length > 1 && <p className="px-4 pt-3 text-xs font-medium tracking-wide text-accent uppercase">Superset · no rest between</p>}
          {block.map(({ exerciseId, at }, g) => {
            // The session's first exercise has nothing above it to link to.
            const first = b === 0 && g === 0;
            const linked = g > 0;
            return (
              <div key={exerciseId} className={linked ? "border-t border-line" : ""}>
                <ExerciseSets
                  session={session}
                  sessions={sessions}
                  exercise={exercises.get(exerciseId)}
                  at={at}
                  linked={first ? undefined : linked}
                  onToggleLink={() => editLinked((ids) => (linked ? ids.filter((id) => id !== exerciseId) : [...ids, exerciseId]))}
                  onEditSet={editSet}
                  onRemoveSet={async (i) => {
                    let before = session;
                    const removed = await edit((session) => {
                      before = session;
                      return withSets(session, session.sets.filter((_, j) => j !== i));
                    });
                    if (!removed) return;
                    offerUndo(`Removed a ${exercises.get(exerciseId)?.name ?? "deleted exercise"} set`, (state) => {
                      const now = state.sessions.get(before.id) ?? { ...before, sets: [], linked: undefined };
                      return [{ type: "session.upsert", session: restoreSet(now, before, i) }];
                    });
                  }}
                  onAddSet={() => editSets((sets) => addSet(sets, exerciseId))}
                  onAddDrop={() => editSets((sets) => addSet(sets, exerciseId, true))}
                />
              </div>
            );
          })}
        </section>
      ))}

      <button onClick={() => setPicking(true)} className="min-h-11 rounded-2xl border border-line bg-surface px-4 py-2.5 text-left text-accent">
        + Add exercise
      </button>
      {picking && (
        <ExercisePicker
          exercises={exercises}
          onPick={(id) => {
            add(id);
            setPicking(false);
          }}
          onClose={() => setPicking(false)}
        />
      )}

      <textarea
        {...note}
        placeholder="Note"
        className={`${box} w-full border-line text-sm`}
      />

      {onDelete && (
        <button onClick={onDelete} className="mx-auto min-h-11 px-4 text-sm text-bad">
          Clear this day's workout
        </button>
      )}
    </section>
  );
}

type SetsProps = {
  session: Session;
  sessions: Session[];
  exercise?: Exercise;
  /** Where its sets are in the session. */
  at: number[];
  /** In a superset with the exercise above; undefined for the first, which has none above. */
  linked?: boolean;
  onToggleLink: () => void;
  onEditSet: (i: number, change: (set: SetLog) => SetLog) => void;
  onRemoveSet: (i: number) => void;
  onAddSet: () => void;
  onAddDrop: () => void;
};

/** One exercise's sets, with what it was last time. */
function ExerciseSets({ session, sessions, exercise, at, linked, onToggleLink, onEditSet, onRemoveSet, onAddSet, onAddDrop }: SetsProps) {
  const label = exercise?.name ?? "deleted exercise";
  const last = exercise ? lastSets(sessions, exercise.id, session.date) : [];
  const best = exercise && bestSet(sessions, exercise.id);
  // Whether the set was done as its tick was pressed. Leaving a field just typed in ticks its
  // set before the click lands, and that click should leave it ticked.
  const pressed = useRef<boolean>(undefined);
  const toggle = (i: number) => {
    const was = pressed.current ?? session.sets[i].done;
    pressed.current = undefined;
    onEditSet(i, (set) => ({ ...set, done: !was }));
  };
  return (
    <>
      <div className="px-4 pt-3 pb-1">
        <div className="flex items-center gap-2">
          <h3 className={`min-w-0 flex-1 break-words font-medium ${exercise ? "" : "text-muted"}`}>{label}</h3>
          {linked !== undefined && <LinkToggle linked={linked} label={label} onToggle={onToggleLink} />}
        </div>
        {last.length > 0 && <p className="text-xs text-muted">last time {summarize(last)}</p>}
        {exercise && <ExerciseDetails exercise={exercise} />}
      </div>
      <ul className="flow">
        {at.map((i, n) => {
          const set = session.sets[i];
          // Drop sets aren't counted: "set 3" stays set 3 with a drop after it.
          const number = at.slice(0, n + 1).filter((j) => !session.sets[j].drop).length;
          const name = set.drop ? `${label} drop set` : `${label} set ${number}`;
          return (
            <li key={i} className="flex items-center gap-2 py-1.5 pr-4 pl-4">
              <span className={`w-7 shrink-0 text-xs ${set.drop ? "font-medium text-accent" : "text-muted"}`}>
                {set.drop ? "drop" : number}
              </span>
              <Tick done={set.done} onPointerDown={() => { pressed.current = set.done; }} onClick={() => toggle(i)} label={`${set.done ? "Unmark" : "Mark"} ${name} done`} className="size-6" />
              <div className="ml-1 flex min-w-0 flex-1 flex-wrap items-baseline gap-x-3 gap-y-1">
                <AmountFields amount={set} best={best} onChange={(amount) => onEditSet(i, (newest) => logAmount(newest, amount))} label={name} />
              </div>
              <Remove label={name} onClick={() => onRemoveSet(i)} />
            </li>
          );
        })}
      </ul>
      <div className="flex gap-4 px-4 pt-1 pb-3 text-sm text-accent">
        <button onClick={onAddSet}>+ Set</button>
        <button onClick={onAddDrop}>+ Drop</button>
      </div>
    </>
  );
}

/** An empty list is left out of the session. */
const only = (ids: string[]) => (ids.length ? ids : undefined);

/** The session with these sets; an exercise taken out of it leaves its superset too. */
function withSets(session: Session, sets: SetLog[]): Session {
  const linked = (session.linked ?? []).filter((id) => sets.some((set) => set.exerciseId === id));
  return { ...session, sets, linked: only(linked) };
}
