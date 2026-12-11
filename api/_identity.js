// Contrôle d'identité d'un jeton (partagé entre server.js et Vercel).
//
// Le problème : sur CoinGecko, plusieurs fiches peuvent porter le même
// nom ou le même symbole (ex. deux « iShares Silver Trust xStock »).
// Si la position est liée à la mauvaise fiche, l'appli affiche un faux
// prix.
//
// La méthode :
//   1. chercher sur CoinGecko toutes les fiches avec le même symbole ;
//   2. lire leur prix et la taille de leur marché ;
//   3. comparer avec les prix réels des échanges (DexScreener) ;
//   4. garder la fiche confirmée, mais seulement si elle porte le même
//      nom que la fiche actuelle (on ne remplace jamais une crypto par
//      une crypto différente).

const COINGECKO = "https://api.coingecko.com/api/v3";

// Écart toléré entre CoinGecko et un échange pour dire « c'est le même jeton »
const SAME_PRICE_TOLERANCE = 0.15;

// Liquidité minimale d'un échange pour qu'il compte comme preuve
const MIN_DEX_LIQUIDITY_USD = 5000;

function normalizeName(value) {
  return String(value || "")
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "");
}

function sameName(a, b) {
  const x = normalizeName(a);
  const y = normalizeName(b);
  if (!x || !y) return false;
  return x === y || x.includes(y) || y.includes(x);
}

async function fetchJson(url, headers = {}) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 10000);

  try {
    const response = await fetch(url, {
      headers: { Accept: "application/json", ...headers },
      signal: controller.signal,
    });

    if (!response.ok) {
      return { error: `HTTP ${response.status}` };
    }

    return { data: await response.json() };
  } catch (error) {
    return { error: error?.name === "AbortError" ? "délai dépassé" : String(error) };
  } finally {
    clearTimeout(timer);
  }
}

export function readIdentityQuery(query = {}) {
  return {
    symbol: String(query.symbol || "").trim().toUpperCase(),
    current: String(query.current || "").trim().toLowerCase(),
  };
}

export async function findTokenIdentity(
  { symbol, current },
  { coinGeckoApiKey = "" } = {}
) {
  const notes = [];
  const cgHeaders = coinGeckoApiKey
    ? { "x-cg-demo-api-key": coinGeckoApiKey }
    : {};

  if (!symbol) {
    return { decision: "inconnu", id: current || null, notes: ["symbole manquant"] };
  }

  // 1. Toutes les fiches CoinGecko avec ce symbole
  const search = await fetchJson(
    `${COINGECKO}/search?query=${encodeURIComponent(symbol)}`,
    cgHeaders
  );

  if (search.error) {
    notes.push(`recherche CoinGecko : ${search.error}`);
  }

  let ids = (search.data?.coins || [])
    .filter((coin) => String(coin?.symbol || "").toUpperCase() === symbol)
    .map((coin) => String(coin.id));

  if (current && !ids.includes(current)) {
    ids.unshift(current);
  }

  ids = [...new Set(ids)].slice(0, 15);

  if (ids.length === 0) {
    return { decision: "inconnu", id: current || null, notes };
  }

  // 2. Prix et taille du marché de chaque fiche
  const markets = await fetchJson(
    `${COINGECKO}/coins/markets?vs_currency=usd&ids=${encodeURIComponent(
      ids.join(",")
    )}`,
    cgHeaders
  );

  if (markets.error) {
    notes.push(`prix CoinGecko : ${markets.error}`);
    return { decision: "inconnu", id: current || null, notes };
  }

  const candidates = (Array.isArray(markets.data) ? markets.data : [])
    .map((coin) => ({
      id: String(coin.id),
      name: String(coin.name || ""),
      price: Number(coin.current_price),
      marketCap: Number(coin.market_cap) || 0,
      volume: Number(coin.total_volume) || 0,
    }))
    .filter((coin) => coin.price > 0);

  // 3. Prix réels sur les échanges (DexScreener, par le symbole)
  const dex = await fetchJson(
    `https://api.dexscreener.com/latest/dex/search?q=${encodeURIComponent(symbol)}`
  );

  if (dex.error) {
    notes.push(`DexScreener : ${dex.error}`);
  }

  const dexPrices = (dex.data?.pairs || [])
    .filter(
      (pair) =>
        String(pair?.baseToken?.symbol || "").toUpperCase() === symbol &&
        Number(pair?.priceUsd) > 0 &&
        Number(pair?.liquidity?.usd || 0) >= MIN_DEX_LIQUIDITY_USD
    )
    .map((pair) => Number(pair.priceUsd));

  candidates.forEach((coin) => {
    coin.confirmations = dexPrices.filter(
      (price) => Math.abs(price - coin.price) / coin.price <= SAME_PRICE_TOLERANCE
    ).length;
  });

  const currentCoin = candidates.find((coin) => coin.id === current);
  const summary = candidates.map(
    ({ id, name, price, marketCap, confirmations }) => ({
      id,
      name,
      price,
      marketCap,
      confirmations,
    })
  );

  // La fiche actuelle est confirmée : on ne touche à rien
  if (currentCoin && currentCoin.confirmations > 0) {
    return { decision: "garder", id: current, candidates: summary, notes };
  }

  // On ne remplace que par une fiche qui porte le même nom
  const referenceName = currentCoin?.name || "";
  const sameNamed = candidates.filter(
    (coin) => coin.id !== current && sameName(coin.name, referenceName)
  );

  // 4a. Une fiche du même nom est confirmée par les échanges
  const confirmed = sameNamed
    .filter((coin) => coin.confirmations > 0)
    .sort((a, b) => b.marketCap - a.marketCap || b.volume - a.volume);

  if (confirmed[0]) {
    return {
      decision: "remplacer",
      id: confirmed[0].id,
      reason: "prix confirmé par les échanges",
      candidates: summary,
      notes,
    };
  }

  // 4b. Pas de preuve des échanges : une fiche du même nom avec un
  // marché au moins 5 fois plus gros que la fiche actuelle
  const biggest = [...sameNamed].sort((a, b) => b.marketCap - a.marketCap)[0];
  const currentCap = currentCoin?.marketCap || 0;

  if (biggest && biggest.marketCap > 0 && biggest.marketCap >= 5 * currentCap) {
    return {
      decision: "remplacer",
      id: biggest.id,
      reason: "marché nettement plus gros",
      candidates: summary,
      notes,
    };
  }

  return { decision: "inconnu", id: current || null, candidates: summary, notes };
}
