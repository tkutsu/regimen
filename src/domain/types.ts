export type Phase = "bulk" | "maintain" | "cut";

export type Nutrients = {
  kcal: number;
  prot: number;
  fiber: number;
  satFat: number;
  unsatFat: number;
  salt: number;
  sugar: number;
};

/** Another state of the same food, e.g. raw pasta is the boiled values × 2.4. */
export type Variant = { name: string; factor: number };

/** Only kcal is always known; a missing nutrient means the source had no value for it. */
export type Values = Pick<Nutrients, "kcal"> & Partial<Nutrients>;

/** Nutrients are per 100 g, or per item when basis is "item". */
export type Food = Values & {
  id: string;
  name: string;
  /** Alternate names and search terms, including translations. */
  keywords?: string[];
  basis: "100g" | "item";
  group: string;
  fav: boolean;
  note: string;
  variants?: Variant[];
  /** Deleted from the food list and pickers, kept for existing uses. */
  archived?: boolean;
};

/**
 * amount is grams, or a count for "item" foods. Planned entries have done = false.
 * A variant's factor is copied in, so later edits to the food leave history alone.
 */
export type Entry = {
  id: string;
  date: string;
  foodId: string;
  amount: number;
  done: boolean;
  variant?: string;
  factor?: number;
  /** The staple this entry was planned from. */
  staple?: string;
  /** Its place in the day's list once dragged; entries without one come after, oldest first. */
  order?: number;
  /** Per-unit values the entry keeps after its food changed on a later day. */
  frozen?: Frozen;
};

export type Frozen = Values & Pick<Food, "basis">;

export type Container = { id: string; name: string; grams: number };

/** A food planned on every day from `from` on; a day it's removed from stays without it. */
export type Staple = { id: string; foodId: string; amount: number; variant?: string; factor?: number; from: string };

/** Nutrients with a settable range; kcal follows the phase instead. */
export type Limited = Exclude<keyof Nutrients, "kcal">;

/**
 * Either bound may be left out. Units: protein g per kg of trend weight, fiber and salt g,
 * fats and sugar % of kcal.
 */
export type Range = { min?: number; max?: number };

export type Theme = "system" | "light" | "dark";

export type Day = {
  date: string;
  phase: Phase;
  steps: number;
  extraKcal: number;
  /** Signed allowance carried into this date; changes the target, not calories burned. */
  rolloverKcal?: number;
  /** kcal offset from TDEE for this day; falls back to the phase's offset. */
  offset?: number;
};

export type Recipe = {
  id: string;
  name: string;
  /** Alternate names and search terms, including translations. */
  keywords?: string[];
  /** Omitted in older recipes, which use per-100g values. */
  basis?: Food["basis"];
  /** Items made by the batch, for ingredient-based per-item recipes. */
  items?: number;
  /** Variant names and factors are copied in when selected. */
  ingredients: { foodId: string; amount: number; variant?: string; factor?: number }[];
  /** Weighed pot including the container; the difference is the cooked food. */
  totalG: number;
  containerG: number;
  /** Values in the selected basis, used while the recipe has no ingredients. */
  values?: Values;
  note?: string;
  /** A frozen old version: kept for the days that ate it, left out of the picker. */
  archived?: boolean;
  /** On a frozen old version, the recipe its edit was saved as. */
  replacedBy?: string;
  /** Deleted while in use: an archived placeholder holding the recipe's last values. */
  deleted?: true;
  /** Recipes are favourites unless unstarred. */
  fav?: false;
};

export type Settings = {
  tdee: number;
  /** Personal notes shown at the end of the weight tab. */
  weightNotes?: string;
  phaseOffsets: Record<Phase, number>;
  kcalPer1kSteps: number;
  /** Days after a phase starts that real maintenance leaves out, while water and glycogen still move the scale. */
  settleDays: number;
  /** Energy in a kg gained or lost, which real maintenance reads weight change at. */
  kcalPerKg: number;
  limits: Record<Limited, Range>;
  /** Count only free sugars toward the sugar limit, leaving out those in fruit, vegetables and milk. */
  freeSugarsOnly?: boolean;
  containers: Container[];
  staples: Staple[];
  theme: Theme;
};

/** Every exercise counts reps; `measure` is still written because older builds read it. */
export type Exercise = {
  id: string;
  name: string;
  measure: "reps";
  /** Omitted until the exercise has been classified. */
  kind?: "compound" | "isolation";
  /** The bundled library entry this exercise was copied from, retained after renaming. */
  libraryId?: string;
  /** Share of (the session day's bodyweight + 3 kg) added to load for volume; omitted = 0%. */
  bodyweightPct?: number;
  /** One side at a time with the logged kg per side, so volume counts that kg twice. */
  unilateral?: boolean;
  /** Primary muscles (names from `muscles`), each counting every set; omitted until picked, so a library copy follows its entry. */
  muscles?: string[];
  /** Secondary muscles and the percentage of each set they count. */
  secondary?: Record<string, number>;
  /** Hardest where the muscle is stretched (lengthened bias), e.g. RDLs or overhead extensions. */
  lengthened?: boolean;
};

/** What one set records: reps and added kg; bodyweight's contribution is set on the exercise. */
export type Amount = { reps?: number; kg?: number };

/**
 * One planned line of a workout: 3 sets of 8. Weight isn't planned, only logged on the day. A
 * linked line is in a superset with the line above: the two are done back to back, with no rest
 * between. A line with drops has that many drop sets after its last set, each lighter than the
 * one before and straight after it.
 */
export type Target = {
  exerciseId: string;
  sets: number;
  reps?: number;
  linked?: true;
  drops?: number;
  /** One drop, as saved before there could be more. */
  drop?: true;
};

/** A template: its exercises can be added to any day's workout. */
export type Workout = { id: string; name: string; targets: Target[]; note?: string };

/** A set starts empty, and is done once it has reps or kg. A drop set follows the set before it with no rest. */
export type SetLog = Amount & { exerciseId: string; done: boolean; drop?: true };

/**
 * The workout of one day, one per date, open until the day is over. A template's sets and name
 * are copied in when it's added, so editing or deleting the template later leaves it alone.
 */
export type Session = {
  id: string;
  date: string;
  workoutId?: string;
  name: string;
  /** In order; an exercise's sets are shown together, where its first one is. */
  sets: SetLog[];
  /** Exercises in a superset with the exercise shown above them, as their workout lines were. */
  linked?: string[];
  /** Written by older builds, which finished a session by hand. */
  finished?: boolean;
  note?: string;
};

/** A settings change: the fields it sets, and of limits only the nutrients it sets. */
export type SettingsPatch = Partial<Omit<Settings, "limits">> & { limits?: Partial<Settings["limits"]> };

type Meta = { id: string; t: string; dev: string };

export type Event = Meta &
  (
    | { type: "food.upsert"; food: Food }
    | { type: "food.delete"; foodId: string }
    /**
     * `ifMissing` marks a staple planned on opening a day: it only fills a gap, so a device
     * that plans the day before the other's edits to it arrive can't undo them.
     */
    | { type: "entry.upsert"; entry: Entry; ifMissing?: true }
    | { type: "entry.delete"; entryId: string }
    | { type: "day.upsert"; day: Day }
    /** 0 kg takes the day's weigh-in out; older builds would throw on a new event type for it. */
    | { type: "weight"; date: string; kg: number }
    | { type: "recipe.upsert"; recipe: Recipe }
    | { type: "recipe.delete"; recipeId: string }
    | { type: "settings"; settings: SettingsPatch }
    | { type: "exercise.upsert"; exercise: Exercise }
    | { type: "exercise.delete"; exerciseId: string }
    | { type: "workout.upsert"; workout: Workout }
    | { type: "workout.delete"; workoutId: string }
    | { type: "session.upsert"; session: Session }
    | { type: "session.delete"; sessionId: string }
  );

/** An event before it is stamped with id, time and device. */
export type Change = Event extends infer E ? (E extends Event ? Omit<E, keyof Meta> : never) : never;
