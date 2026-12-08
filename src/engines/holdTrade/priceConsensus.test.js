// Tests de la vérification du prix par plusieurs sources.
// Lancer avec :  node --test src/engines/holdTrade/priceConsensus.test.js
import test from "node:test";
import assert from "node:assert/strict";
import { buildPriceConsensus } from "./priceConsensus.js";

test("Deux sources d'accord : prix confirmé", () => {
  const r = buildPriceConsensus({
    candidates: [
      { source: "CoinGecko", price: 1414 },
      { source: "Binance", price: 1416 },
    ],
  });
  assert.equal(r.status, "confirmé");
  assert.equal(r.reliable, true);
  assert.equal(r.price, 1415);
});

test("Le faux prix de SpaceX est écarté quand les autres sources sont d'accord", () => {
  const r = buildPriceConsensus({
    candidates: [
      { source: "CoinGecko", price: 120.5 },
      { source: "DexScreener", price: 119.8 },
      { source: "CoinLore", price: 0.037 },
    ],
    previous: { confirmedPrice: 120 },
  });
  assert.equal(r.status, "confirmé");
  assert.ok(r.price > 119 && r.price < 121);
  assert.deepEqual(r.rejected.map((c) => c.source), ["CoinLore"]);
});

test("Faux prix vu par une seule source : mis de côté, l'ancien prix est gardé", () => {
  const r = buildPriceConsensus({
    candidates: [{ source: "CoinLore", price: 0.037 }],
    previous: { confirmedPrice: 120 },
  });
  assert.equal(r.status, "à confirmer");
  assert.equal(r.reliable, false);
  assert.equal(r.price, 120);
  assert.equal(r.pendingPrice, 0.037);
});

test("Vrai krach de -60 % vu par 2 sources : accepté tout de suite", () => {
  const r = buildPriceConsensus({
    candidates: [
      { source: "CoinGecko", price: 40 },
      { source: "Binance", price: 40.4 },
    ],
    previous: { confirmedPrice: 100 },
  });
  assert.equal(r.status, "confirmé");
  assert.equal(r.reliable, true);
  assert.ok(r.price < 41);
});

test("Gros saut vu par une seule source : cru après 3 relevés identiques", () => {
  let state = { confirmedPrice: 100 };
  let r;
  for (let i = 0; i < 3; i += 1) {
    r = buildPriceConsensus({
      candidates: [{ source: "DexScreener", price: 55 + i * 0.2 }],
      previous: state,
    });
    state = r.state;
    if (i < 2) assert.equal(r.status, "à confirmer");
  }
  assert.equal(r.status, "saut confirmé");
  assert.equal(r.reliable, true);
});

test("Sources en désaccord : pas d'alerte, on garde le prix sûr", () => {
  const r = buildPriceConsensus({
    candidates: [
      { source: "CoinGecko", price: 100 },
      { source: "Binance", price: 112 },
    ],
    previous: { confirmedPrice: 101 },
  });
  assert.equal(r.status, "désaccord");
  assert.equal(r.reliable, false);
  assert.equal(r.price, 101);
});

test("Une seule source, mouvement normal : utilisée, marquée source unique", () => {
  const r = buildPriceConsensus({
    candidates: [{ source: "CoinGecko", price: 0.2223 }],
    previous: { confirmedPrice: 0.22 },
  });
  assert.equal(r.status, "source unique");
  assert.equal(r.reliable, true);
});

test("Aucune source : on garde l'ancien prix, pas fiable", () => {
  const r = buildPriceConsensus({ candidates: [], previous: { confirmedPrice: 5 } });
  assert.equal(r.status, "aucune source");
  assert.equal(r.price, 5);
  assert.equal(r.reliable, false);
});

test("SpaceX avec seulement 2 sources (120 $ et 0,037 $) : jamais de moyenne absurde", () => {
  // 1er relevé : pas de prix sûr connu => la source la plus fiable l'emporte
  const first = buildPriceConsensus({
    candidates: [
      { source: "CoinLore", price: 0.037 },
      { source: "CoinGecko", price: 120 },
    ],
  });
  assert.equal(first.price, 120);
  assert.equal(first.reliable, false);

  // Relevé suivant : 0,037 $ est aberrant, écarté ; CoinGecko seul est utilisé
  const next = buildPriceConsensus({
    candidates: [
      { source: "CoinLore", price: 0.037 },
      { source: "CoinGecko", price: 121 },
    ],
    previous: first.state,
  });
  assert.equal(next.status, "source unique");
  assert.equal(next.price, 121);
  assert.equal(next.reliable, true);
  assert.deepEqual(next.rejected.map((c) => c.source), ["CoinLore"]);
});

test("Vrai krach vu par 2 sources pendant qu'une 3e est en retard : krach accepté", () => {
  const r = buildPriceConsensus({
    candidates: [
      { source: "CoinGecko", price: 40 },
      { source: "Binance", price: 40.3 },
      { source: "CoinLore", price: 100 },
    ],
    previous: { confirmedPrice: 100 },
  });
  assert.equal(r.status, "confirmé");
  assert.ok(r.price < 41);
});

test("Après un gros saut confirmé, le prix reste validé aux relevés suivants", () => {
  let state = { confirmedPrice: 100 };
  let r;
  for (let i = 0; i < 4; i += 1) {
    r = buildPriceConsensus({ candidates: [{ source: "CoinLore", price: 45 }], previous: state });
    state = r.state;
  }
  assert.equal(r.status, "source unique");
  assert.equal(r.trusted, true);
});

test("Tout premier relevé d'une seule source : utilisé mais pas encore validé", () => {
  const r = buildPriceConsensus({ candidates: [{ source: "CoinLore", price: 0.037 }] });
  assert.equal(r.trusted, false);
});

test("Chute rapide : Binance (rapide) n'est pas contredit par des sources lentes en retard", () => {
  let state = { confirmedPrice: 100, trusted: true };
  let r;
  for (let i = 0; i < 3; i += 1) {
    r = buildPriceConsensus({
      candidates: [
        { source: "Binance", price: 62 },
        { source: "CoinGecko", price: 100, slow: true },
        { source: "CoinLore", price: 99, slow: true },
      ],
      previous: state,
    });
    state = r.state;
  }
  assert.equal(r.status, "saut confirmé");
  assert.equal(r.price, 62);
});

test("Source lente d'accord avec la rapide : elle confirme le prix", () => {
  const r = buildPriceConsensus({
    candidates: [
      { source: "Binance", price: 1415 },
      { source: "CoinLore", price: 1412, slow: true },
    ],
    previous: { confirmedPrice: 1414 },
  });
  assert.equal(r.status, "confirmé");
});

test("Une source rapide absurde (-90 %) ne peut pas écarter les autres", () => {
  const r = buildPriceConsensus({
    candidates: [
      { source: "Binance", price: 10 },
      { source: "CoinGecko", price: 100, slow: true },
      { source: "CoinLore", price: 101, slow: true },
    ],
    previous: { confirmedPrice: 100 },
  });
  assert.equal(r.status, "confirmé");
  assert.ok(r.price > 99);
});
