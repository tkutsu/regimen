import { describe, expect, it } from "vitest";
import { intake, missingStaples } from "./day";
import { allFoods, pickableFoods } from "./nutrition";
import { currentVersion, deleteRecipe, madeWith, saveRecipe } from "./recipes";
import { applyEvents, fold, stamp, type State } from "./state";
import type { Change, Food, Recipe } from "./types";

const oats: Food = { id: "oats", name: "Oats", basis: "100g", group: "", fav: false, note: "", kcal: 400, prot: 10, sugar: 1 };
const porridge: Recipe = { id: "porridge", name: "Porridge", basis: "item", items: 1, ingredients: [{ foodId: oats.id, amount: 50 }], totalG: 0, containerG: 0, fav: false };
const today = "2026-11-07";
const setup: Change[] = [
  { type: "food.upsert", food: oats },
  { type: "recipe.upsert", recipe: porridge },
  { type: "entry.upsert", entry: { id: "past", date: "2026-11-06", foodId: porridge.id, amount: 1, done: true } },
  { type: "entry.upsert", entry: { id: "now", date: today, foodId: porridge.id, amount: 1, done: false } },
  { type: "settings", settings: { staples: [{ id: "s", foodId: porridge.id, amount: 1, from: "2026-11-01" }] } },
];
const state = fold(setup.map((change) => stamp(change, "desktop")));
const apply = (from: State, changes: Change[]) => applyEvents(from, changes.map((change) => stamp(change, "desktop")));
const more: Recipe = { ...porridge, ingredients: [{ foodId: oats.id, amount: 100 }] };

describe("saving a recipe", () => {
  it("points the frozen version to each later edit, so a past day planned again plans the newest", () => {
    const once = apply(state, saveRecipe(state, more, [], today));
    const edited = [...once.recipes.values()].find((recipe) => !recipe.archived)!;
    const twice = apply(once, saveRecipe(once, { ...edited, ingredients: [{ foodId: oats.id, amount: 150 }] }, [], "2026-11-08"));
    const newest = [...twice.recipes.values()].find((recipe) => !recipe.archived)!;
    expect(currentVersion(twice, porridge.id)).toBe(newest.id);
    expect(currentVersion(twice, oats.id)).toBe(oats.id);
  });

  it("keeps days before today as they were, while today, staples and the list follow the edit", () => {
    const next = apply(state, saveRecipe(state, more, [], today));
    expect(intake(next, "2026-11-06").kcal).toBe(200);
    expect(intake(next, today).kcal).toBe(400);
    expect(next.recipes.get(porridge.id)).toMatchObject({ archived: true, ingredients: [], values: { kcal: 200 } });

    const current = [...next.recipes.values()].filter((recipe) => !recipe.archived);
    expect(current).toEqual([{ ...more, id: current[0].id }]);
    expect(next.entries.get("now")?.foodId).toBe(current[0].id);
    expect(next.entries.get("past")?.foodId).toBe(porridge.id);
    expect(missingStaples(next, "2026-11-08").map((entry) => entry.foodId)).toEqual([current[0].id]);
    expect(pickableFoods(next).has(porridge.id)).toBe(false);
  });

  it("keeps days before today when a handwritten recipe only changes basis", () => {
    const written: Recipe = { ...porridge, basis: "100g", ingredients: [], values: { kcal: 200 } };
    const before = apply(state, [{ type: "recipe.upsert", recipe: written }]);
    const next = apply(before, saveRecipe(before, { ...written, basis: "item" }, [], today));
    expect(intake(next, "2026-11-06").kcal).toBe(2);
    expect(intake(next, today).kcal).toBe(200);
  });

  it("keeps the frozen days when an older log removed an ingredient outright", () => {
    const edited = apply(state, saveRecipe(state, more, [], today));
    const next = apply(edited, [{ type: "food.delete", foodId: oats.id }]);
    expect(intake(next, "2026-11-06").kcal).toBe(200);
  });

  it("edits in place when nothing before today used it, or only the name or keywords changed", () => {
    const fresh = apply(state, [{ type: "entry.delete", entryId: "past" }]);
    expect(saveRecipe(fresh, more, [], today)).toEqual([{ type: "recipe.upsert", recipe: more }]);
    const renamed = { ...porridge, name: "Oat porridge" };
    expect(saveRecipe(state, renamed, [], today)).toEqual([{ type: "recipe.upsert", recipe: renamed }]);
    const tagged = { ...porridge, keywords: ["βρώμη"] };
    expect(saveRecipe(state, tagged, [], today)).toEqual([{ type: "recipe.upsert", recipe: tagged }]);
  });
});

describe("a recipe inside another", () => {
  // Two portions of porridge (200 kcal each) and nothing else, per item.
  const breakfast: Recipe = { id: "breakfast", name: "Breakfast", basis: "item", items: 1, ingredients: [{ foodId: porridge.id, amount: 2 }], totalG: 0, containerG: 0 };
  const fresh = apply(state, [{ type: "entry.delete", entryId: "past" }, { type: "recipe.upsert", recipe: breakfast }]);

  it("counts by the inner recipe's values", () => {
    expect(allFoods(fresh).get(breakfast.id)?.kcal).toBe(400);
  });

  it("keeps the version it was made with when the inner recipe's values change", () => {
    const next = apply(fresh, saveRecipe(fresh, more, [], today));
    expect(next.recipes.get(porridge.id)).toMatchObject({ archived: true, values: { kcal: 200 } });
    expect(allFoods(next).get(breakfast.id)?.kcal).toBe(400);
  });

  it("leaves a frozen placeholder when the inner recipe is deleted", () => {
    const next = apply(fresh, deleteRecipe(fresh, porridge.id));
    expect(allFoods(next).get(breakfast.id)?.kcal).toBe(400);
  });

  it("can't take a recipe that already contains it", () => {
    expect(madeWith(fresh.recipes, porridge.id)).toEqual(new Set([porridge.id, breakfast.id]));
    expect(madeWith(fresh.recipes, breakfast.id)).toEqual(new Set([breakfast.id]));
  });
});
