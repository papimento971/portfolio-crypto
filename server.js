import express from "express";
import cors from "cors";
import dotenv from "dotenv";
import {
  getDailyHistory,
  readHistoryQuery,
} from "./api/_historySources.js";
import {
  findTokenIdentity,
  readIdentityQuery,
} from "./api/_identity.js";

dotenv.config();

const app = express();
const PORT = 3001;

app.use(cors());

// La clé est facultative en local : sans clé, CoinGecko répond quand même
// (avec une limite de demandes plus basse).
function getApiKey() {
  return (
    process.env.COINGECKO_API_KEY ||
    process.env.VITE_COINGECKO_API_KEY ||
    ""
  );
}

// Même adresse que sur Vercel : /api/coingecko
app.get(["/api/coingecko", "/api/coingecko/markets"], async (req, res) => {
  try {
    const apiKey = getApiKey();

    const { ids, vs_currency = "usd" } = req.query;

    if (!ids) {
      return res.status(400).json({
        error: "Paramètre ids manquant",
      });
    }

    const url =
      `https://api.coingecko.com/api/v3/coins/markets` +
      `?vs_currency=${encodeURIComponent(vs_currency)}` +
      `&ids=${encodeURIComponent(ids)}` +
      `&price_change_percentage=24h`;

    const headers = { Accept: "application/json" };

    if (apiKey) {
      headers["x-cg-demo-api-key"] = apiKey;
    }

    const response = await fetch(url, { headers });

    const text = await response.text();

    if (!response.ok) {
      console.error(
        `CoinGecko HTTP ${response.status}:`,
        text
      );

      return res.status(response.status).json({
        error: "Erreur CoinGecko",
        status: response.status,
      });
    }

    res
      .status(200)
      .type("application/json")
      .send(text);
  } catch (error) {
    console.error("Erreur proxy CoinGecko:", error);

    res.status(500).json({
      error: "Erreur interne du proxy CoinGecko",
    });
  }
});

// Même adresse que sur Vercel : /api/history?id=...&symbol=...&network=...&contract=...
// Historique des prix (un prix par jour) pour le calcul des paliers.
// Les sources (CoinGecko, puis Binance, puis GeckoTerminal) sont dans
// api/_historySources.js, partagé avec la version Vercel.
app.get("/api/history", async (req, res) => {
  try {
    const query = readHistoryQuery(req.query);

    if (!query.id && !query.symbol && !query.contract) {
      return res.status(400).json({
        error: "Il faut au moins id, symbol ou contract",
      });
    }

    const history = await getDailyHistory(query, {
      coinGeckoApiKey: getApiKey(),
    });

    res.status(200).json({
      id: query.id,
      days: query.days,
      source: history.source,
      prices: history.prices,
      tried: history.tried || [],
    });
  } catch (error) {
    console.error("Erreur proxy historique:", error);

    res.status(500).json({
      error: "Erreur interne du proxy historique",
    });
  }
});

// Même adresse que sur Vercel : /api/identity?symbol=...&current=...
// Contrôle d'identité : vérifie que la crypto suit le bon jeton
// (plusieurs fiches CoinGecko peuvent porter le même nom).
app.get("/api/identity", async (req, res) => {
  try {
    const query = readIdentityQuery(req.query);

    if (!query.symbol) {
      return res.status(400).json({
        error: "Paramètre symbol manquant",
      });
    }

    const result = await findTokenIdentity(query, {
      coinGeckoApiKey: getApiKey(),
    });

    res.status(200).json(result);
  } catch (error) {
    console.error("Erreur contrôle d'identité:", error);

    res.status(500).json({
      error: "Erreur interne du contrôle d'identité",
    });
  }
});

app.listen(PORT, () => {
  console.log(
    `Proxy CoinGecko actif sur http://localhost:${PORT}`
  );
});
