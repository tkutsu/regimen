import { useMemo, useState } from "react";
import { localDate } from "../domain/day";
import { deleteFood } from "../domain/foodDeletion";
import { basisInUse, saveFood } from "../domain/foodSave";
import { allFoods, isYours, pickableFoods, toggleFav, unknownNutrients } from "../domain/nutrition";
import { deleteRecipe, madeWith, saveRecipe } from "../domain/recipes";
import { recentFoodIds, searchFoods } from "../domain/search";
import { newId, type State } from "../domain/state";
import type { Food, Recipe } from "../domain/types";
import { genericIds, unsavedReference, useReference } from "../reference";
import type { Commit } from "../store";
import { FoodEditor } from "./FoodEditor";
import { SearchInput, Star } from "./fields";
import { RecipeEditor } from "./RecipeEditor";

type Props = { state: State; commit: Commit };

/** Your recipes, then your foods: favourites, then by group. Searching also finds the reference foods, which become yours once saved. */
export function Foods({ state, commit }: Props) {
  const [query, setQuery] = useState("");
  const [onlyUnknown, setOnlyUnknown] = useState(false);
  const [editing, setEditing] = useState<Food | "new">();
  const [cooking, setCooking] = useState<Recipe>();

  const foods = useMemo(() => [...state.foods.values()].filter((food) => !food.archived), [state.foods]);
  const incomplete = useMemo(() => foods.filter((food) => unknownNutrients(food).length), [foods]);
  const groups = useMemo(() => [...new Set(foods.map((food) => food.group).filter(Boolean))].sort(), [foods]);
  const uses = useMemo(() => usage(state), [state]);
  const recent = useMemo(() => recentFoodIds(state), [state]);
  const reference = useReference();
  const unsaved = useMemo(() => unsavedReference(reference, state.foods), [reference, state.foods]);
  const sections = useMemo((): [string, Food[]][] => {
    const shown = onlyUnknown ? incomplete : foods;
    if (!query.trim()) return byGroup(shown);
    return [
      ["your foods", searchFoods(shown, query, 200, recent)],
      ["reference foods", onlyUnknown ? [] : searchFoods(unsaved, query, 40, [], genericIds)],
    ];
  }, [foods, incomplete, onlyUnknown, query, recent, unsaved]);

  const all = useMemo(() => allFoods(state), [state]);
  const recipes = useMemo(() => {
    const current = [...state.recipes.values()].filter((recipe) => !recipe.archived);
    if (!query.trim()) return current.sort((a, b) => a.name.localeCompare(b.name));
    const found = searchFoods(current.map((recipe) => all.get(recipe.id)!), query, 200, recent);
    return found.map((food) => state.recipes.get(food.id)!);
  }, [state.recipes, all, query, recent]);
  // Ingredients for the recipe being edited: anything pickable but recipes that would loop back to it.
  const ingredients = useMemo(() => {
    const choices = pickableFoods(state);
    if (cooking) for (const id of madeWith(state.recipes, cooking.id)) choices.delete(id);
    return choices;
  }, [state, cooking]);

  const star = (id: string) => commit((state) => toggleFav(state, id));
  const close = () => setEditing(undefined);
  // Fixed while a recipe is open, so saving it again after a failure writes the same new version.
  const versionId = useMemo(() => newId(), [cooking]);
  const food = editing === "new" ? undefined : editing;
  const emptyRecipe = (): Recipe => ({ id: newId(), name: "", ingredients: [], totalG: 0, containerG: 0 });

  return (
    <div className="flex flex-col gap-3 pb-24">
      <SearchInput
        value={query}
        onChange={setQuery}
        onKeyDown={(e) => {
          if (e.key !== "Enter" || e.nativeEvent.isComposing || !query.trim()) return;
          e.preventDefault();
          if (recipes[0]) setCooking(recipes[0]);
          else setEditing(sections.find(([, list]) => list.length)?.[1][0]);
        }}
        placeholder={`Search ${foods.length} foods`}
      />
      {incomplete.length > 0 && (
        <button
          onClick={() => setOnlyUnknown(!onlyUnknown)}
          aria-pressed={onlyUnknown}
          className={`self-start rounded-full border px-3 py-1 text-sm ${onlyUnknown ? "border-accent text-accent" : "border-line text-muted"}`}
        >
          {incomplete.length} with unknown values
        </button>
      )}

      {recipes.length > 0 && (
        <section>
          <h2 className="mb-1 px-1 text-xs font-medium tracking-wide text-muted uppercase">recipes</h2>
          <ul className="flow divide-y divide-line overflow-hidden rounded-2xl border border-line bg-surface">
            {recipes.map((recipe) => (
              <li key={recipe.id}>
                <FoodRow food={all.get(recipe.id)!} onPick={() => setCooking(recipe)} onToggleFav={() => star(recipe.id)} />
              </li>
            ))}
          </ul>
        </section>
      )}
      {sections.map(
        ([title, list]) =>
          list.length > 0 && (
            <section key={title}>
              <h2 className="mb-1 px-1 text-xs font-medium tracking-wide text-muted uppercase">{title}</h2>
              <ul className="divide-y divide-line overflow-hidden rounded-2xl border border-line bg-surface">
                {list.map((food) => (
                  <li key={food.id}>
                    <FoodRow food={food} onPick={() => setEditing(food)} onToggleFav={isYours(state.foods, food.id) ? () => star(food.id) : undefined} />
                  </li>
                ))}
              </ul>
            </section>
          ),
      )}
      {query.trim() && sections.every(([, list]) => !list.length) && !recipes.length && <p className="py-6 text-center text-sm text-muted">No foods match “{query.trim()}”</p>}

      <div className="page-actions fixed right-4 bottom-[calc(var(--tabs)+0.75rem)] left-4 z-[2] mx-auto grid max-w-md grid-cols-2 gap-2">
        <button onClick={() => setCooking(emptyRecipe())} className="rounded-2xl border border-line bg-surface py-3.5 font-medium shadow-lg">
          New recipe
        </button>
        <button onClick={() => setEditing("new")} className="rounded-2xl bg-accent py-3.5 font-medium text-bg shadow-lg">
          New food
        </button>
      </div>
      {editing && (
        <FoodEditor
          food={food}
          saved={!!food && isYours(state.foods, food.id)}
          groups={groups}
          uses={food ? (uses.get(food.id) ?? 0) : 0}
          basisLocked={!!food && basisInUse(state, food.id, localDate())}
          onSave={async (saved) => {
            if (await commit(...saveFood(state, saved, localDate()))) close();
          }}
          onDelete={food && isYours(state.foods, food.id) ? async () => {
            if (await commit(...deleteFood(state, food.id))) close();
          } : undefined}
          onClose={close}
        />
      )}
      {cooking && (
        <RecipeEditor
          key={cooking.id}
          recipe={cooking}
          saved={state.recipes.has(cooking.id)}
          foods={all}
          choices={ingredients}
          recentIds={recent}
          containers={state.settings.containers}
          uses={uses.get(cooking.id) ?? 0}
          basisLocked={basisInUse(state, cooking.id, localDate())}
          onSave={async (edited, added) => {
            if (await commit(...saveRecipe(state, edited, added, localDate(), versionId))) setCooking(undefined);
          }}
          onToggleFav={(food) => star(food.id)}
          onDelete={async () => {
            if (await commit(...deleteRecipe(state, cooking.id))) setCooking(undefined);
          }}
          onClose={() => setCooking(undefined)}
        />
      )}
    </div>
  );
}

function FoodRow({ food, onPick, onToggleFav }: { food: Food; onPick: () => void; onToggleFav?: () => void }) {
  const unknown = unknownNutrients(food);
  return (
    <div className="flex items-baseline">
      {onToggleFav && <Star fav={food.fav} name={food.name} onToggle={onToggleFav} className="py-2.5 pr-1.5 pl-4" />}
      <button onClick={onPick} className={`flex min-w-0 flex-1 items-baseline gap-2 py-2.5 pr-4 text-left ${onToggleFav ? "pl-1.5" : "pl-4"}`}>
        <span className="min-w-0 flex-1">
          <span className="block truncate">{food.name}</span>
        </span>
        {unknown.length > 0 && (
          <span title={`unknown: ${unknown.join(", ")}`} className="text-xs text-muted">
            ?
          </span>
        )}
        <span className="shrink-0 text-right text-sm text-muted">
          {Math.round(food.kcal)}
          <span className="text-xs">kcal /{food.basis === "item" ? "item" : "100g"}</span>
        </span>
      </button>
    </div>
  );
}

/** Favourites on their own, then the rest by group, each sorted by name. */
function byGroup(foods: Food[]): [string, Food[]][] {
  const sorted = [...foods].sort((a, b) => a.name.localeCompare(b.name));
  const groups = new Map<string, Food[]>();
  for (const food of sorted) {
    if (food.fav) continue;
    const group = food.group || "other";
    groups.set(group, [...(groups.get(group) ?? []), food]);
  }
  return [["favourites", sorted.filter((food) => food.fav)], ...[...groups].sort(([a], [b]) => a.localeCompare(b))];
}

/** How many entries, recipe ingredients and staples point at each food. */
function usage(state: State): Map<string, number> {
  const counts = new Map<string, number>();
  const count = (foodId: string) => counts.set(foodId, (counts.get(foodId) ?? 0) + 1);
  for (const entry of state.entries.values()) count(entry.foodId);
  for (const recipe of state.recipes.values()) recipe.ingredients.forEach((ingredient) => count(ingredient.foodId));
  for (const staple of state.settings.staples) count(staple.foodId);
  return counts;
}
