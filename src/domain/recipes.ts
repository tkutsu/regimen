import { allFoods, countsOf, recipeAsFood, recipeValues } from "./nutrition";
import { newId, type State } from "./state";
import type { Change, Food, Recipe } from "./types";

/** An archived copy holding the recipe's values as they are now, so later edits leave its days alone. */
const freeze = (recipe: Recipe, foods: Map<string, Food>): Recipe => ({
  ...recipe,
  ingredients: [],
  values: recipeValues(recipe, foods),
  archived: true,
});

/**
 * Saves an edited recipe without changing days before today or recipes made with it. Once what it
 * counts by changes and it was eaten before today or goes into another recipe, the saved version
 * stays frozen under its id for those, and the edit takes a new id that today's and later entries
 * and the staples follow.
 * `added` are reference foods picked as ingredients, and `id` is what the new version is saved under.
 */
export function saveRecipe(state: State, edited: Recipe, added: Food[], today: string, id = newId()): Change[] {
  const foods = new Map([...allFoods(state), ...added.map((food): [string, Food] => [food.id, food])]);
  const saved = state.recipes.get(edited.id);
  // The editor doesn't show the star, so an unstarred recipe stays unstarred.
  const fav = saved?.fav;
  const recipe = fav === false ? { ...edited, fav } : edited;
  const changes: Change[] = added.map((food) => ({ type: "food.upsert", food }));

  const eatenBefore = [...state.entries.values()].some((entry) => entry.foodId === edited.id && entry.date < today);
  const counts = (version: Recipe) => JSON.stringify(countsOf(recipeAsFood(version, foods)));
  if (!saved || !(eatenBefore || inRecipe(state, edited.id)) || counts(saved) === counts(recipe)) return [...changes, { type: "recipe.upsert", recipe }];

  changes.push({ type: "recipe.upsert", recipe: { ...freeze(saved, foods), replacedBy: id } }, { type: "recipe.upsert", recipe: { ...recipe, id } });
  for (const entry of state.entries.values()) {
    if (entry.foodId === edited.id && entry.date >= today) changes.push({ type: "entry.upsert", entry: { ...entry, foodId: id } });
  }
  const { staples } = state.settings;
  if (staples.some((staple) => staple.foodId === edited.id)) {
    changes.push({ type: "settings", settings: { staples: staples.map((staple) => (staple.foodId === edited.id ? { ...staple, foodId: id } : staple)) } });
  }
  return changes;
}

/**
 * What a food eaten on an earlier day is planned as now: an edited recipe's newest version.
 * Versions frozen before `replacedBy` existed don't know their edit, so they stay as they are.
 */
export function currentVersion(state: State, foodId: string): string {
  const seen = new Set<string>();
  let id = foodId;
  while (!seen.has(id)) {
    seen.add(id);
    const next = state.recipes.get(id)?.replacedBy;
    if (!next || !state.recipes.has(next)) break;
    id = next;
  }
  return id;
}

/** Removes an unused recipe; a used one leaves a placeholder with its values frozen. */
export function deleteRecipe(state: State, recipeId: string): Change[] {
  const recipe = state.recipes.get(recipeId);
  if (!recipe) return [];
  const used = inRecipe(state, recipeId) || [...state.entries.values(), ...state.settings.staples].some(({ foodId }) => foodId === recipeId);
  if (!used) return [{ type: "recipe.delete", recipeId }];
  return [{ type: "recipe.upsert", recipe: { ...freeze(recipe, allFoods(state)), deleted: true } }];
}

const inRecipe = (state: State, recipeId: string) =>
  [...state.recipes.values()].some((recipe) => recipe.ingredients.some(({ foodId }) => foodId === recipeId));

/** Recipes that can't go into this one, as they'd loop back to it: itself and those made with it. */
export function madeWith(recipes: Map<string, Recipe>, recipeId: string): Set<string> {
  const found = new Set([recipeId]);
  for (let grew = true; grew; ) {
    grew = false;
    for (const recipe of recipes.values()) {
      if (found.has(recipe.id) || !recipe.ingredients.some(({ foodId }) => found.has(foodId))) continue;
      found.add(recipe.id);
      grew = true;
    }
  }
  return found;
}
