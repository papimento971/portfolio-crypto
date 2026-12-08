// portfolioMath.js
// Calculs de base du portefeuille : PRU, valeur, gains, performance.
// Ce fichier ne dépend ni de React ni de Supabase : uniquement des nombres.

// En dessous de cette quantité, une position est considérée comme vide
// (évite les restes de type 0,00000000000001 dus aux arrondis).
export const QUANTITY_EPSILON = 1e-9;

export function toNumber(value, fallback = 0) {
  const number = Number(value);
  return Number.isFinite(number) ? number : fallback;
}

// Valeur actuelle d'une position (quantité x prix actuel).
export function positionValue(quantity, currentPrice) {
  return toNumber(quantity) * toNumber(currentPrice);
}

// Montant investi dans une position (quantité x PRU).
export function positionCost(quantity, averagePrice) {
  return toNumber(quantity) * toNumber(averagePrice);
}

// Résultat latent en dollars : valeur actuelle - montant investi.
export function unrealizedProfit(value, cost) {
  return toNumber(value) - toNumber(cost);
}

// Performance en % : résultat / montant investi. Renvoie 0 si rien n'est investi.
export function performancePercent(profit, cost) {
  const investedCost = toNumber(cost);
  return investedCost > 0 ? (toNumber(profit) / investedCost) * 100 : 0;
}

// Nouveau PRU après un achat (prix moyen pondéré).
export function positionAfterPurchase({
  quantityBefore,
  averagePriceBefore,
  quantity,
  unitPrice,
}) {
  const before = toNumber(quantityBefore);
  const bought = toNumber(quantity);
  const quantityAfter = before + bought;

  if (quantityAfter <= 0) {
    return { quantityAfter: 0, averagePriceAfter: 0 };
  }

  const totalCost =
    before * toNumber(averagePriceBefore) + bought * toNumber(unitPrice);

  return {
    quantityAfter,
    averagePriceAfter: totalCost / quantityAfter,
  };
}

// Position après une vente : le PRU des tokens restants ne change pas.
// Si le reste est négligeable, la position est clôturée (quantité 0, PRU 0).
export function positionAfterSale({
  quantityBefore,
  averagePriceBefore,
  quantity,
}) {
  const remaining = toNumber(quantityBefore) - toNumber(quantity);

  if (remaining <= QUANTITY_EPSILON) {
    return { quantityAfter: 0, averagePriceAfter: 0, isClosed: true };
  }

  return {
    quantityAfter: remaining,
    averagePriceAfter: toNumber(averagePriceBefore),
    isClosed: false,
  };
}

// Gain (ou perte) réalisé sur une vente : (prix de vente - PRU avant vente) x quantité.
export function realizedGain({ salePrice, averagePriceBefore, quantity }) {
  return (
    (toNumber(salePrice) - toNumber(averagePriceBefore)) * toNumber(quantity)
  );
}

// Montant encaissé par une vente (en USDC / USD).
export function saleProceeds({ salePrice, quantity }) {
  return toNumber(salePrice) * toNumber(quantity);
}
