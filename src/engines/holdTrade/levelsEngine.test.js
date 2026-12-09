// Tests du calcul automatique des paliers.
// Lancer avec :  node --test src/engines/levelsEngine.test.js
import test from "node:test";
import assert from "node:assert/strict";
import { computeLevels } from "./levelsEngine.js";

// Fabrique un historique de 90 jours qui va de "start" à "end" avec des vagues.
function makeHistory(start, end, days = 90, wave = 0.04) {
  const out = [];
  for (let i = 0; i < days; i += 1) {
    const base = start + ((end - start) * i) / (days - 1);
    out.push(base * (1 + wave * Math.sin(i / 2)));
  }
  return out;
}

test("Ethereum en baisse : les paliers de rachat suivent le prix actuel", () => {
  const history = makeHistory(2400, 1420);
  const r = computeLevels({ history, currentPrice: 1414.65, mode: "hold" });
  assert.equal(r.status, "ok");
  assert.equal(r.trend, "baisse");
  assert.equal(r.buyLevels.length, 3);
  // Tous les paliers de rachat sont SOUS le prix, et rangés du plus proche au plus loin
  assert.ok(r.buyLevels[0].price < 1414.65);
  assert.ok(r.buyLevels[1].price < r.buyLevels[0].price);
  assert.ok(r.buyLevels[2].price < r.buyLevels[1].price);
  // Plus de palier oublié à 1 580 $ au-dessus du prix
  assert.ok(r.buyLevels.every((l) => l.price < 1414.65));
});

test("Les paliers de vente sont toujours AU-DESSUS du prix", () => {
  const history = makeHistory(6, 8);
  const r = computeLevels({ history, currentPrice: 7.9, mode: "trade" });
  assert.equal(r.status, "ok");
  assert.ok(r.sellLevels[0].price > 7.9);
  assert.ok(r.sellLevels[1].price > r.sellLevels[0].price);
  assert.ok(r.sellLevels[2].price > r.sellLevels[1].price);
});

test("Garde-fou : le faux prix de SpaceX (0,037 $ au lieu de 120 $) est ignoré", () => {
  const history = makeHistory(110, 120);
  const r = computeLevels({ history, currentPrice: 0.037 });
  assert.equal(r.status, "prix_suspect");
  assert.equal(r.buyLevels.length, 0);
  assert.equal(r.sellLevels.length, 0);
});

test("Petit prix (Grass vers 0,28 $) : les décimales sont gardées", () => {
  const history = makeHistory(0.4, 0.28);
  const r = computeLevels({ history, currentPrice: 0.279792 });
  assert.equal(r.status, "ok");
  assert.ok(r.buyLevels[0].price > 0 && r.buyLevels[0].price < 0.279792);
});

test("Les 3 paliers sont toujours dans leurs fourchettes (10-18 %, 18-28 %, 28-40 %)", () => {
  const cases = [
    makeHistory(100, 100),
    makeHistory(2470, 1420),
    makeHistory(0.4, 0.28, 90, 0.12),
    makeHistory(6, 8, 90, 0.01),
  ];
  const bands = [[10, 18], [18, 28], [28, 40]];
  cases.forEach((history) => {
    const price = history[history.length - 1];
    const r = computeLevels({ history, currentPrice: price, referencePrice: price });
    r.buyLevels.forEach((l, i) => {
      const gap = -l.distancePercent;
      assert.ok(gap >= bands[i][0] - 0.2 && gap <= bands[i][1] + 0.2, `rachat ${i}: ${gap}`);
    });
    r.sellLevels.forEach((l, i) => {
      const gap = l.distancePercent;
      assert.ok(gap >= bands[i][0] - 0.2 && gap <= bands[i][1] + 0.2, `vente ${i}: ${gap}`);
    });
  });
});

test("Le mode Conserver / Trader n'a pas d'effet pour l'instant", () => {
  const history = makeHistory(100, 100);
  const hold = computeLevels({ history, currentPrice: 100, mode: "hold" });
  const trade = computeLevels({ history, currentPrice: 100, mode: "trade" });
  assert.deepEqual(hold.buyLevels, trade.buyLevels);
});

test("Historique trop court : pas de paliers inventés", () => {
  const r = computeLevels({ history: [1, 2, 3], currentPrice: 2 });
  assert.equal(r.status, "historique_insuffisant");
});

test("Accepte le format CoinGecko [date, prix]", () => {
  const history = makeHistory(50, 60).map((p, i) => [Date.now() - (90 - i) * 864e5, p]);
  const r = computeLevels({ history, currentPrice: 60 });
  assert.equal(r.status, "ok");
});

test("Zones de liquidité : une en dessous, une au-dessus du prix", () => {
  const history = makeHistory(2400, 1420);
  const r = computeLevels({ history, currentPrice: 1414.65 });
  assert.ok(r.liquidity.below.price < 1414.65);
  assert.ok(r.liquidity.above.price > 1414.65);
  assert.ok(["faible", "moyenne", "forte"].includes(r.liquidity.below.strength));
});

test("Un plancher touché plusieurs fois donne une zone plus forte", () => {
  // Le prix rebondit 3 fois sur 100 $ puis remonte à 110 $
  const history = [];
  for (let i = 0; i < 60; i += 1) history.push(130 - i / 3); // descente régulière, sans plancher
  [100, 104, 108, 104, 100, 104, 108, 104, 100, 104, 108, 110].forEach((p) => history.push(p));
  for (let i = 0; i < 6; i += 1) history.push(110);
  const r = computeLevels({ history, currentPrice: 110 });
  assert.ok(r.liquidity.below.price < 100 && r.liquidity.below.price > 95);
  assert.equal(r.liquidity.below.strength, "forte");
});

test("Prix de référence : les paliers restent fixes et le prix peut les atteindre", () => {
  const history = makeHistory(100, 100);
  const matin = computeLevels({ history, currentPrice: 100, referencePrice: 100 });
  const chute = computeLevels({
    history,
    currentPrice: matin.buyLevels[0].price - 0.5,
    referencePrice: 100,
  });
  assert.equal(chute.buyLevels[0].price, matin.buyLevels[0].price);
  assert.equal(chute.buyLevels[0].reached, true);
  assert.equal(chute.buyLevels[1].reached, false);
});

test("Krach de -40 % confirmé par plusieurs sources : paliers recalculés, pas ignorés", () => {
  const history = makeHistory(100, 100);
  const r = computeLevels({ history, currentPrice: 60, referencePrice: 60, trustedPrice: true });
  assert.equal(r.status, "ok");
  assert.ok(r.buyLevels.every((l) => l.price < 60));
  // le choc écarte les paliers : au moins 8 % entre le prix et le 1er rachat
  assert.ok(r.buyLevels[0].distancePercent <= -8);
});

test("Même krach NON confirmé : le garde-fou l'ignore", () => {
  const history = makeHistory(100, 100);
  const r = computeLevels({ history, currentPrice: 40 });
  assert.equal(r.status, "prix_suspect");
});

test("Envolée de +100 % confirmée : paliers de vente au-dessus du nouveau prix", () => {
  const history = makeHistory(1, 1);
  const r = computeLevels({ history, currentPrice: 2, referencePrice: 2, trustedPrice: true });
  assert.equal(r.status, "ok");
  assert.ok(r.sellLevels[0].price > 2);
  assert.ok(r.buyLevels[0].price < 2);
});

test("Mode tempête : paliers encore plus écartés", () => {
  const history = makeHistory(100, 100);
  const normal = computeLevels({ history, currentPrice: 100, referencePrice: 100 });
  const storm = computeLevels({ history, currentPrice: 100, referencePrice: 100, stormMode: true });
  assert.equal(storm.stormMode, true);
  assert.ok(storm.buyLevels[2].price < normal.buyLevels[2].price);
});

test("Retour au calme : sans le choc du jour, les paliers se resserrent", () => {
  const history = makeHistory(100, 100);
  const storm = computeLevels({ history, currentPrice: 60, referencePrice: 60, trustedPrice: true, stormMode: true });
  const calm = computeLevels({ history, currentPrice: 60, referencePrice: 60, trustedPrice: true, ignoreTodayMove: true });
  assert.ok(calm.buyLevels[0].price > storm.buyLevels[0].price);
  assert.ok(Math.abs(calm.buyLevels[0].distancePercent) <= 18);
});

test("Un seul jour de krach dans les 14 jours ne gonfle pas la nervosité", () => {
  const calmDays = makeHistory(100, 100, 89);
  const withCrash = [...calmDays.slice(0, -5), 70, ...calmDays.slice(-4)];
  const a = computeLevels({ history: calmDays, currentPrice: 100 });
  const b = computeLevels({ history: withCrash, currentPrice: 100 });
  assert.ok(b.usualVolatilityPercent < a.usualVolatilityPercent * 1.5);
});

import { computeProvisionalLevels } from "./levelsEngine.js";

test("Crypto sans aucun historique : paliers provisoires quand même", () => {
  const r = computeProvisionalLevels({ currentPrice: 0.0042, change24hPercent: -8 });
  assert.equal(r.status, "ok");
  assert.equal(r.provisional, true);
  assert.equal(r.buyLevels.length, 3);
  assert.equal(r.sellLevels.length, 3);
  assert.ok(r.buyLevels[2].price < r.buyLevels[0].price);
  assert.ok(r.sellLevels[0].price > r.buyLevels[0].price);
  assert.equal(r.trend, "baisse");
});

test("Paliers provisoires sans mouvement connu : écart minimum respecté", () => {
  const r = computeProvisionalLevels({ currentPrice: 2, change24hPercent: null });
  assert.equal(r.status, "ok");
  assert.ok(r.buyLevels[0].price <= 1.8 && r.buyLevels[0].price >= 1.64);
});

test("Après un krach, les zones de liquidité restent proches du prix (pas à +185 %)", () => {
  const history = makeHistory(2470, 1420);
  const r = computeLevels({ history, currentPrice: 919, referencePrice: 919, trustedPrice: true });
  assert.ok(r.liquidity.below && r.liquidity.below.price < 919);
  assert.ok(r.liquidity.above && r.liquidity.above.price > 919);
  assert.ok(Math.abs(r.liquidity.above.distancePercent) <= 30);
  assert.ok(Math.abs(r.liquidity.below.distancePercent) <= 30);
});

test("Paliers provisoires après une baisse : une zone de liquidité de chaque côté", () => {
  const r = computeProvisionalLevels({ currentPrice: 0.0042, change24hPercent: -8 });
  assert.ok(r.liquidity.below && r.liquidity.below.price < 0.0042);
  assert.ok(r.liquidity.above && r.liquidity.above.price > 0.0042);
});

test("Une zone de chasse aux stops dans une fourchette sert d'ancrage au palier", () => {
  // Le prix a rebondi 3 fois sur 88 $ puis remonte à 100 $ : zone forte vers 87 $ (-13 %)
  const history = [];
  for (let i = 0; i < 60; i += 1) history.push(120 - i / 3);
  [88, 92, 96, 92, 88, 92, 96, 92, 88, 92, 96, 100].forEach((p) => history.push(p));
  for (let i = 0; i < 6; i += 1) history.push(100);
  const r = computeLevels({ history, currentPrice: 100, referencePrice: 100 });
  const zone = r.liquidity.below.price;
  assert.ok(zone < 88 && zone > 84);
  assert.ok(r.buyLevels.some((l) => Math.abs(l.price - zone) < 0.5), `paliers ${r.buyLevels.map((l) => l.price)} / zone ${zone}`);
});

// ------------------------------------------------------------
// NIVEAUX MAJEURS (affichés sous le tableau)
// ------------------------------------------------------------
const DAY = 864e5;

// Un faux Ethereum sur 2 ans et demi : [date, clôture, plus haut, plus bas]
function fakeEthereum() {
  const t0 = Date.UTC(2024, 6, 1);
  const anchors = [
    [0, 3000], [120, 2300], [190, 1100], [260, 1800], [330, 2600],
    [400, 2100], [520, 3903], [600, 3100], [700, 2700], [770, 2320],
    [820, 1700], [860, 1330], [880, 1414],
  ];
  const points = [];
  for (let k = 0; k < anchors.length - 1; k += 1) {
    const [a, pa] = anchors[k];
    const [b, pb] = anchors[k + 1];
    for (let i = a; i < b; i += 1) {
      const base = pa + ((pb - pa) * (i - a)) / (b - a);
      const w = 1 + 0.03 * Math.sin(i / 3);
      points.push([t0 + i * DAY, base * w, base * w * 1.02, base * w * 0.98]);
    }
  }
  return points;
}

test("Niveaux majeurs : 3 en dessous, 3 au-dessus, dans l'ordre", () => {
  const r = computeLevels({ history: fakeEthereum(), currentPrice: 1414.65, referencePrice: 1414.65 });
  const { below, above } = r.majorLevels;
  assert.equal(below.length, 3);
  assert.equal(above.length, 3);
  assert.ok(below[0].price > below[1].price && below[1].price > below[2].price);
  assert.ok(above[0].price < above[1].price && above[1].price < above[2].price);
  below.forEach((l) => assert.ok(l.price < 1414.65));
  above.forEach((l) => assert.ok(l.price > 1414.65));
});

test("Niveaux majeurs : des prix que le marché a vraiment touchés (hors estimations)", () => {
  const history = fakeEthereum();
  const seen = history.flatMap((p) => [p[1], p[2], p[3]]);
  const r = computeLevels({ history, currentPrice: 1414.65, referencePrice: 1414.65 });
  [...r.majorLevels.below, ...r.majorLevels.above]
    .filter((l) => !l.isEstimate)
    .forEach((l) => {
      const closest = Math.min(...seen.map((p) => Math.abs(p - l.price) / l.price));
      assert.ok(closest < 0.001, `${l.price} (${l.origin}) n'a jamais été touché`);
    });
});

test("Niveaux majeurs : le plus bas de 12 mois apparaît quand il fait partie des 3 prochains", () => {
  const r = computeLevels({ history: fakeEthereum(), currentPrice: 1414.65, referencePrice: 1414.65 });
  assert.ok(r.majorLevels.below.some((l) => l.origin === "plus bas 12 mois"));
  // Le plus haut de 12 mois est plus loin que 3 vrais murs : pas affiché,
  // mais toujours connu (surveillé pour les alertes)
  assert.ok(r.yearHigh && r.yearHigh.price > r.majorLevels.above[2].price);
});

test("Crypto à son plus bas historique (comme Syrup) : capitulation estimée", () => {
  // Historique d'un an qui ne fait que baisser, prix au plus bas
  const history = [];
  const t0 = Date.UTC(2025, 11, 1);
  for (let i = 0; i < 365; i += 1) {
    const base = 1.2 - (0.9 * i) / 364;
    history.push([t0 + i * DAY, base * (1 + 0.02 * Math.sin(i / 4))]);
  }
  const r = computeLevels({ history, currentPrice: 0.29, referencePrice: 0.29 });
  assert.ok(r.majorLevels.below.length >= 1);
  assert.ok(r.majorLevels.below.some((l) => l.origin === "capitulation estimée" && l.isEstimate));
  r.majorLevels.below.forEach((l) => assert.ok(l.price > 0 && l.price < 0.29));
});

test("Niveaux majeurs : 8 % minimum entre deux niveaux", () => {
  const r = computeLevels({ history: fakeEthereum(), currentPrice: 1414.65, referencePrice: 1414.65 });
  [r.majorLevels.below, r.majorLevels.above].forEach((levels) => {
    for (let i = 1; i < levels.length; i += 1) {
      const gap = Math.abs(levels[i].price - levels[i - 1].price) / levels[i - 1].price;
      assert.ok(gap >= 0.08 - 1e-9);
    }
  });
});

test("Après un krach sous le plus bas de l'année, cet ancien plancher devient une résistance", () => {
  const r = computeLevels({ history: fakeEthereum(), currentPrice: 600, referencePrice: 600, trustedPrice: true });
  assert.ok(r.majorLevels.above.some((l) => l.origin.startsWith("ancien")));
});

// ------------------------------------------------------------
// NOUVELLES RÈGLES (8 décembre 2026) : deux mesures, étoiles, tendances
// ------------------------------------------------------------

test("Tableau Rachat / Vente : au moins 7 % entre deux cases", () => {
  const cases = [fakeEthereum(), makeHistory(100, 100), makeHistory(2470, 1420)];
  cases.forEach((history) => {
    const last = history[history.length - 1];
    const price = Array.isArray(last) ? last[1] : last;
    const r = computeLevels({ history, currentPrice: price, referencePrice: price });
    [r.buyLevels, r.sellLevels].forEach((levels) => {
      for (let i = 1; i < levels.length; i += 1) {
        const gap = Math.abs(levels[i].distancePercent - levels[i - 1].distancePercent);
        assert.ok(gap >= 7 - 0.2, `écart ${gap} %`);
      }
    });
  });
});

test("Étoile : seulement quand un palier du tableau est à moins de 3 % d'un vrai niveau majeur", () => {
  const r = computeLevels({ history: fakeEthereum(), currentPrice: 1414.65, referencePrice: 1414.65 });
  const majors = [...r.majorLevels.below, ...r.majorLevels.above].filter((m) => !m.isEstimate);
  [...r.buyLevels, ...r.sellLevels].forEach((l) => {
    const close = majors.some((m) => Math.abs(l.price - m.price) / m.price <= 0.03);
    assert.equal(l.star, close);
  });
  // Les estimations n'ont jamais d'étoile
  [...r.majorLevels.below, ...r.majorLevels.above]
    .filter((m) => m.isEstimate)
    .forEach((m) => assert.equal(m.star, false));
});

test("Deux tendances : court terme (jours) et long terme (semaines)", () => {
  const r = computeLevels({ history: fakeEthereum(), currentPrice: 1414.65, referencePrice: 1414.65 });
  assert.ok(["hausse", "baisse", "neutre"].includes(r.trend));
  assert.ok(["hausse", "baisse", "neutre"].includes(r.trendLong));
  assert.equal(r.sparkShort.length, 30);
  assert.equal(r.sparkLong.length, 26);
  assert.ok(r.measures.table.includes("journalières"));
  assert.ok(r.measures.major.includes("hebdomadaires"));
});

test("Historique trop court pour le long terme : tendance longue neutre", () => {
  const history = makeHistory(100, 80, 60);
  const r = computeLevels({ history, currentPrice: 80 });
  assert.equal(r.trendLong, "neutre");
});
