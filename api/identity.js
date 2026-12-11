// Version Vercel de /api/identity?symbol=...&current=...
// Le calcul est dans api/_identity.js, partagé avec server.js.
import { findTokenIdentity, readIdentityQuery } from "./_identity.js";

export default async function handler(req, res) {
  try {
    const query = readIdentityQuery(req.query || {});

    if (!query.symbol) {
      return res.status(400).json({ error: "Paramètre symbol manquant" });
    }

    const result = await findTokenIdentity(query, {
      coinGeckoApiKey:
        process.env.COINGECKO_API_KEY || process.env.VITE_COINGECKO_API_KEY || "",
    });

    res.status(200).json(result);
  } catch (error) {
    console.error("Erreur contrôle d'identité :", error);
    res.status(500).json({ error: "Erreur interne du contrôle d'identité" });
  }
}
