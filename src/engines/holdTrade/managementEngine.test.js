import { test } from "node:test";
import assert from "node:assert/strict";
import { buildManagementPlan } from "./managementEngine.js";

const LINK = { quantity: 393.2124, averagePrice: 8.924, currentPrice: 7.49 };
const levels = {
  buyLevels: [{ price: 6.85 }, { price: 6.2 }, { price: 5.528 }],
  sellLevels: [{ price: 8.06 }, { price: 8.66 }, { price: 9.37 }],
  majorLevels: { above: [{ price: 26.0 }, { price: 36.5 }], below: [{ price: 4.9 }] },
};

test("Conserver : 10/20/30 % vers +200/+250/+300 %", () => {
  const plan = buildManagementPlan({ mode: "hold", ...LINK, levels });
  assert.equal(plan.sells.length, 3);
  assert.deepEqual(plan.sells.map((s) => s.sharePercent), [10, 20, 30]);
  assert.equal(plan.sells[0].price, 26.0); // calé sur la vraie résistance
  assert.ok(Math.abs(plan.sells[1].price - 8.924 * 3.5) < 1e-9); // pas de résistance proche
  assert.equal(plan.sells[2].price, 36.5);
  assert.ok(Math.abs(plan.sells[0].tokens - 39.32124) < 1e-6);
});

test("Conserver : 3 rechargements +10/+15/+20 % sous le prix", () => {
  const plan = buildManagementPlan({ mode: "hold", ...LINK, levels });
  assert.deepEqual(plan.reloads.map((r) => r.price), [6.85, 6.2, 5.528]);
  assert.deepEqual(plan.reloads.map((r) => r.sharePercent), [10, 15, 20]);
  assert.ok(plan.reloads.every((r) => r.price < LINK.currentPrice));
});

test("Trader : tout vendu 40/30/30 % entre +25 et +50 %", () => {
  const plan = buildManagementPlan({ mode: "trade", ...LINK, levels });
  const total = plan.sells.reduce((s, x) => s + x.sharePercent, 0);
  assert.equal(total, 100);
  assert.ok(plan.sells[0].price >= 8.924 * 1.1);
  assert.ok(Math.abs(plan.sells[2].price - 8.924 * 1.5) < 1e-9);
  assert.equal(plan.reloads.length, 1);
  assert.equal(plan.reloads[0].price, 6.2);
  assert.equal(plan.reloads[0].sharePercent, 15);
});

test("Jamais de vente sous +10 % du prix moyen", () => {
  const plan = buildManagementPlan({
    mode: "trade",
    quantity: 100,
    averagePrice: 1,
    currentPrice: 0.9,
    levels: { sellLevels: [{ price: 1.05 }], buyLevels: [], majorLevels: {} },
  });
  assert.ok(plan.sells.every((s) => s.price >= 1.1));
});

test("Ventes toujours croissantes", () => {
  const plan = buildManagementPlan({ mode: "hold", ...LINK, levels });
  for (let i = 1; i < plan.sells.length; i += 1) {
    assert.ok(plan.sells[i].price > plan.sells[i - 1].price);
  }
});

test("Données manquantes : plan vide, pas de plantage", () => {
  const plan = buildManagementPlan({ mode: "hold", quantity: 0, averagePrice: 0, currentPrice: 0 });
  assert.deepEqual(plan.sells, []);
  assert.deepEqual(plan.reloads, []);
});
