// managementEngine.js
// Gestion de position : ventes partielles et rechargements
// selon le mode choisi (Conserver = "hold", Trader = "trade").
//
// Règles décidées avec Pascal (9 décembre 2026) :
// - Conserver : ventes de 10 %, 20 %, 30 % des tokens à +200 %,
//   +250 %, +300 % du prix moyen (40 % jamais vendus).
//   3 rechargements sur de vrais supports : +10 %, +15 %, +20 %
//   de la position.
// - Trader : on revend tout, 40 % à +25 %, 30 % à +35 %, 30 % à +50 %.
//   Un seul rechargement : +15 % de la position.
// - Chaque prix de vente est calé sur la vraie résistance la plus
//   proche (si elle existe), jamais à moins de +10 % du prix moyen.
// - Rechargements uniquement sous le prix actuel, sur de vrais supports
//   (venus de levelsEngine), espacés d'au moins 7 %.
// - Mode Manuel (10 décembre 2026) : Pascal saisit lui-même les PRIX
//   (manualPrices). Le % et le nombre de tokens suivent exactement les
//   mêmes règles que ci-dessus. Un prix manuel est gardé tel quel.
//   Touche provisoire, en attendant le moteur de calcul intelligent.

const PLANS = {
  hold: {
    sells: [
      { gain: 2.0, share: 0.1 },
      { gain: 2.5, share: 0.2 },
      { gain: 3.0, share: 0.3 },
    ],
    snapTolerance: 0.1,
    reloads: [0.1, 0.15, 0.2],
  },
  trade: {
    sells: [
      { gain: 0.25, share: 0.4 },
      { gain: 0.35, share: 0.3 },
      { gain: 0.5, share: 0.3 },
    ],
    snapTolerance: 0.05,
    reloads: [0.15],
  },
};

const MIN_SELL_GAIN = 0.1;
const MIN_SUPPORT_SPACING = 0.07;

function validPrices(list) {
  return (Array.isArray(list) ? list : [])
    .map((level) => Number(level?.price))
    .filter((price) => Number.isFinite(price) && price > 0);
}

// Prix de vente : la résistance réelle la plus proche de la cible,
// si elle est dans la tolérance ; sinon la cible elle-même.
function snapToResistance(target, resistances, tolerance, floor) {
  let best = null;
  resistances.forEach((price) => {
    if (price < floor) return;
    const gap = Math.abs(price - target) / target;
    if (gap <= tolerance && (best === null || gap < best.gap)) {
      best = { price, gap };
    }
  });
  return best ? { price: best.price, snapped: true } : { price: target, snapped: false };
}

// Supports réels sous le prix actuel, du plus proche au plus loin,
// espacés d'au moins 7 %.
function pickSupports(supports, currentPrice) {
  const below = [...new Set(supports)]
    .filter((price) => price < currentPrice)
    .sort((a, b) => b - a);
  const picked = [];
  below.forEach((price) => {
    const last = picked.length ? picked[picked.length - 1] : currentPrice;
    if ((last - price) / last >= MIN_SUPPORT_SPACING || picked.length === 0) {
      if (picked.length === 0 && (currentPrice - price) / currentPrice < 0.02) {
        return; // trop collé au prix actuel : pas un vrai rechargement
      }
      picked.push(price);
    }
  });
  return picked;
}

export function buildManagementPlan({
  mode,
  quantity,
  averagePrice,
  currentPrice,
  levels,
  manualPrices = null,
}) {
  const plan = PLANS[mode === "trade" ? "trade" : "hold"];
  const qty = Number(quantity);
  const pru = Number(averagePrice);
  const price = Number(currentPrice);

  if (!(qty > 0) || !(pru > 0) || !(price > 0)) {
    return { mode: mode === "trade" ? "trade" : "hold", sells: [], reloads: [] };
  }

  const resistances = [
    ...validPrices(levels?.sellLevels),
    ...validPrices(levels?.majorLevels?.above),
  ];
  const supports = [
    ...validPrices(levels?.buyLevels),
    ...validPrices(levels?.majorLevels?.below),
  ];

  if (manualPrices) {
    return buildManualPlan(plan, mode, qty, manualPrices);
  }

  const floor = pru * (1 + MIN_SELL_GAIN);
  let previous = 0;
  const sells = plan.sells.map((step) => {
    const target = pru * (1 + step.gain);
    const snapped = snapToResistance(target, resistances, plan.snapTolerance, floor);
    // Toujours au-dessus du niveau précédent et du plancher +10 %
    const sellPrice = Math.max(snapped.price, floor, previous * 1.0001);
    previous = sellPrice;
    const tokens = qty * step.share;
    return {
      price: sellPrice,
      sharePercent: Math.round(step.share * 100),
      tokens,
      usdc: tokens * sellPrice,
      snapped: snapped.snapped,
    };
  });

  const supportPrices = pickSupports(supports, price);
  let reloadPrices;
  if (mode === "trade") {
    // Un seul rechargement : le 2e support s'il existe (vraie baisse),
    // sinon le 1er.
    reloadPrices = supportPrices.length >= 2 ? [supportPrices[1]] : supportPrices.slice(0, 1);
  } else {
    reloadPrices = supportPrices.slice(0, plan.reloads.length);
  }

  const reloads = reloadPrices.map((reloadPrice, index) => {
    const share = mode === "trade" ? plan.reloads[0] : plan.reloads[index];
    const tokens = qty * share;
    return {
      price: reloadPrice,
      sharePercent: Math.round(share * 100),
      tokens,
      usdc: tokens * reloadPrice,
    };
  });

  return { mode: mode === "trade" ? "trade" : "hold", sells, reloads };
}

// Nombre de prix à saisir en mode Manuel, selon le mode
export function manualSlots(mode) {
  const plan = PLANS[mode === "trade" ? "trade" : "hold"];
  return { sells: plan.sells.length, reloads: plan.reloads.length };
}

function cleanPrice(value) {
  const price = Number(value);
  return Number.isFinite(price) && price > 0 ? price : null;
}

// Plan manuel : les prix viennent de Pascal, le reste des règles.
function buildManualPlan(plan, mode, qty, manualPrices) {
  const sells = plan.sells
    .map((step, index) => {
      const price = cleanPrice(manualPrices?.sells?.[index]);
      const tokens = qty * step.share;
      // Case vide : on garde la ligne (prix null) pour afficher la case
      return {
        price,
        sharePercent: Math.round(step.share * 100),
        tokens,
        usdc: price === null ? 0 : tokens * price,
        manual: true,
      };
    });

  const reloads = plan.reloads
    .map((share, index) => {
      const price = cleanPrice(manualPrices?.reloads?.[index]);
      const tokens = qty * share;
      return {
        price,
        sharePercent: Math.round(share * 100),
        tokens,
        usdc: price === null ? 0 : tokens * price,
        manual: true,
      };
    });

  return { mode: mode === "trade" ? "trade" : "hold", sells, reloads, manual: true };
}
