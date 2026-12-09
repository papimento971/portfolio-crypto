// ============================================================
// levelsEngine.js — Calcul automatique des paliers
// ------------------------------------------------------------
// Ce module ne touche à rien d'autre dans l'appli.
// On lui donne :
//   - l'historique des prix de clôture (un prix par jour, du plus
//     ancien au plus récent, idéalement 90 jours) ;
//   - le prix actuel ;
//   - le mode ("hold" = conserver, "trade" = trader) ;
//   - (facultatif) trustedPrice : le prix a été vérifié par plusieurs
//     sources (priceConsensus.js) ; même un mouvement de plus de 50 %
//     est alors accepté (un vrai krach peut dépasser 50 %) ;
//   - (facultatif) stormMode : marché extrême, paliers encore plus écartés ;
//   - (facultatif) ignoreTodayMove : retour au calme après une tempête,
//     on ne tient plus compte du choc du jour (paliers resserrés) ;
//   - (facultatif) un prix de référence : les paliers sont placés autour
//     de lui. On donne le prix d'ouverture du jour, pour que les paliers
//     restent fixes dans la journée et que le prix puisse les atteindre.
// Il rend :
//   - 3 paliers de rachat (moyen, bon, meilleur), toujours SOUS le prix ;
//   - 3 paliers de vente (premier, deuxième, troisième), toujours AU-DESSUS ;
//   - 2 zones de liquidité (en dessous / au-dessus), là où beaucoup de
//     stop-loss et d'ordres sont probablement placés ;
//   - la tendance et la nervosité du marché (volatilité) ;
//   - une phrase d'explication en français.
// Comme les paliers sont recalculés à partir du prix actuel, ils
// suivent le marché : ils ne restent jamais "oubliés" loin derrière.
//
// ÉCARTS (gestion de portefeuille, pas robot de trading) :
// les paliers sont choisis dans des fourchettes fixes, des deux côtés :
//   1er palier : entre 10 et 18 %
//   2e palier  : entre 18 et 28 %
//   3e palier  : entre 28 et 40 %
// Dans chaque fourchette, le moteur se cale sur un vrai plancher (rachat)
// ou un vrai plafond (vente) du marché s'il y en a un ; sinon il se place
// selon la nervosité de la crypto (calme = début de fourchette,
// nerveuse = fin de fourchette). Le mode (Conserver / Trader) n'a pas
// d'effet pour l'instant : il servira avec Radar X.
//
// NIVEAUX MAJEURS (affichés sous le tableau, pour la vue d'ensemble) :
// les 3 prochains vrais niveaux du marché de chaque côté du prix :
//   - en dessous : planchers (supports) que le marché a vraiment touchés ;
//   - au-dessus  : plafonds (résistances) que le marché a vraiment touchés ;
// le plus bas et le plus haut des 12 derniers mois en font partie quand
// ils sont parmi les 3 prochains (et restent surveillés pour les alertes),
// et les anciens planchers devenus plafonds (et inversement).
// Quand la crypto est à son plus bas historique (pas de passé en
// dessous), le moteur estime une zone de "capitulation" ; à son plus haut
// historique, une "projection". Les deux sont indiquées comme telles.
// L'historique peut aller jusqu'à 2 ans et demi (Binance).
// ============================================================

const PRICE_JUMP_LIMIT = 0.5; // garde-fou : +/- 50 % d'un coup = prix suspect
// Fourchettes des 3 paliers (en écart avec le prix de référence)
const LEVEL_BANDS = [
  [0.1, 0.18],
  [0.18, 0.28],
  [0.28, 0.4],
];
const MIN_HISTORY_DAYS = 20;
// Tableau Rachat / Vente : niveaux TECHNIQUES, bougies journalières,
// 6 derniers mois seulement (le terrain des semaines à venir)
const TECH_DAYS = 180;
const TECH_MIN_GAP = 0.07; // 7 % minimum entre deux cases du tableau
// Niveaux majeurs : bougies HEBDOMADAIRES, tout l'historique disponible
const MAJOR_FIRST_MIN_GAP = 0.03; // 3 % minimum entre le prix et le 1er niveau
const BETWEEN_LEVELS_MIN_GAP = 0.08; // 8 % minimum entre deux niveaux majeurs
// Étoile : un palier du tableau à moins de 3 % d'un niveau majeur
// = même palier trouvé sur les 2 mesures (niveau plus solide)
const STAR_TOLERANCE = 0.03;
const SPARK_DAYS = 30; // mini graphique court terme : 30 derniers jours
const SPARK_WEEKS = 26; // mini graphique long terme : 26 dernières semaines
const CLUSTER_TOLERANCE = 0.03; // prix à moins de 3 % = même niveau
const YEAR_DAYS = 365;
const DAY_MS = 24 * 60 * 60 * 1000;

export function computeLevels({
  history,
  currentPrice,
  referencePrice,
  mode = "hold",
  trustedPrice = false,
  stormMode = false,
  ignoreTodayMove = false,
} = {}) {
  const closes = cleanHistory(history);
  const price = toNumber(currentPrice);

  if (price === null || price <= 0) {
    return emptyResult("prix_absent", "Prix actuel absent ou invalide.");
  }

  if (closes.length < MIN_HISTORY_DAYS) {
    return emptyResult(
      "historique_insuffisant",
      `Il faut au moins ${MIN_HISTORY_DAYS} jours d'historique (reçu : ${closes.length}).`
    );
  }

  // --- Garde-fou contre les faux prix ---
  // (sauf si le prix a été confirmé par plusieurs sources)
  const lastClose = closes[closes.length - 1];
  const jump = Math.abs(price - lastClose) / lastClose;
  if (jump > PRICE_JUMP_LIMIT && !trustedPrice) {
    return emptyResult(
      "prix_suspect",
      `Prix ignoré : ${formatPrice(price)} est trop loin du dernier prix connu (${formatPrice(lastClose)}), écart de ${Math.round(jump * 100)} %.`
    );
  }

  // Prix autour duquel on place les paliers (par défaut : le prix actuel)
  const refCandidate = toNumber(referencePrice);
  const ref =
    refCandidate !== null &&
    refCandidate > 0 &&
    (trustedPrice ||
      Math.abs(refCandidate - lastClose) / lastClose <= PRICE_JUMP_LIMIT)
      ? refCandidate
      : price;

  // Nervosité : celle des 14 derniers jours, mais si la journée en cours
  // bouge beaucoup plus (gros choc), on en tient compte pour écarter
  // les paliers et ne pas racheter trop vite pendant une chute.
  const usualVolatility = dailyVolatility(closes, 14); // ex. 0.03 = 3 % par jour
  // (mesuré sur le prix de référence, pour que les paliers restent fixes
  // entre deux recalages)
  const todayMove = ignoreTodayMove
    ? 0
    : Math.abs(ref - lastClose) / lastClose;
  const volatility = Math.max(usualVolatility, todayMove / 3);
  // Tendance court terme (jours) et long terme (semaines)
  const trend = detectTrend(closes, ref, 20, 50);
  const points = parsePoints(history);
  const weekly = toWeekly(points);
  const weeklyCloses = weekly.map((w) => w.close);
  const trendLong =
    weeklyCloses.length >= 20 ? detectTrend(weeklyCloses, ref, 20, 50) : "neutre";

  // Niveaux techniques : seulement les 6 derniers mois
  const techCloses = closes.slice(-TECH_DAYS);

  // Place dans chaque fourchette : selon la nervosité de la crypto
  // (1,5 %/jour ou moins = début, 6 %/jour ou plus = fin). Après un choc
  // ou en marché extrême, on va vers la fin des fourchettes.
  const basePosition = stormMode
    ? 1
    : clamp((volatility - 0.015) / (0.06 - 0.015), 0, 1);
  // En tendance baissière, on rachète plus bas ; en hausse, on vend plus haut
  const buyPosition = clamp(basePosition + (trend === "baisse" ? 0.25 : 0), 0, 1);
  const sellPosition = clamp(basePosition + (trend === "hausse" ? 0.25 : 0), 0, 1);

  const swingLows = findSwings(techCloses, "low").filter((p) => p < ref);
  const swingHighs = findSwings(techCloses, "high").filter((p) => p > ref);

  // Zones de liquidité (chasse aux stops) : pas affichées, mais elles
  // servent de points d'ancrage pour les paliers quand elles tombent
  // dans une fourchette.
  const liquidity = findLiquidityZones(techCloses, ref, price, volatility);

  const buyPrices = pickBandLevels({
    from: ref,
    direction: -1,
    position: buyPosition,
    anchors: [
      ...swingLows,
      ...(liquidity.below ? [liquidity.below.price] : []),
    ],
  });
  const sellPrices = pickBandLevels({
    from: ref,
    direction: 1,
    position: sellPosition,
    anchors: [
      ...swingHighs,
      ...(liquidity.above ? [liquidity.above.price] : []),
    ],
  });

  // --- Niveaux majeurs du marché (vue d'ensemble, bougies hebdomadaires) ---
  // Un plancher (ou plafond) de semaine : le plus bas (ou plus haut) des
  // 3 semaines avant et des 3 semaines après.
  const floors = clusterPivots(findPivots(weekly, "low", 3), "low");
  const ceilings = clusterPivots(findPivots(weekly, "high", 3), "high");
  const { yearLow, yearHigh } = yearExtremes(points);

  const describeMajor = (pick) => ({
    price: round(pick.price),
    distancePercent: round(((pick.price - price) / price) * 100, 1),
    origin: pick.origin,
    date: pick.date ?? null,
    isYearLevel: Boolean(pick.isYearLevel),
    isEstimate: pick.origin === "capitulation estimée" || pick.origin === "projection",
  });

  const majorLevels = {
    below: pickRealLevels({
      ref,
      price,
      side: "below",
      clusters: floors,
      otherClusters: ceilings,
      yearExtreme: yearLow,
      otherYearExtreme: yearHigh,
      yearLow,
      yearHigh,
      firstMinGap: MAJOR_FIRST_MIN_GAP,
      estimateLabel: "capitulation estimée",
    }).map(describeMajor),
    above: pickRealLevels({
      ref,
      price,
      side: "above",
      clusters: ceilings,
      otherClusters: floors,
      yearExtreme: yearHigh,
      otherYearExtreme: yearLow,
      yearLow,
      yearHigh,
      firstMinGap: MAJOR_FIRST_MIN_GAP,
      estimateLabel: "projection",
    }).map(describeMajor),
  };

  const buyLabels = ["moyen", "bon", "meilleur"];
  const sellLabels = ["premier", "deuxième", "troisième"];

  // Étoile : le palier du tableau tombe sur un vrai niveau majeur
  // (les estimations / projections ne comptent pas)
  const realMajors = [...majorLevels.below, ...majorLevels.above].filter(
    (m) => !m.isEstimate
  );
  const isClose = (a, b) => Math.abs(a - b) / b <= STAR_TOLERANCE;
  const hasStar = (p) => realMajors.some((m) => isClose(p, m.price));

  const buyLevels = buyPrices.map((p, i) => ({
    label: buyLabels[i],
    price: round(p),
    distancePercent: round(((p - price) / price) * 100, 1),
    reached: price <= p,
    star: hasStar(p),
  }));
  const sellLevels = sellPrices.map((p, i) => ({
    label: sellLabels[i],
    price: round(p),
    distancePercent: round(((p - price) / price) * 100, 1),
    reached: price >= p,
    star: hasStar(p),
  }));

  // Les niveaux majeurs qui correspondent à un palier du tableau ont
  // aussi leur étoile
  const tablePrices = [...buyPrices, ...sellPrices];
  ["below", "above"].forEach((side) => {
    majorLevels[side] = majorLevels[side].map((m) => ({
      ...m,
      star: !m.isEstimate && tablePrices.some((p) => isClose(p, m.price)),
    }));
  });

  // Données des mini graphiques de tendance
  const sparkShort = closes.slice(-SPARK_DAYS).map((v) => round(v));
  const sparkLong = weeklyCloses.slice(-SPARK_WEEKS).map((v) => round(v));

  return {
    status: "ok",
    stormMode: Boolean(stormMode),
    trend, // tendance court terme (bougies journalières)
    trendLong, // tendance long terme (bougies hebdomadaires)
    sparkShort, // prix des 30 derniers jours (mini graphique)
    sparkLong, // prix des 26 dernières semaines (mini graphique)
    measures: {
      table: "bougies journalières, 6 derniers mois",
      major: "bougies hebdomadaires, tout l'historique",
    },
    volatilityPercent: round(volatility * 100, 1),
    usualVolatilityPercent: round(usualVolatility * 100, 2),
    referencePrice: round(ref),
    buyLevels,
    sellLevels,
    majorLevels,
    yearLow: yearLow ? { price: round(yearLow.price), date: yearLow.date } : null,
    yearHigh: yearHigh ? { price: round(yearHigh.price), date: yearHigh.date } : null,
    liquidity,
    explanation:
      `Tendance : ${trend}. Le marché bouge d'environ ${round(volatility * 100, 1)} % par jour. ` +
      `Rachat conseillé à ${buyLevels.map((l) => formatPrice(l.price)).join(" / ")}, ` +
      `vente conseillée à ${sellLevels.map((l) => formatPrice(l.price)).join(" / ")}.`,
  };
}

// ------------------------------------------------------------
// Lecture de l'historique : [date, clôture] ou [date, clôture, haut, bas],
// ou simplement des nombres (clôtures).
// ------------------------------------------------------------
function parsePoints(history) {
  if (!Array.isArray(history)) return [];
  return sanitizePoints(
    history
    .map((h) => {
      if (Array.isArray(h)) {
        const close = toNumber(h[1]);
        const high = toNumber(h[2]);
        const low = toNumber(h[3]);
        return {
          t: toNumber(h[0]),
          close,
          high: high !== null && high > 0 ? high : close,
          low: low !== null && low > 0 ? low : close,
        };
      }
      const close = toNumber(h?.price ?? h);
      return { t: null, close, high: close, low: close };
    })
    .filter((p) => p.close !== null && p.close > 0)
  );
}

// ------------------------------------------------------------
// Nettoyage de l'historique : les sources gratuites (surtout les
// petits marchés sur la blockchain) contiennent parfois des prix
// aberrants (ex. 682 $ pour un jeton qui vaut 37 $). On les écarte :
//  1. un prix de clôture plus de 2 fois trop haut (ou trop bas) par
//     rapport aux 7 jours AVANT et aux 7 jours APRÈS est une erreur :
//     il est remplacé par le prix normal. Un vrai krach dure, lui :
//     les jours suivants le confirment, donc il est gardé.
//  2. une mèche (plus haut / plus bas du jour) à plus de 50 % du prix
//     de clôture est supprimée (ramenée à ce prix) : ce n'est pas un
//     niveau que le marché a vraiment tenu.
// ------------------------------------------------------------
const OUTLIER_RATIO = 2;
const OUTLIER_WINDOW = 7;
const WICK_LIMIT = 1.5;

function sanitizePoints(points) {
  const closes = points.map((p) => p.close);

  const cleaned = points.map((p, i) => {
    const before = closes.slice(Math.max(0, i - OUTLIER_WINDOW), i);
    const after = closes.slice(i + 1, i + 1 + OUTLIER_WINDOW);
    let close = p.close;

    if (before.length >= 3 && after.length >= 3) {
      const medBefore = median(before);
      const medAfter = median(after);
      const isOff = (ref) =>
        close / ref > OUTLIER_RATIO || ref / close > OUTLIER_RATIO;
      // Les deux côtés sont d'accord entre eux, et le point est loin des deux
      const sidesAgree =
        Math.max(medBefore, medAfter) / Math.min(medBefore, medAfter) <= 1.3;
      if (sidesAgree && isOff(medBefore) && isOff(medAfter)) {
        close = (medBefore + medAfter) / 2;
        // Toute la journée était fausse : plus haut et plus bas aussi
        return { ...p, close, high: close, low: close };
      }
    }

    return { ...p, close };
  });

  return cleaned.map((p, i) => {
    const previous = i > 0 ? cleaned[i - 1].close : p.close;
    const top = Math.max(p.close, previous);
    const bottom = Math.min(p.close, previous);
    return {
      ...p,
      // Mèche aberrante : supprimée (ramenée au prix du jour)
      high: p.high > top * WICK_LIMIT ? top : Math.max(p.close, p.high),
      low: p.low < bottom / WICK_LIMIT ? bottom : Math.min(p.close, p.low),
    };
  });
}

// ------------------------------------------------------------
// Bougies hebdomadaires : on regroupe les jours par semaine
// (plus haut, plus bas et dernier prix de la semaine).
// Sans dates, on regroupe simplement par paquets de 7 jours.
// ------------------------------------------------------------
const WEEK_MS = 7 * 24 * 60 * 60 * 1000;

function toWeekly(points) {
  const weeks = [];
  const hasDates = points.length > 0 && points.every((p) => p.t !== null);
  points.forEach((p, i) => {
    const key = hasDates ? Math.floor(p.t / WEEK_MS) : Math.floor(i / 7);
    const last = weeks[weeks.length - 1];
    if (last && last.key === key) {
      last.close = p.close;
      last.t = p.t;
      last.high = Math.max(last.high, p.high);
      last.low = Math.min(last.low, p.low);
    } else {
      weeks.push({ key, t: p.t, close: p.close, high: p.high, low: p.low });
    }
  });
  return weeks;
}

function median(values) {
  const sorted = [...values].sort((a, b) => a - b);
  const m = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[m] : (sorted[m - 1] + sorted[m]) / 2;
}

// ------------------------------------------------------------
// Planchers (ou plafonds) marquants : le plus bas (ou le plus haut) des
// 5 jours avant et des 5 jours après. On mesure aussi la "réaction" :
// de combien le prix est reparti dans les 15 jours suivants.
// ------------------------------------------------------------
function findPivots(points, kind, window = 5) {
  const pivots = [];
  const value = (p) => (kind === "low" ? p.low : p.high);

  for (let i = 0; i < points.length; i += 1) {
    const from = Math.max(0, i - window);
    const to = Math.min(points.length - 1, i + window);
    // Pas assez de jours après : on ne peut pas encore juger (sauf les
    // tout derniers jours, ignorés)
    if (i + window > points.length - 1) continue;

    let isPivot = true;
    for (let j = from; j <= to; j += 1) {
      if (j === i) continue;
      if (kind === "low" ? value(points[j]) < value(points[i]) : value(points[j]) > value(points[i])) {
        isPivot = false;
        break;
      }
    }
    if (!isPivot) continue;

    const after = points.slice(i + 1, i + 16).map((p) => p.close);
    const reaction =
      after.length === 0
        ? 0
        : kind === "low"
        ? Math.max(...after) / value(points[i]) - 1
        : 1 - Math.min(...after) / value(points[i]);

    pivots.push({ price: value(points[i]), date: points[i].t, reaction });
  }

  return pivots;
}

// Regroupe les planchers (ou plafonds) proches (à moins de 3 %) :
// un prix touché plusieurs fois est un niveau plus solide.
function clusterPivots(pivots, kind) {
  const sorted = [...pivots].sort((a, b) => a.price - b.price);
  const clusters = [];

  sorted.forEach((p) => {
    const last = clusters[clusters.length - 1];
    if (last && (p.price - last.min) / last.min <= CLUSTER_TOLERANCE) {
      last.members.push(p);
      last.min = Math.min(last.min, p.price);
      last.max = Math.max(last.max, p.price);
    } else {
      clusters.push({ min: p.price, max: p.price, members: [p] });
    }
  });

  return clusters
    .map((c) => {
      const touches = c.members.length;
      const reaction = Math.max(...c.members.map((m) => m.reaction));
      const dates = c.members.map((m) => m.date).filter((d) => d !== null);
      return {
        // Le prix extrême du groupe : celui que le marché a vraiment touché
        price: kind === "low" ? c.min : c.max,
        touches,
        reaction,
        date: dates.length ? Math.max(...dates) : null,
        score: touches + Math.min(reaction / 0.1, 3),
      };
    })
    // Niveau "marquant" : touché 2 fois, ou forte réaction (10 % et plus)
    .filter((c) => c.score >= 2);
}

// Plus bas et plus haut des 12 derniers mois, avec leur date
function yearExtremes(points) {
  const lastTime = points[points.length - 1]?.t;
  const recent =
    lastTime !== null && lastTime !== undefined
      ? points.filter((p) => p.t !== null && lastTime - p.t <= YEAR_DAYS * DAY_MS)
      : points.slice(-YEAR_DAYS);

  if (recent.length === 0) return { yearLow: null, yearHigh: null };

  let low = recent[0];
  let high = recent[0];
  recent.forEach((p) => {
    if (p.low < low.low) low = p;
    if (p.high > high.high) high = p;
  });

  return {
    yearLow: { price: low.low, date: low.t },
    yearHigh: { price: high.high, date: high.t },
  };
}

// ------------------------------------------------------------
// Choisit les 3 prochains niveaux réels d'un côté du prix.
// ------------------------------------------------------------
function pickRealLevels({
  ref: openingRef,
  price: livePrice,
  side,
  clusters,
  otherClusters = [],
  yearExtreme,
  otherYearExtreme,
  yearLow,
  yearHigh,
  firstMinGap = MAJOR_FIRST_MIN_GAP,
  estimateLabel = "projection",
}) {
  const below = side === "below";
  // Point de départ : le prix d'ouverture du jour ou le prix actuel, le
  // plus avancé des deux du côté regardé. Ainsi, après une hausse dans la
  // journée, un niveau déjà presque atteint (ex. +0,8 %) n'est pas montré :
  // les 3 % minimum se mesurent depuis le prix actuel.
  const live = Number.isFinite(livePrice) && livePrice > 0 ? livePrice : openingRef;
  const ref = below ? Math.min(openingRef, live) : Math.max(openingRef, live);
  const gapFromRef = (p) => (below ? (ref - p) / ref : (p - ref) / ref);

  // Candidats : planchers/plafonds marquants du bon côté du prix
  let candidates = [
    ...clusters
      .filter((c) => (below ? c.price < ref : c.price > ref))
      .map((c) => ({
        price: c.price,
        date: c.date,
        origin: below ? "plancher" : "plafond",
        isYearLevel: false,
      })),
    ...otherClusters
      .filter((c) => (below ? c.price < ref : c.price > ref))
      .map((c) => ({
        price: c.price,
        date: c.date,
        origin: below ? "ancien plafond" : "ancien plancher",
        isYearLevel: false,
      })),
  ];

  // Le plus haut de 12 mois passé sous le prix (ou le plus bas passé
  // au-dessus) est aussi un niveau réel
  if (
    otherYearExtreme &&
    (below ? otherYearExtreme.price < ref : otherYearExtreme.price > ref)
  ) {
    candidates.push({
      price: otherYearExtreme.price,
      date: otherYearExtreme.date,
      origin: below ? "ancien plus haut 12 mois" : "ancien plus bas 12 mois",
      isYearLevel: false,
    });
  }

  // Doublons (niveaux à moins de 3 % l'un de l'autre) : on garde le plus
  // significatif (12 mois, puis planchers/plafonds du bon côté)
  const priority = (c) =>
    c.isYearLevel
      ? 0
      : c.origin.includes("12 mois")
      ? 1
      : c.origin.startsWith("ancien")
      ? 3
      : 2;
  candidates.sort((a, b) => priority(a) - priority(b));
  candidates = candidates.filter(
    (c, i) =>
      !candidates
        .slice(0, i)
        .some((d) => Math.abs(d.price - c.price) / c.price <= CLUSTER_TOLERANCE)
  );

  // Le plus bas / plus haut de 12 mois est toujours candidat ; il remplace
  // les niveaux trop proches de lui (même zone de prix)
  if (yearExtreme && (below ? yearExtreme.price < ref : yearExtreme.price > ref)) {
    candidates = candidates.filter(
      (c) => Math.abs(c.price - yearExtreme.price) / yearExtreme.price > CLUSTER_TOLERANCE
    );
    candidates.push({
      price: yearExtreme.price,
      date: yearExtreme.date,
      origin: below ? "plus bas 12 mois" : "plus haut 12 mois",
      isYearLevel: true,
    });
  }

  // Du plus proche au plus éloigné du prix
  candidates.sort((a, b) => gapFromRef(a.price) - gapFromRef(b.price));

  const picks = [];
  candidates.forEach((c) => {
    if (picks.length >= 3) return;
    const previous = picks[picks.length - 1];
    if (!previous) {
      if (gapFromRef(c.price) >= firstMinGap) picks.push(c);
      return;
    }
    // 6 % minimum entre deux paliers (mesuré entre les deux paliers)
    if (Math.abs(c.price - previous.price) / previous.price >= BETWEEN_LEVELS_MIN_GAP) {
      picks.push(c);
    }
  });

  // (Le plus bas / plus haut de 12 mois n'est plus forcé à la 3e place :
  // il chassait les vrais niveaux intermédiaires. Il apparaît quand il fait
  // partie des 3 prochains niveaux, et reste surveillé pour les alertes.)

  // Pas assez de niveaux réels (prix à ses plus bas / plus hauts) :
  // projection à partir de l'amplitude des 12 derniers mois
  // (méthode classique des extensions : +27 % puis +62 % de l'amplitude)
  if (picks.length < 3) {
    const start = picks.length
      ? picks[picks.length - 1].price
      : below
      ? Math.min(ref, yearLow?.price ?? ref)
      : Math.max(ref, yearHigh?.price ?? ref);
    // Amplitude de l'année, limitée à la moitié du prix de départ pour que
    // la projection reste raisonnable
    const fullRange =
      yearLow && yearHigh && yearHigh.price > yearLow.price
        ? yearHigh.price - yearLow.price
        : ref * 0.3;
    const range = Math.min(fullRange, start * 0.5);

    const extensions = [0.272, 0.618, 1, 1.618, 2.618];
    let k = 0;
    let guard = 0;
    while (picks.length < 3 && guard < 20) {
      guard += 1;
      const previous = picks[picks.length - 1]?.price ?? ref;
      let candidate =
        k < extensions.length
          ? below
            ? start - range * extensions[k]
            : start + range * extensions[k]
          : below
          ? previous * 0.75
          : previous * 1.3;
      k += 1;

      // Pour une baisse, une projection sous zéro n'a pas de sens
      if (below && candidate <= previous * 0.2) candidate = previous * 0.75;

      const okFirst =
        picks.length > 0 || gapFromRef(candidate) >= Math.max(firstMinGap, 0.08);
      const okGap =
        picks.length === 0 ||
        ((below ? candidate < previous : candidate > previous) &&
          Math.abs(candidate - previous) / previous >= BETWEEN_LEVELS_MIN_GAP);
      const rightSide = below ? candidate < ref : candidate > ref;

      if (okFirst && okGap && rightSide && candidate > 0) {
        picks.push({
          price: candidate,
          date: null,
          origin: estimateLabel,
          isYearLevel: false,
        });
      }
    }
  }

  return picks;
}

// ------------------------------------------------------------
// Zones de liquidité : là où le marché risque d'aller "chercher" les
// positions (stop-loss, ordres en attente) avant de repartir.
//  - sous les anciens planchers (stops des acheteurs) ;
//  - au-dessus des anciens plafonds (stops des vendeurs) ;
//  - plus un plancher/plafond a été touché souvent, plus la zone est forte ;
//  - un chiffre rond tout près renforce la zone.
// C'est une estimation à partir des prix : les vraies cartes de
// liquidation (Coinglass…) pourront être ajoutées plus tard.
// ------------------------------------------------------------
function findLiquidityZones(closes, ref, price, volatility) {
  const vol = Math.max(volatility, 0.01);
  const tolerance = ref * vol;
  const maxDistance = ref * 0.25; // on ne regarde pas à plus de 25 %

  const below = pickLiquidity({
    points: findSwings(closes, "low", 2).filter(
      (p) => p < ref && ref - p <= maxDistance
    ),
    fallback: Math.min(...closes),
    side: "below",
    ref,
    tolerance,
    vol,
    maxDistance,
  });

  const above = pickLiquidity({
    points: findSwings(closes, "high", 2).filter(
      (p) => p > ref && p - ref <= maxDistance
    ),
    fallback: Math.max(...closes),
    side: "above",
    ref,
    tolerance,
    vol,
    maxDistance,
  });

  const describe = (zone) => {
    if (!zone) return null;
    const distance = (zone.price - price) / price;
    return {
      price: round(zone.price),
      strength: zone.strength,
      touches: zone.touches,
      distancePercent: round(distance * 100, 1),
      // "proche" = à moins de 1 % (ou d'une demi-journée de mouvement)
      near: Math.abs(distance) <= Math.max(0.01, vol * 0.5),
    };
  };

  return { below: describe(below), above: describe(above) };
}

function pickLiquidity({ points, fallback, side, ref, tolerance, vol, maxDistance }) {
  // Regroupe les planchers (ou plafonds) proches les uns des autres
  const sorted = [...points].sort((a, b) => a - b);
  const clusters = [];
  sorted.forEach((p) => {
    const last = clusters[clusters.length - 1];
    if (last && p - last.max <= tolerance) {
      last.max = p;
      last.min = Math.min(last.min, p);
      last.touches += 1;
    } else {
      clusters.push({ min: p, max: p, touches: 1 });
    }
  });

  const roundStep = 0.5 * 10 ** (Math.floor(Math.log10(ref)) - 1);

  const scored = clusters.map((c) => {
    const level = side === "below" ? c.min : c.max;
    const nearestRound = Math.round(level / roundStep) * roundStep;
    const roundBonus = Math.abs(level - nearestRound) <= tolerance * 0.5 ? 1 : 0;
    const distancePenalty = Math.abs(level - ref) / ref; // préfère les zones proches
    return {
      level,
      touches: c.touches,
      score: c.touches + roundBonus - distancePenalty * 4,
      raw: c.touches + roundBonus,
    };
  });

  let best = scored.sort((a, b) => b.score - a.score)[0];

  if (!best) {
    // Pas d'ancien plancher/plafond proche : le plus bas (ou plus haut)
    // des 90 jours s'il est à moins de 25 %, sinon le chiffre rond le
    // plus proche (beaucoup d'ordres y sont placés).
    const fallbackIsClose =
      (side === "below" ? fallback < ref : fallback > ref) &&
      Math.abs(fallback - ref) <= maxDistance;

    if (fallbackIsClose) {
      best = { level: fallback, touches: 1, raw: 1 };
    } else {
      const level =
        side === "below"
          ? Math.floor((ref * (1 - vol)) / roundStep) * roundStep
          : Math.ceil((ref * (1 + vol)) / roundStep) * roundStep;
      if (!(level > 0)) return null;
      best = { level, touches: 0, raw: 1 };
    }
  }

  // Les stops sont placés juste au-delà du plancher / plafond
  const offset = 0.3 * vol;
  const zonePrice =
    side === "below" ? best.level * (1 - offset) : best.level * (1 + offset);

  return {
    price: zonePrice,
    touches: best.touches,
    strength: best.raw >= 3 ? "forte" : best.raw >= 2 ? "moyenne" : "faible",
  };
}

// ------------------------------------------------------------
// Choisit 3 paliers dans les fourchettes 10-18 %, 18-28 %, 28-40 %.
// Dans chaque fourchette : un ancien plancher/plafond du marché s'il y en
// a un (le plus proche de la cible), sinon la cible elle-même.
// ------------------------------------------------------------
function pickBandLevels({ from, direction, position, anchors }) {
  const levels = [];

  LEVEL_BANDS.forEach(([low, high]) => {
    const targetGap = low + position * (high - low);
    const target = from * (1 + direction * targetGap);
    const previous = levels[levels.length - 1];

    const candidate = anchors
      .filter((a) => {
        const gap = Math.abs(a - from) / from;
        return gap >= low && gap <= high;
      })
      // au moins 7 % d'écart avec le palier précédent
      .filter(
        (a) => previous === undefined || Math.abs(a - previous) / from >= TECH_MIN_GAP
      )
      .sort((a, b) => Math.abs(a - target) - Math.abs(b - target))[0];

    let level = candidate ?? target;
    // Sans ancrage, la cible elle-même doit aussi garder 7 % d'écart
    if (
      candidate === undefined &&
      previous !== undefined &&
      Math.abs(level - previous) / from < TECH_MIN_GAP
    ) {
      level = previous + direction * from * TECH_MIN_GAP;
    }
    levels.push(level);
  });

  return levels;
}

// Points bas (ou hauts) marquants : plus bas (ou plus haut) que les 3 jours
// avant et les 3 jours après.
function findSwings(closes, kind, window = 3) {
  const swings = [];
  for (let i = window; i < closes.length - window; i += 1) {
    const slice = closes.slice(i - window, i + window + 1);
    const value = closes[i];
    if (kind === "low" && value === Math.min(...slice)) swings.push(value);
    if (kind === "high" && value === Math.max(...slice)) swings.push(value);
  }
  return swings;
}

// Variation "typique" d'un jour à l'autre sur les N derniers jours.
// On prend la valeur du milieu (médiane) et pas la moyenne : un seul jour
// de krach ne gonfle pas la nervosité pendant deux semaines.
function dailyVolatility(closes, days) {
  const recent = closes.slice(-(days + 1));
  const moves = [];
  for (let i = 1; i < recent.length; i += 1) {
    moves.push(Math.abs(recent[i] - recent[i - 1]) / recent[i - 1]);
  }
  const sorted = moves.sort((a, b) => a - b);
  const m = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[m] : (sorted[m - 1] + sorted[m]) / 2;
}

// Compare le prix à sa moyenne récente et à sa moyenne plus longue
// (20 et 50 jours pour le court terme, 20 et 50 semaines pour le long terme).
// Prix au-dessus d'une moyenne qui monte = hausse ; l'inverse = baisse ;
// sinon le marché hésite = neutre.
function detectTrend(closes, price, short = 20, long = 50) {
  const avgShort = average(closes.slice(-short));
  const avgLong = average(closes.slice(-long));
  if (price > avgShort && avgShort > avgLong) return "hausse";
  if (price < avgShort && avgShort < avgLong) return "baisse";
  return "neutre";
}

// Prix de clôture, une fois les prix aberrants écartés
function cleanHistory(history) {
  return parsePoints(history).map((p) => p.close);
}

function emptyResult(status, reason) {
  return {
    status,
    stormMode: false,
    trend: null,
    trendLong: null,
    sparkShort: [],
    sparkLong: [],
    measures: null,
    volatilityPercent: null,
    usualVolatilityPercent: null,
    referencePrice: null,
    buyLevels: [],
    sellLevels: [],
    majorLevels: { below: [], above: [] },
    yearLow: null,
    yearHigh: null,
    liquidity: { below: null, above: null },
    explanation: reason,
  };
}

function toNumber(value) {
  if (value === null || value === undefined || value === "") return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

function average(values) {
  return values.reduce((s, v) => s + v, 0) / values.length;
}

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

// Arrondi adapté : beaucoup de décimales pour les petits prix (0,2797 $),
// peu pour les gros (1 414,65 $).
function round(value, decimals) {
  const d = decimals ?? (value >= 100 ? 2 : value >= 1 ? 3 : 6);
  const f = 10 ** d;
  return Math.round(value * f) / f;
}

function formatPrice(value) {
  return `${round(value)} $`;
}

// ============================================================
// Paliers PROVISOIRES — dernier recours
// ------------------------------------------------------------
// Quand aucune source ne connaît l'historique d'une crypto, on place
// quand même des paliers à partir du mouvement des dernières 24 heures.
// C'est moins précis (pas d'anciens planchers ni plafonds), donc la
// carte l'indique. Pendant ce temps, l'appli enregistre chaque jour
// son propre prix : au bout de 20 jours, les vrais paliers prennent
// le relais.
// ============================================================
export function computeProvisionalLevels({
  currentPrice,
  change24hPercent,
  mode = "hold",
} = {}) {
  const price = toNumber(currentPrice);

  if (price === null || price <= 0) {
    return { ...emptyResult("prix_absent", "Prix actuel absent ou invalide."), provisional: true };
  }

  const change = toNumber(change24hPercent) ?? 0;
  // Prix d'il y a 24 heures : il bouge lentement, donc les paliers
  // restent à peu près fixes et le prix peut les atteindre.
  const ref = change > -99 ? price / (1 + change / 100) : price;
  const volatility = clamp((Math.abs(change) / 100) * 0.6, 0.015, 0.15);
  const trend = change > 3 ? "hausse" : change < -3 ? "baisse" : "neutre";

  const basePosition = clamp((volatility - 0.015) / (0.06 - 0.015), 0, 1);
  const buyPrices = pickBandLevels({
    from: ref,
    direction: -1,
    position: clamp(basePosition + (trend === "baisse" ? 0.25 : 0), 0, 1),
    anchors: [],
  });
  const sellPrices = pickBandLevels({
    from: ref,
    direction: 1,
    position: clamp(basePosition + (trend === "hausse" ? 0.25 : 0), 0, 1),
    anchors: [],
  });

  const describe = (p, label, isBuy) => ({
    label,
    price: round(p),
    distancePercent: round(((p - price) / price) * 100, 1),
    reached: isBuy ? price <= p : price >= p,
  });

  // Liquidité : faute d'historique, on prend les chiffres ronds proches
  const roundStep = 0.5 * 10 ** (Math.floor(Math.log10(ref)) - 1);
  const belowRound =
    Math.floor((Math.min(ref, price) * (1 - volatility)) / roundStep) * roundStep;
  const aboveRound =
    Math.ceil((Math.max(ref, price) * (1 + volatility)) / roundStep) * roundStep;
  const liquidityZone = (p) => {
    const distance = (p - price) / price;
    return {
      price: round(p),
      strength: "faible",
      touches: 0,
      distancePercent: round(distance * 100, 1),
      near: Math.abs(distance) <= Math.max(0.01, volatility * 0.5),
    };
  };

  return {
    status: "ok",
    provisional: true,
    stormMode: false,
    trend,
    trendLong: "neutre",
    sparkShort: [],
    sparkLong: [],
    measures: null,
    volatilityPercent: round(volatility * 100, 1),
    usualVolatilityPercent: round(volatility * 100, 2),
    referencePrice: round(ref),
    buyLevels: buyPrices.map((p, i) => describe(p, ["moyen", "bon", "meilleur"][i], true)),
    sellLevels: sellPrices.map((p, i) => describe(p, ["premier", "deuxième", "troisième"][i], false)),
    majorLevels: { below: [], above: [] },
    yearLow: null,
    yearHigh: null,
    liquidity: {
      below: belowRound > 0 && belowRound < price ? liquidityZone(belowRound) : null,
      above: aboveRound > price ? liquidityZone(aboveRound) : null,
    },
    explanation:
      "Paliers provisoires : pas encore assez d'historique pour cette crypto.",
  };
}
