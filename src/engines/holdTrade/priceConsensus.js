// ============================================================
// priceConsensus.js — Vérification du prix par plusieurs sources
// ------------------------------------------------------------
// On ne se fie jamais à une seule source. À chaque relevé (toutes
// les 30 secondes), l'appli demande le prix à plusieurs sources
// (CoinGecko, Binance, CoinLore, DexScreener…) et ce module décide
// quel prix croire :
//
//  - "confirmé"      : au moins 2 sources d'accord (écart < 3 %).
//                      Même un très gros mouvement est accepté tout
//                      de suite : un vrai krach se voit partout.
//  - "source unique" : une seule source a répondu. Le prix est utilisé,
//                      mais un gros saut doit se confirmer sur 3
//                      relevés de suite avant d'être cru.
//  - "désaccord"     : les sources ne sont pas d'accord entre elles.
//                      On garde le prix le plus proche du dernier prix
//                      sûr, et aucune alerte ne part.
//  - "à confirmer"   : gros saut vu par une seule source, ou sources
//                      en désaccord. On garde l'ancien prix sûr en
//                      attendant (pour ne pas fausser les totaux).
//  - "aucune source" : personne n'a répondu, on garde l'ancien prix.
//
// Sources "lentes" (slow: true) : leur prix peut dater de plusieurs
// minutes (CoinGecko n'est interrogé que toutes les 5 minutes pour
// rester dans sa limite gratuite ; CoinLore se met à jour lentement).
// Une source lente peut CONFIRMER un prix, mais jamais CONTREDIRE une
// source rapide (Binance, DexScreener) : pendant une chute rapide, elle
// est simplement en retard.
//
// "reliable" (fiable) = le prix peut déclencher des alertes et des
// recalages de paliers.
// "trusted" (validé) = ce prix, même très loin des prix d'hier, a été
// validé (2 sources d'accord, ou gros saut confirmé sur 3 relevés).
// Le moteur des paliers l'accepte alors sans le rejeter.
// ============================================================

const AGREEMENT_TOLERANCE = 0.03; // 3 % d'écart max entre sources d'accord
const JUMP_LIMIT = 0.15; // +/- 15 % en un seul relevé = gros saut
const CONFIRMATIONS_NEEDED = 3; // relevés identiques pour croire un gros saut seul
const ABERRANT_LIMIT = 0.5; // à plus de 50 % du dernier prix sûr = aberrant
// Quand il faut départager, ordre de confiance des sources
const SOURCE_PRIORITY = ["CoinGecko", "Binance", "DexScreener", "CoinLore"];

export function buildPriceConsensus({ candidates, previous } = {}) {
  const allValid = (Array.isArray(candidates) ? candidates : [])
    .map((c) => ({
      source: c?.source,
      price: Number(c?.price),
      slow: Boolean(c?.slow),
    }))
    .filter((c) => c.source && Number.isFinite(c.price) && c.price > 0);

  // Les sources lentes en désaccord avec les sources rapides sont mises
  // de côté (elles sont en retard, pas forcément fausses).
  const fast = allValid.filter((c) => !c.slow);
  const previousSafe = toPositive(previous?.confirmedPrice);
  let lagging = [];
  let valid = allValid;
  const fastIsPlausible =
    fast.length >= 1 &&
    (previousSafe === null ||
      Math.abs(median(fast.map((c) => c.price)) - previousSafe) / previousSafe <=
        ABERRANT_LIMIT);
  if (fastIsPlausible) {
    const fastMid = median(fast.map((c) => c.price));
    lagging = allValid.filter(
      (c) => c.slow && Math.abs(c.price - fastMid) / fastMid > AGREEMENT_TOLERANCE
    );
    valid = allValid.filter((c) => !lagging.includes(c));
  }

  const lastSafe = toPositive(previous?.confirmedPrice);
  const resultWithLag = (args) => result({ ...args, lagging });

  if (valid.length === 0) {
    return resultWithLag({
      price: lastSafe,
      status: "aucune source",
      reliable: false,
      sources: [],
      rejected: [],
      state: previous || null,
    });
  }

  const mid = median(valid.map((c) => c.price));
  const agreeing = valid.filter(
    (c) => Math.abs(c.price - mid) / mid <= AGREEMENT_TOLERANCE
  );
  const rejected = valid.filter((c) => !agreeing.includes(c));

  // --- Cas 1 : au moins 2 sources d'accord => on croit le prix ---
  if (agreeing.length >= 2) {
    const price = median(agreeing.map((c) => c.price));
    return resultWithLag({
      price,
      status: "confirmé",
      reliable: true,
      sources: agreeing.map((c) => c.source),
      rejected,
      state: { confirmedPrice: price, pendingPrice: null, pendingCount: 0, trusted: true },
    });
  }

  // --- Cas 2 : une seule source, ou plusieurs en désaccord ---
  // Les prix aberrants (à plus de 50 % du dernier prix sûr) sont écartés
  // s'il reste au moins une source raisonnable. Exemple : SpaceX à
  // 0,037 $ chez CoinLore alors que CoinGecko dit 120 $.
  // (Un vrai krach vu par 2 sources a déjà été accepté au cas 1.)
  let pool = valid;
  let aberrant = [];
  if (lastSafe && valid.length >= 2) {
    const sane = valid.filter(
      (c) => Math.abs(c.price - lastSafe) / lastSafe <= ABERRANT_LIMIT
    );
    if (sane.length >= 1 && sane.length < valid.length) {
      aberrant = valid.filter((c) => !sane.includes(c));
      pool = sane;
    }
  }

  const disagreement = pool.length >= 2;

  // Le candidat retenu : le plus proche du dernier prix sûr, ou, au tout
  // premier relevé, la source la plus fiable.
  const candidate = lastSafe
    ? [...pool].sort(
        (a, b) => Math.abs(a.price - lastSafe) - Math.abs(b.price - lastSafe)
      )[0]
    : [...pool].sort((a, b) => priority(a.source) - priority(b.source))[0];

  const isJump =
    lastSafe !== null &&
    Math.abs(candidate.price - lastSafe) / lastSafe > JUMP_LIMIT;

  // Premier relevé (pas d'historique) ou mouvement normal
  if (!isJump && !disagreement) {
    return resultWithLag({
      price: candidate.price,
      status: "source unique",
      reliable: true,
      sources: [candidate.source],
      rejected: valid.filter((c) => c !== candidate),
      state: {
        confirmedPrice: candidate.price,
        pendingPrice: null,
        pendingCount: 0,
        trusted: Boolean(previous?.trusted),
      },
    });
  }

  if (!isJump && disagreement) {
    return resultWithLag({
      price: lastSafe ?? candidate.price,
      status: "désaccord",
      reliable: false,
      sources: [candidate.source],
      rejected: valid.filter((c) => c !== candidate),
      state: previous?.confirmedPrice
        ? previous
        : {
            confirmedPrice: candidate.price,
            pendingPrice: null,
            pendingCount: 0,
            trusted: false,
          },
    });
  }

  // --- Gros saut vu par une seule source : il doit se confirmer ---
  const samePending =
    toPositive(previous?.pendingPrice) !== null &&
    Math.abs(candidate.price - previous.pendingPrice) / previous.pendingPrice <=
      AGREEMENT_TOLERANCE;

  const pendingCount = samePending ? (previous.pendingCount || 0) + 1 : 1;

  if (pendingCount >= CONFIRMATIONS_NEEDED && !disagreement) {
    return resultWithLag({
      price: candidate.price,
      status: "saut confirmé",
      reliable: true,
      sources: [candidate.source],
      rejected: valid.filter((c) => c !== candidate),
      state: {
        confirmedPrice: candidate.price,
        pendingPrice: null,
        pendingCount: 0,
        trusted: true,
      },
    });
  }

  return resultWithLag({
    price: lastSafe,
    status: "à confirmer",
    reliable: false,
    sources: [],
    rejected: valid,
    pendingPrice: candidate.price,
    state: {
      confirmedPrice: lastSafe,
      pendingPrice: candidate.price,
      pendingCount,
      trusted: Boolean(previous?.trusted),
    },
  });
}

function result({ price, status, reliable, sources, rejected, pendingPrice = null, state, lagging = [] }) {
  return {
    price: toPositive(price),
    status,
    reliable,
    sources,
    rejected: [...rejected, ...lagging].map((c) => ({
      source: c.source,
      price: c.price,
    })),
    pendingPrice,
    trusted: Boolean(state?.trusted),
    state,
  };
}

function priority(source) {
  const index = SOURCE_PRIORITY.indexOf(source);
  return index === -1 ? SOURCE_PRIORITY.length : index;
}

function median(values) {
  const s = [...values].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

function toPositive(value) {
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? n : null;
}
