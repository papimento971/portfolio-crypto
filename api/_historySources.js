// ============================================================
// api/_historySources.js — Historique des prix, plusieurs sources
// ------------------------------------------------------------
// Utilisé par api/history.js (Vercel, téléphone) ET par server.js
// (ordinateur), pour qu'ils fassent exactement la même chose.
// Le "_" au début du nom empêche Vercel d'en faire une adresse.
//
// On essaie les sources l'une après l'autre :
//   1. Binance       (avec le symbole, ex. ETH -> paire ETHUSDT) :
//                    jusqu'à 2000 jours, avec le plus haut et le plus bas
//                    de chaque journée (les vrais planchers/plafonds)
//   2. CoinGecko     (avec l'identifiant de la crypto) : 365 jours maximum
//                    en version gratuite, clôtures seulement
//   3. GeckoTerminal (avec l'adresse du jeton sur la blockchain)
// La première qui répond avec au moins 20 jours gagne.
// (L'appli vérifie que l'historique Binance correspond bien à la crypto :
//  sinon elle redemande avec exclude=binance.)
//
// Format rendu : { source, prices: [[date en ms, clôture, plus haut, plus bas], ...] }
// (plus haut / plus bas absents pour CoinGecko), du plus ancien au plus
// récent ; le dernier point = aujourd'hui (en cours).
// ============================================================

const MIN_DAYS = 20;
const MAX_DAYS = 2000; // environ 5 ans et demi (Binance)

// Noms des réseaux : CoinGecko -> GeckoTerminal
const GECKOTERMINAL_NETWORKS = {
  ethereum: "eth",
  "binance-smart-chain": "bsc",
  "polygon-pos": "polygon_pos",
  solana: "solana",
  base: "base",
  "arbitrum-one": "arbitrum",
  "optimistic-ethereum": "optimism",
  avalanche: "avax",
};

export function readHistoryQuery(query = {}) {
  const clean = (value, pattern) => {
    const text = String(value ?? "").trim();
    return pattern.test(text) ? text : "";
  };

  const exclude = String(query.exclude ?? "")
    .split(",")
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);

  return {
    // En minuscules : certaines cryptos sont enregistrées avec une
    // majuscule (ex. "Grass"), alors que CoinGecko attend "grass".
    id: clean(String(query.id ?? "").toLowerCase(), /^[a-z0-9-]{1,100}$/),
    symbol: clean(query.symbol, /^[A-Za-z0-9]{1,20}$/).toUpperCase(),
    network: clean(query.network, /^[a-z0-9-]{1,50}$/),
    contract: clean(query.contract, /^[A-Za-z0-9]{20,80}$/),
    days: Math.min(MAX_DAYS, Math.max(MIN_DAYS + 1, Number(query.days) || 90)),
    exclude,
  };
}

export async function getDailyHistory(
  { id, symbol, network, contract, days = 90, exclude = [] },
  { coinGeckoApiKey = "" } = {}
) {
  const tried = [];

  // --- 1. Binance (bougies journalières, jusqu'à MAX_DAYS jours) ---
  // Binance rend 1000 jours au maximum par demande : pour voir plus loin
  // (les vrais anciens planchers), on remonte le temps page par page.
  if (symbol && !exclude.includes("binance")) {
    for (const quote of ["USDT", "USDC"]) {
      try {
        const candles = await fetchBinanceCandles(`${symbol}${quote}`, days + 1);
        // [heure d'ouverture, ouverture, haut, bas, clôture, ...]
        const prices = cleanPoints(
          candles.map((c) => [c[0], c[4], c[2], c[3]])
        );
        if (prices.length >= MIN_DAYS) return { source: "Binance", prices };
      } catch (error) {
        // on essaie la suite
      }
    }
    tried.push("Binance (paire introuvable)");
  }

  // --- 2. CoinGecko (365 jours maximum en version gratuite) ---
  if (id && !exclude.includes("coingecko")) {
    try {
      const headers = { Accept: "application/json" };
      if (coinGeckoApiKey) headers["x-cg-demo-api-key"] = coinGeckoApiKey;

      const response = await fetch(
        `https://api.coingecko.com/api/v3/coins/${id}/market_chart` +
          `?vs_currency=usd&days=${Math.min(365, days)}&interval=daily`,
        { headers }
      );

      if (response.ok) {
        const data = await response.json();
        const prices = cleanPoints(data?.prices);
        if (prices.length >= MIN_DAYS) return { source: "CoinGecko", prices };
        tried.push("CoinGecko (trop court)");
      } else {
        tried.push(`CoinGecko (${response.status})`);
      }
    } catch (error) {
      tried.push("CoinGecko (inaccessible)");
    }
  }

  // --- 3. GeckoTerminal (jetons sur la blockchain) ---
  const gtNetwork = GECKOTERMINAL_NETWORKS[network] || "";
  if (contract && gtNetwork && !exclude.includes("geckoterminal")) {
    try {
      const gtHeaders = { Accept: "application/json;version=20230302" };

      const poolsResponse = await fetch(
        `https://api.geckoterminal.com/api/v2/networks/${gtNetwork}` +
          `/tokens/${contract}/pools?page=1`,
        { headers: gtHeaders }
      );

      const pools = poolsResponse.ok ? await poolsResponse.json() : null;
      const poolAddress = pools?.data?.[0]?.attributes?.address;

      if (poolAddress) {
        const ohlcvResponse = await fetch(
          `https://api.geckoterminal.com/api/v2/networks/${gtNetwork}` +
            `/pools/${poolAddress}/ohlcv/day` +
            `?aggregate=1&limit=${Math.min(1000, days + 1)}&currency=usd&token=${contract}`,
          { headers: gtHeaders }
        );

        if (ohlcvResponse.ok) {
          const ohlcv = await ohlcvResponse.json();
          // [heure en secondes, ouverture, haut, bas, clôture, volume],
          // du plus récent au plus ancien
          const list = ohlcv?.data?.attributes?.ohlcv_list || [];
          const prices = cleanPoints(
            [...list].reverse().map((c) => [Number(c[0]) * 1000, c[4], c[2], c[3]])
          );
          if (prices.length >= MIN_DAYS) return { source: "GeckoTerminal", prices };
          tried.push("GeckoTerminal (trop court)");
        } else {
          tried.push(`GeckoTerminal (${ohlcvResponse.status})`);
        }
      } else {
        tried.push("GeckoTerminal (marché introuvable)");
      }
    } catch (error) {
      tried.push("GeckoTerminal (inaccessible)");
    }
  }

  return { source: null, prices: [], tried };
}

async function fetchBinanceCandles(pair, wanted) {
  let all = [];
  let endTime = null;

  // 3 pages au maximum (3000 jours), pour rester raisonnable
  for (let page = 0; page < 3 && all.length < wanted; page += 1) {
    const limit = Math.min(1000, wanted - all.length);
    const response = await fetch(
      `https://data-api.binance.vision/api/v3/klines` +
        `?symbol=${pair}&interval=1d&limit=${limit}` +
        (endTime ? `&endTime=${endTime}` : "")
    );

    if (!response.ok) break;

    const candles = await response.json();
    if (!Array.isArray(candles) || candles.length === 0) break;

    all = [...candles, ...all];
    if (candles.length < limit) break; // plus d'historique avant

    endTime = Number(candles[0][0]) - 1; // juste avant la plus vieille bougie
  }

  return all;
}

function cleanPoints(points) {
  return (Array.isArray(points) ? points : [])
    .map((p) => {
      const point = [Number(p?.[0]), Number(p?.[1])];
      const high = Number(p?.[2]);
      const low = Number(p?.[3]);
      if (Number.isFinite(high) && Number.isFinite(low) && high > 0 && low > 0) {
        point.push(high, low);
      }
      return point;
    })
    .filter(([t, v]) => Number.isFinite(t) && Number.isFinite(v) && v > 0)
    .sort((a, b) => a[0] - b[0]);
}
