import express from "express";
import cors from "cors";
import dotenv from "dotenv";

dotenv.config();

const app = express();
const PORT = 3001;

app.use(cors());

// Même adresse que sur Vercel : /api/coingecko
app.get(["/api/coingecko", "/api/coingecko/markets"], async (req, res) => {
  try {
    // La clé est facultative en local : sans clé, CoinGecko répond quand même
    // (avec une limite de demandes plus basse).
    const apiKey =
      process.env.COINGECKO_API_KEY ||
      process.env.VITE_COINGECKO_API_KEY ||
      "";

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

app.listen(PORT, () => {
  console.log(
    `Proxy CoinGecko actif sur http://localhost:${PORT}`
  );
});