import { allFoods, countsOf } from "./nutrition";
import type { State } from "./state";
import type { Change, Food } from "./types";

/**
 * Whether amounts written for the food still count from today on: 150 g would turn into 150 items
 * if its basis changed. Earlier days are frozen, and so is a recipe's old version inside another.
 */
export function basisInUse(state: State, foodId: string, today: string): boolean {
  const planned = [...[...state.entries.values()].filter((entry) => entry.date >= today), ...state.settings.staples];
  const ingredients = state.recipes.has(foodId) ? [] : [...state.recipes.values()].flatMap((recipe) => recipe.ingredients);
  return [...planned, ...ingredients].some((use) => use.foodId === foodId);
}

/**
 * Saves a food without changing days before today: an entry there that would count
 * differently, directly or through a recipe, keeps the values it counted by.
 */
export function saveFood(state: State, food: Food, today: string): Change[] {
  const before = allFoods(state);
  const after = allFoods({ ...state, foods: new Map(state.foods).set(food.id, food) });
  const changes: Change[] = [];
  for (const entry of state.entries.values()) {
    const was = before.get(entry.foodId);
    const now = after.get(entry.foodId);
    if (entry.date >= today || entry.frozen || !was || !now) continue;
    const counts = countsOf(was);
    if (JSON.stringify(counts) !== JSON.stringify(countsOf(now))) changes.push({ type: "entry.upsert", entry: { ...entry, frozen: counts } });
  }
  return [...changes, { type: "food.upsert", food }];
}
