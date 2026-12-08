// allocation.js
// Répartition du portefeuille en pourcentages (pour les graphiques).
// Règle d'or : chaque pourcentage = valeur de la ligne / somme des valeurs
// des lignes affichées. Le total fait donc toujours 100 %.

import { toNumber } from "./portfolioMath.js";

// items : tableau d'objets qui ont une propriété `value` (en dollars).
// Les lignes à valeur nulle ou négative sont retirées du graphique.
// Renvoie les lignes triées de la plus grande à la plus petite,
// chacune avec sa propriété `percentage`.
export function computeAllocation(items) {
  const validItems = (Array.isArray(items) ? items : [])
    .map((item) => ({ ...item, value: toNumber(item?.value) }))
    .filter((item) => item.value > 0);

  const total = validItems.reduce((sum, item) => sum + item.value, 0);

  const rows = validItems
    .map((item) => ({
      ...item,
      percentage: total > 0 ? (item.value / total) * 100 : 0,
    }))
    .sort((a, b) => b.value - a.value);

  const percentageSum = rows.reduce((sum, row) => sum + row.percentage, 0);

  return {
    total,
    rows,
    percentageSum,
    // Contrôle de sécurité : doit être vrai dès qu'il y a au moins une ligne.
    isConsistent:
      rows.length === 0 || Math.abs(percentageSum - 100) < 0.000001,
  };
}
