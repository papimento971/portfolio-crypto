// api/history.js — Historique des prix (version Vercel, pour le téléphone)
// Adresse : /api/history?id=ethereum&symbol=ETH&network=...&contract=...&days=90
// Rend : { source, days, prices: [[date, prix], ...] }
// Les sources (CoinGecko, puis Binance, puis GeckoTerminal) sont dans
// _historySources.js, partagé avec server.js.

import { getDailyHistory, readHistoryQuery } from "./_historySources.js";

export default async function handler(req, res) {
  try {
    const query = readHistoryQuery(req.query);

    if (!query.id && !query.symbol && !query.contract) {
      return res.status(400).json({
        error: "Il faut au moins id, symbol ou contract",
      });
    }

    const history = await getDailyHistory(query, {
      coinGeckoApiKey: process.env.COINGECKO_API_KEY || "",
    });

    // Vercel garde l'historique 12 heures en mémoire : les paliers du jour
    // n'en ont pas besoin plus souvent, et ça économise les demandes.
    if (history.prices.length > 0) {
      res.setHeader(
        "Cache-Control",
        "s-maxage=43200, stale-while-revalidate=3600"
      );
    }

    return res.status(200).json({
      id: query.id,
      days: query.days,
      source: history.source,
      prices: history.prices,
      tried: history.tried || [],
    });
  } catch (error) {
    console.error("Erreur API historique:", error);

    return res.status(500).json({
      error: "Erreur interne API historique",
    });
  }
}
