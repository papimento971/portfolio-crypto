// engines.test.js
// Tests automatiques des calculs. Lancer avec : node --test src/engines
import test from "node:test";
import assert from "node:assert/strict";

import {
  positionValue,
  positionCost,
  unrealizedProfit,
  performancePercent,
  positionAfterPurchase,
  positionAfterSale,
  realizedGain,
  saleProceeds,
} from "./portfolioMath.js";
import { computeAllocation } from "./allocation.js";

function assertClose(actual, expected, tolerance = 0.01) {
  assert.ok(
    Math.abs(actual - expected) <= tolerance,
    `attendu ${expected}, obtenu ${actual}`
  );
}

test("PRU après un deuxième achat (moyenne pondérée)", () => {
  const result = positionAfterPurchase({
    quantityBefore: 10,
    averagePriceBefore: 100,
    quantity: 10,
    unitPrice: 200,
  });
  assert.equal(result.quantityAfter, 20);
  assert.equal(result.averagePriceAfter, 150);
});

test("PRU d'un premier achat = prix d'achat", () => {
  const result = positionAfterPurchase({
    quantityBefore: 0,
    averagePriceBefore: 0,
    quantity: 4,
    unitPrice: 25,
  });
  assert.equal(result.quantityAfter, 4);
  assert.equal(result.averagePriceAfter, 25);
});

test("Vente partielle : le PRU ne change pas", () => {
  const result = positionAfterSale({
    quantityBefore: 10,
    averagePriceBefore: 100,
    quantity: 4,
  });
  assert.equal(result.quantityAfter, 6);
  assert.equal(result.averagePriceAfter, 100);
  assert.equal(result.isClosed, false);
});

test("Vente totale : la position est clôturée", () => {
  const result = positionAfterSale({
    quantityBefore: 10,
    averagePriceBefore: 100,
    quantity: 10,
  });
  assert.equal(result.quantityAfter, 0);
  assert.equal(result.averagePriceAfter, 0);
  assert.equal(result.isClosed, true);
});

test("Vente quasi totale (reste d'arrondi) : position clôturée", () => {
  const result = positionAfterSale({
    quantityBefore: 0.3,
    averagePriceBefore: 50,
    quantity: 0.1 + 0.2,
  });
  assert.equal(result.isClosed, true);
});

test("Gain réalisé", () => {
  assert.equal(
    realizedGain({ salePrice: 150, averagePriceBefore: 100, quantity: 5 }),
    250
  );
  assert.equal(
    realizedGain({ salePrice: 80, averagePriceBefore: 100, quantity: 5 }),
    -100
  );
});

test("Montant encaissé par une vente", () => {
  assert.equal(saleProceeds({ salePrice: 150, quantity: 5 }), 750);
});

test("Carte ONDO : valeur, investi, résultat, performance", () => {
  const quantity = 12545.568;
  const cost = positionCost(quantity, 0.3757);
  const value = positionValue(quantity, 0.2231);
  const profit = unrealizedProfit(value, cost);

  // Le PRU affiché (0,3757) est arrondi à 4 décimales : on accepte donc
  // un écart de quelques dixièmes de dollar avec les montants affichés.
  assertClose(cost, 4713.2, 0.5);
  assertClose(value, 2798.63, 0.5);
  assertClose(profit, -1914.58, 0.7);
  assertClose(performancePercent(profit, cost), -40.62, 0.05);
});

test("Performance = 0 quand rien n'est investi", () => {
  assert.equal(performancePercent(100, 0), 0);
});

test("Répartition : le total fait toujours 100 %", () => {
  const allocation = computeAllocation([
    { id: "btc", value: 3330 },
    { id: "eth", value: 2830 },
    { id: "ondo", value: 1050 },
    { id: "link", value: 780 },
    { id: "wpeaq", value: 0.5 },
  ]);
  assert.equal(allocation.isConsistent, true);
  assertClose(allocation.percentageSum, 100, 0.000001);
  assert.equal(allocation.rows[0].id, "btc");
});

test("Répartition : lignes vides ou invalides ignorées", () => {
  const allocation = computeAllocation([
    { id: "a", value: 100 },
    { id: "b", value: 0 },
    { id: "c", value: "pas un nombre" },
    { id: "d", value: -5 },
  ]);
  assert.equal(allocation.rows.length, 1);
  assertClose(allocation.rows[0].percentage, 100, 0.000001);
});

test("Répartition : portefeuille vide", () => {
  const allocation = computeAllocation([]);
  assert.equal(allocation.rows.length, 0);
  assert.equal(allocation.isConsistent, true);
});
