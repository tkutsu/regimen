import { describe, expect, it } from "vitest";
import { intake } from "./day";
import { basisInUse, saveFood } from "./foodSave";
import { applyEvents, fold, stamp, type State } from "./state";
import type { Change, Food, Recipe } from "./types";

const oats: Food = { id: "oats", name: "Oats", basis: "100g", group: "", fav: false, note: "", kcal: 400, prot: 10, sugar: 1 };
const milk: Food = { ...oats, id: "milk", name: "Milk", kcal: 50 };
const porridge: Recipe = { id: "porridge", name: "Porridge", basis: "item", items: 1, ingredients: [{ foodId: oats.id, amount: 50 }], totalG: 0, containerG: 0 };
const today = "2026-11-07";
const yesterday = "2026-11-06";
const setup: Change[] = [
  { type: "food.upsert", food: oats },
  { type: "food.upsert", food: milk },
  { type: "recipe.upsert", recipe: porridge },
  { type: "entry.upsert", entry: { id: "oats-past", date: yesterday, foodId: oats.id, amount: 100, done: true } },
  { type: "entry.upsert", entry: { id: "porridge-past", date: yesterday, foodId: porridge.id, amount: 1, done: true } },
  { type: "entry.upsert", entry: { id: "milk-past", date: yesterday, foodId: milk.id, amount: 100, done: true } },
  { type: "entry.upsert", entry: { id: "oats-now", date: today, foodId: oats.id, amount: 100, done: false } },
];
const state = fold(setup.map((change) => stamp(change, "desktop")));
const save = (from: State, food: Food) => applyEvents(from, saveFood(from, food, today).map((change) => stamp(change, "desktop")));

describe("saving a food", () => {
  it("keeps days before today, directly and through recipes, while today follows the edit", () => {
    const next = save(state, { ...oats, kcal: 300, sugar: undefined });
    expect(intake(next, yesterday)).toEqual(intake(state, yesterday));
    expect(intake(next, today).kcal).toBe(300);
    expect(intake(next, today).incomplete).toContain("sugar");
    expect(next.entries.get("milk-past")?.frozen).toBeUndefined();
  });

  it("keeps the first values through later edits and a change of basis", () => {
    const twice = save(save(state, { ...oats, kcal: 300 }), { ...oats, kcal: 200, basis: "item" });
    expect(intake(twice, yesterday)).toEqual(intake(state, yesterday));
    expect(twice.entries.get("oats-past")?.frozen).toEqual({ basis: "100g", kcal: 400, prot: 10, sugar: 1 });
  });

  it("writes only the food when nothing it counts by changed", () => {
    const renamed = { ...oats, name: "Rolled oats", fav: true };
    expect(saveFood(state, renamed, today)).toEqual([{ type: "food.upsert", food: renamed }]);
  });
});

describe("basisInUse", () => {
  it("holds for amounts from today on, recipes and staples, not for earlier days", () => {
    expect(basisInUse(state, oats.id, today)).toBe(true);
    expect(basisInUse(state, milk.id, today)).toBe(false);
    expect(basisInUse(state, oats.id, "2026-11-08")).toBe(true); // in the porridge
    const planned = applyEvents(state, [stamp({ type: "settings", settings: { staples: [{ id: "s", foodId: milk.id, amount: 200, from: today }] } }, "desktop")]);
    expect(basisInUse(planned, milk.id, today)).toBe(true);
  });

  it("lets a recipe inside another change, as its old version stays there", () => {
    const nested = applyEvents(state, [stamp({ type: "recipe.upsert", recipe: { ...porridge, id: "bowl", ingredients: [{ foodId: porridge.id, amount: 1 }] } }, "desktop")]);
    expect(basisInUse(nested, porridge.id, today)).toBe(false);
  });
});
