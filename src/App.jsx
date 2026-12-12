import { useEffect, useMemo, useRef, useState } from "react";
import { supabase } from "./supabase";
import ldLogo from "./assets/ld-logo.png";
import {
  positionAfterPurchase,
  positionAfterSale,
  realizedGain,
} from "./engines/portfolioMath.js";
import { computeAllocation } from "./engines/allocation.js";
import {
  computeLevels,
  computeProvisionalLevels,
} from "./engines/holdTrade/levelsEngine.js";
import { buildPriceConsensus } from "./engines/holdTrade/priceConsensus.js";
import {
  buildManagementPlan,
  manualSlots,
} from "./engines/holdTrade/managementEngine.js";

// Les 4 gestions de la carte (visibles en mode Auto). Chacune utilise
// pour l'instant un des deux calculs existants : Conserver (hold) ou
// Trader (trade).
const GESTIONS = [
  { id: "increase", label: "Augmenter la quantité", mode: "hold", icon: "stack" },
  { id: "quick", label: "Prendre des bénéfices rapides", mode: "trade", icon: "bolt" },
  { id: "secure", label: "Sécuriser des bénéfices à long terme", mode: "hold", icon: "shield" },
  { id: "exit", label: "Optimiser ma sortie", mode: "hold", icon: "exit" },
];

function GestionIcon({ kind, color }) {
  const common = {
    width: 17,
    height: 17,
    viewBox: "0 0 24 24",
    fill: "none",
    stroke: color,
    strokeWidth: 2,
    strokeLinecap: "round",
    strokeLinejoin: "round",
    "aria-hidden": "true",
    style: { flexShrink: 0 },
  };
  if (kind === "stack") {
    return (
      <svg {...common}>
        <path d="M12 4 4 8l8 4 8-4-8-4z" />
        <path d="m4 12 8 4 8-4" />
        <path d="m4 16 8 4 8-4" />
      </svg>
    );
  }
  if (kind === "bolt") {
    return (
      <svg {...common}>
        <path d="M13 3v7h6l-8 11v-7H5l8-11" />
      </svg>
    );
  }
  if (kind === "shield") {
    return (
      <svg {...common}>
        <path d="M12 3a12 12 0 0 0 8.5 3A12 12 0 0 1 12 21 12 12 0 0 1 3.5 6 12 12 0 0 0 12 3" />
        <path d="m9 12 2 2 4-4" />
      </svg>
    );
  }
  return (
    <svg {...common}>
      <path d="M14 8V6a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h7a2 2 0 0 0 2-2v-2" />
      <path d="M9 12h12l-3-3m0 6 3-3" />
    </svg>
  );
}

const TEST_MODE_ENABLED = true;

export default function App() {
  const [assets, setAssets] = useState([]);

  const [form, setForm] = useState({
    search: "",
    quantity: "",
    buyPrice: "",
  });

  const [selectedToken, setSelectedToken] = useState(null);
  const [selectedNetworkOption, setSelectedNetworkOption] = useState(null);
  const [searchResults, setSearchResults] = useState([]);
  const [isSearching, setIsSearching] = useState(false);
  const [isAdding, setIsAdding] = useState(false);
  const [isTestPosition, setIsTestPosition] = useState(false);

 const [editingAsset, setEditingAsset] = useState(null);
  const [transactionType, setTransactionType] = useState("purchase");

  const [transactionForm, setTransactionForm] = useState({
    quantity: "",
    unitPrice: "",
  });

  const [purchaseFunding, setPurchaseFunding] = useState({
    selectedReserveIds: [],
  });

  const [isSavingTransaction, setIsSavingTransaction] =
    useState(false);

  const [transactionMessage, setTransactionMessage] =
    useState("");

  const [historyAsset, setHistoryAsset] = useState(null);
  const [historyItems, setHistoryItems] = useState([]);
  const [isLoadingHistory, setIsLoadingHistory] = useState(false);
  const [historyMessage, setHistoryMessage] = useState("");
  const [undoingTransactionId, setUndoingTransactionId] = useState(null);

  const [usdToEur, setUsdToEur] = useState(0.92);
  const [realizedGainUSD, setRealizedGainUSD] = useState(0);
  const [realizedGainDetails, setRealizedGainDetails] = useState([]);
    const [realizedSalesUSD, setRealizedSalesUSD] = useState(0);
  const [realizedSalesByToken, setRealizedSalesByToken] = useState({});
    const [availableUsdcByToken, setAvailableUsdcByToken] = useState({});
  const [showRealizedDetails, setShowRealizedDetails] = useState(false);
  const [showUsdcDetails, setShowUsdcDetails] = useState(false);
  const [showProfitAmounts, setShowProfitAmounts] = useState(false);
  const [showRealizedAmounts, setShowRealizedAmounts] = useState(false);
  const [showUsdcAmounts, setShowUsdcAmounts] = useState(false);
  
  const [showInvestedAmounts, setShowInvestedAmounts] = useState(false);
  const [showCurrentAmounts, setShowCurrentAmounts] = useState(false);
  const [showInvestedChart, setShowInvestedChart] = useState(false);
  const [showCurrentChart, setShowCurrentChart] = useState(false);
 
  const [message, setMessage] = useState("");

  const [strategyModes, setStrategyModes] = useState(() => {
    try {
      const savedValue = localStorage.getItem(
        "portfolio-strategy-modes"
      );

      return savedValue
        ? JSON.parse(savedValue)
        : {};
    } catch (error) {
      console.error(
        "Erreur chargement modes stratégie :",
        error
      );

      return {};
    }
  });

  const [strategyEditorAsset, setStrategyEditorAsset] =
    useState(null);
    const [strategyLevels, setStrategyLevels] = useState(() => {
    try {
      const savedValue = localStorage.getItem(
        "portfolio-strategy-levels"
      );

      return savedValue
        ? JSON.parse(savedValue)
        : {};
    } catch (error) {
      console.error(
        "Erreur chargement niveaux stratégie :",
        error
      );

      return {};
    }
  });

  const [strategyLevelsDraft, setStrategyLevelsDraft] = useState({
    best: "",
    good: "",
    average: "",
  });

  const [strategyLevelsOriginal, setStrategyLevelsOriginal] = useState(null);

  const [traderLevels, setTraderLevels] = useState(() => {
    try {
      const savedValue = localStorage.getItem(
        "portfolio-trader-levels"
      );

      return savedValue
        ? JSON.parse(savedValue)
        : {};
    } catch (error) {
      console.error(
        "Erreur chargement niveaux Trader :",
        error
      );

      return {};
    }
  });

  const [traderLevelsDraft, setTraderLevelsDraft] = useState([
    { price: "", percent: "" },
    { price: "", percent: "" },
    { price: "", percent: "" },
    { price: "", percent: "" },
  ]);

    const [activeAlerts, setActiveAlerts] = useState(() => {
    try {
      const savedValue = localStorage.getItem(
        "portfolio-active-alerts"
      );

      const parsed = savedValue
        ? JSON.parse(savedValue)
        : [];

      // Les anciennes alertes (paliers saisis à la main) sont abandonnées :
      // on ne garde que les alertes du moteur automatique.
      return Array.isArray(parsed)
        ? parsed.filter((alert) => alert?.type === "auto")
        : [];
    } catch (error) {
      console.error(
        "Erreur chargement alertes actives :",
        error
      );

      return [];
    }
  });

  const [showAlerts, setShowAlerts] = useState(false);

  // Dernier prix sûr de chaque crypto (vérification multi-sources)
  const priceGuardRef = useRef({});

  // CoinGecko gratuit = 10 000 demandes par mois : on ne l'interroge
  // que toutes les 5 minutes et on garde sa réponse en mémoire.
  const coinGeckoCacheRef = useRef({ ids: "", fetchedAt: 0, data: [] });

  // Cryptos pour lesquelles Binance a un symbole identique mais un prix
  // très différent (sans doute une autre crypto) : Binance est ignoré.
  const binanceBlockedRef = useRef({});

  // Touche Auto / Manuel des niveaux (provisoire, en attendant le
  // moteur intelligent). Par position : { enabled, hold: {sells, reloads},
  // trade: {sells, reloads} }. Enregistré dans Supabase (colonne
  // manual_levels de portfolios) avec une copie de secours ici.
  const [manualLevels, setManualLevels] = useState(() => {
    try {
      const saved = JSON.parse(
        localStorage.getItem("portfolio-manual-levels") || "{}"
      );
      return saved && typeof saved === "object" ? saved : {};
    } catch (error) {
      return {};
    }
  });

  useEffect(() => {
    try {
      localStorage.setItem(
        "portfolio-manual-levels",
        JSON.stringify(manualLevels)
      );
    } catch (error) {
      // Mémoire du navigateur indisponible
    }
  }, [manualLevels]);

  // Même chose pour DexScreener (adresse de jeton douteuse ou petite
  // réserve d'échange au prix faux) : ignoré pour la journée.
  const dexBlockedRef = useRef({});

  // Contrôle d'identité : plusieurs fiches CoinGecko peuvent porter le
  // même nom (ex. deux « iShares Silver Trust xStock »). Quand une crypto
  // n'a qu'une seule source, l'appli vérifie qu'elle suit la bonne fiche
  // et retient ici le bon identifiant (identifiant enregistré -> bon
  // identifiant). L'historique des achats dans Supabase n'est pas touché.
  const [priceIdOverrides, setPriceIdOverrides] = useState(() => {
    try {
      const saved = JSON.parse(
        localStorage.getItem("portfolio-price-identity") || "{}"
      );
      return saved && typeof saved === "object" ? saved : {};
    } catch (error) {
      return {};
    }
  });
  const priceIdOverridesRef = useRef(priceIdOverrides);
  priceIdOverridesRef.current = priceIdOverrides;

  // Contrôles déjà lancés pendant cette ouverture de l'appli
  const identityCheckedRef = useRef({});

  // Positions dont l'identifiant vient de changer : on oublie l'ancien
  // (faux) prix au lieu de le comparer au nouveau.
  const identitySwitchedRef = useRef({});

  useEffect(() => {
    try {
      localStorage.setItem(
        "portfolio-price-identity",
        JSON.stringify(priceIdOverrides)
      );
    } catch (error) {
      // Mémoire du navigateur indisponible : le contrôle sera refait
    }
  }, [priceIdOverrides]);

    const strategyAlertLifecycle = useRef(null);

  if (strategyAlertLifecycle.current === null) {
    try {
      const savedValue = localStorage.getItem(
        "portfolio-alert-lifecycle"
      );

      const parsed = savedValue
        ? JSON.parse(savedValue)
        : {};

      strategyAlertLifecycle.current =
        parsed &&
        typeof parsed === "object" &&
        !Array.isArray(parsed)
          ? parsed
          : {};
    } catch (error) {
      console.error(
        "Erreur chargement état des alertes :",
        error
      );

      strategyAlertLifecycle.current = {};
    }
  }

  const acknowledgedAlerts = useRef(null);

  if (acknowledgedAlerts.current === null) {
    try {
      const savedValue = localStorage.getItem(
        "portfolio-acknowledged-alerts"
      );

      const parsed = savedValue
        ? JSON.parse(savedValue)
        : {};

      acknowledgedAlerts.current =
        parsed &&
        typeof parsed === "object" &&
        !Array.isArray(parsed)
          ? parsed
          : {};
    } catch (error) {
      console.error(
        "Erreur chargement alertes acquittées :",
        error
      );

      acknowledgedAlerts.current = {};
    }
  }

  function saveAcknowledgedAlerts() {
    try {
      localStorage.setItem(
        "portfolio-acknowledged-alerts",
        JSON.stringify(
          acknowledgedAlerts.current
        )
      );
    } catch (error) {
      console.error(
        "Erreur sauvegarde alertes acquittées :",
        error
      );
    }
  }

  function saveAlertLifecycle() {
    try {
      localStorage.setItem(
        "portfolio-alert-lifecycle",
        JSON.stringify(
          strategyAlertLifecycle.current
        )
      );
    } catch (error) {
      console.error(
        "Erreur sauvegarde état des alertes :",
        error
      );
    }
  }

  function addActiveAlert(alert) {
    setActiveAlerts((previousAlerts) => {
      const alreadyExists =
        previousAlerts.some(
          (existingAlert) =>
            existingAlert.id === alert.id
        );

      if (alreadyExists) {
        return previousAlerts;
      }

      return [
        alert,
        ...previousAlerts,
      ];
    });
  }

    function dismissAlert(alertId) {
    acknowledgedAlerts.current[alertId] = true;
    saveAcknowledgedAlerts();

    setActiveAlerts((previousAlerts) => {
      const nextAlerts =
        previousAlerts.filter(
          (alert) => alert.id !== alertId
        );

      try {
        localStorage.setItem(
          "portfolio-active-alerts",
          JSON.stringify(nextAlerts)
        );
      } catch (error) {
        console.error(
          "Erreur sauvegarde alerte acquittée :",
          error
        );
      }

      return nextAlerts;
    });
  }

     useEffect(() => {
    try {
      localStorage.setItem(
        "portfolio-active-alerts",
        JSON.stringify(activeAlerts)
      );
    } catch (error) {
      console.error(
        "Erreur sauvegarde alertes actives :",
        error
      );
    }
  }, [activeAlerts]);

  useEffect(() => {
    if (activeAlerts.length === 0) {
      setShowAlerts(false);
    }
  }, [activeAlerts.length]);

  // ============================================================
  // PALIERS AUTOMATIQUES
  // 1) On récupère l'historique des prix (90 jours) de chaque crypto,
  //    une fois au démarrage puis toutes les heures.
  // 2) Le moteur (levelsEngine.js) calcule les paliers du jour et les
  //    zones de liquidité.
  // 3) Une alerte est créée quand le prix atteint un palier ou
  //    s'approche d'une zone de liquidité.
  // ============================================================
  const [priceHistoryById, setPriceHistoryById] = useState({});
  const [historyUpdatedAt, setHistoryUpdatedAt] = useState(null);

  // Recalages du jour : quand le prix casse le dernier palier, les
  // paliers sont recalculés autour du nouveau prix.
  const [levelRecalibrations, setLevelRecalibrations] = useState(() => {
    try {
      const raw = localStorage.getItem("portfolio-level-recalibrations");
      const parsed = raw ? JSON.parse(raw) : {};
      return parsed && typeof parsed === "object" && !Array.isArray(parsed)
        ? parsed
        : {};
    } catch (error) {
      return {};
    }
  });

  useEffect(() => {
    try {
      localStorage.setItem(
        "portfolio-level-recalibrations",
        JSON.stringify(levelRecalibrations)
      );
    } catch (error) {
      console.error("Erreur sauvegarde recalages :", error);
    }
  }, [levelRecalibrations]);

  // Ce qu'il faut pour chercher l'historique de chaque crypto
  // (identifiant, symbole, réseau et adresse du jeton).
  const historyRequestsKey = JSON.stringify(
    [
      ...new Map(
        assets
          .filter((asset) => asset.id)
          .map((asset) => [
            asset.id,
            {
              id: asset.id,
              // Bon identifiant trouvé par le contrôle d'identité
              priceId: priceIdOverrides[asset.id]?.id || "",
              symbol: asset.symbol || "",
              network: asset.network || "",
              contract: asset.contractAddress || "",
            },
          ])
      ).values(),
    ].sort((a, b) => a.id.localeCompare(b.id))
  );

  // On attend le premier relevé de prix (il apporte les symboles).
  const pricesReady =
    assets.length > 0 &&
    assets.every((asset) => asset.priceStatus);

  const assetsRef = useRef(assets);
  assetsRef.current = assets;

  useEffect(() => {
    if (!pricesReady) {
      return;
    }

    const requests = JSON.parse(historyRequestsKey);

    if (requests.length === 0) {
      return;
    }

    let isCancelled = false;

    async function fetchHistory(request, exclude = "") {
      // Jusqu'à 5 ans et demi d'historique (selon la source) : il faut
      // voir loin pour trouver les niveaux majeurs du marché.
      const params = new URLSearchParams({ days: "2000" });
      if (request.priceId || request.id) {
        params.set("id", request.priceId || request.id);
      }
      if (request.symbol) params.set("symbol", request.symbol);
      if (request.network) params.set("network", request.network);
      if (request.contract) params.set("contract", request.contract);
      if (exclude) params.set("exclude", exclude);

      const response = await fetch(`/api/history?${params}`);

      if (!response.ok) {
        console.warn(
          `Historique indisponible pour ${request.id} (${response.status})`
        );
        return null;
      }

      return response.json();
    }

    // 4e source : l'historique "maison", enregistré chaque jour par
    // l'appli dans Supabase (utilisé à partir de 20 jours).
    async function loadOwnSnapshots(cryptoId, livePrice) {
      try {
        const { data, error } = await supabase
          .from("price_snapshots")
          .select("day, price")
          .eq("crypto", cryptoId)
          .order("day", { ascending: true });

        if (error || !Array.isArray(data) || data.length < 21) {
          return null;
        }

        const prices = data
          .map((row) => [Date.parse(row.day), Number(row.price)])
          .filter(
            ([time, price]) => Number.isFinite(time) && price > 0
          );

        if (livePrice > 0) {
          prices.push([Date.now(), livePrice]);
        }

        return prices.length >= 21
          ? { source: "Historique maison", prices }
          : null;
      } catch (error) {
        return null;
      }
    }

    // Cryptos restées sans historique : on réessaie au bout de 2 min,
    // puis toutes les 15 min (un refus passager de CoinGecko ne doit
    // pas laisser une carte en "Provisoire" pendant 12 heures).
    let retryTimer = null;
    let retryRound = 0;

    async function loadPriceHistories(onlyIds = null) {
      const list = onlyIds
        ? requests.filter((request) => onlyIds.includes(request.id))
        : requests;
      const failedIds = [];

      if (!onlyIds) {
        retryRound = 0;
        clearTimeout(retryTimer);
      }

      for (const request of list) {
        if (isCancelled) {
          return;
        }

        try {
          let data = await fetchHistory(request);

          // Contrôle : un historique Binance (trouvé par le symbole) doit
          // ressembler au prix actuel, sinon c'est une autre crypto.
          const livePrice = Number(
            assetsRef.current.find((asset) => asset.id === request.id)
              ?.currentPrice
          );
          const lastPoint = Number(
            data?.prices?.[data.prices.length - 1]?.[1]
          );

          if (
            data?.source === "Binance" &&
            livePrice > 0 &&
            lastPoint > 0 &&
            Math.abs(lastPoint - livePrice) / livePrice > 0.5
          ) {
            console.warn(
              `Historique Binance écarté pour ${request.id} : autre crypto avec le même symbole.`
            );
            data = await fetchHistory(request, "binance");
          }

          let entry;

          if (Array.isArray(data?.prices) && data.prices.length > 0) {
            entry = { source: data.source, prices: data.prices };
          } else {
            // Pour comprendre : quelles sources ont été essayées, et pourquoi
            // elles n'ont rien donné.
            console.warn(
              `Historique introuvable pour ${request.id} (symbole ${request.symbol || "?"}) :`,
              data?.tried || "aucune réponse"
            );
            entry = (await loadOwnSnapshots(request.id, livePrice)) || {
              source: null,
              prices: [],
              provisional: true,
            };
          }

          if (entry.provisional) {
            failedIds.push(request.id);
          }

          if (!isCancelled) {
            setPriceHistoryById((previous) => ({
              ...previous,
              [request.id]: entry,
            }));
          }
        } catch (error) {
          failedIds.push(request.id);
          console.warn(
            `Historique inaccessible pour ${request.id} :`,
            error
          );
        }

        // Petite pause entre deux cryptos pour respecter les limites
        // des services gratuits.
        await new Promise((resolve) =>
          setTimeout(resolve, 3000)
        );
      }

      if (!isCancelled) {
        setHistoryUpdatedAt(new Date());

        if (failedIds.length > 0) {
          const delay =
            retryRound === 0 ? 2 * 60 * 1000 : 15 * 60 * 1000;
          retryRound += 1;
          clearTimeout(retryTimer);
          retryTimer = setTimeout(
            () => loadPriceHistories(failedIds),
            delay
          );
        }
      }
    }

    loadPriceHistories();

    // L'historique ne sert qu'à placer les paliers du jour :
    // 2 fois par jour suffit (et économise les demandes gratuites).
    const interval = setInterval(
      () => loadPriceHistories(),
      12 * 60 * 60 * 1000
    );

    return () => {
      isCancelled = true;
      clearInterval(interval);
      clearTimeout(retryTimer);
    };
  }, [historyRequestsKey, pricesReady]);

  // L'appli enregistre une fois par jour le prix de chaque crypto
  // (son propre historique, utile quand aucune source n'en a).
  const snapshotDoneRef = useRef({});

  useEffect(() => {
    const todayKey = new Date().toISOString().slice(0, 10);

    assets.forEach((asset) => {
      const price = Number(asset.currentPrice);

      if (!asset.id || !asset.priceReliable || !(price > 0)) {
        return;
      }

      const key = `${asset.id}:${todayKey}`;

      if (snapshotDoneRef.current[key]) {
        return;
      }

      snapshotDoneRef.current[key] = true;

      supabase
        .from("price_snapshots")
        .upsert(
          { crypto: asset.id, day: todayKey, price },
          { onConflict: "crypto,day", ignoreDuplicates: true }
        )
        .then(({ error } = {}) => {
          if (error) {
            console.warn(
              "Historique maison non enregistré (table price_snapshots absente ?) :",
              error.message || error
            );
          }
        });
    });
  }, [assets]);

  const autoLevelsByAsset = useMemo(() => {
    const result = {};

    assets.forEach((asset) => {
      const strategyKey = String(asset.dbId);
      const entry = priceHistoryById[asset.id];
      const mode =
        strategyModes[strategyKey] === "trade" ? "trade" : "hold";

      // Historique pas encore chargé
      if (!entry) {
        result[strategyKey] = null;
        return;
      }

      // Aucune source ne connaît cette crypto : paliers provisoires
      if (
        entry.provisional ||
        !Array.isArray(entry.prices) ||
        entry.prices.length < 2
      ) {
        result[strategyKey] = {
          ...computeProvisionalLevels({
            currentPrice: asset.currentPrice,
            change24hPercent: asset.priceChange24h,
            mode,
          }),
          recalCount: 0,
          calm: false,
          historySource: null,
        };
        return;
      }

      const prices = entry.prices;

      // Le dernier point de l'historique est le prix "en direct" :
      // on le retire, et on place les paliers autour du prix
      // d'ouverture du jour. Ainsi les paliers restent fixes dans
      // la journée et le prix peut les atteindre.
      const pastDays = prices.slice(0, -1);
      const referencePrice = Number(
        pastDays[pastDays.length - 1]?.[1]
      );

      const todayKey = new Date().toISOString().slice(0, 10);
      const recalibration = levelRecalibrations[strategyKey];
      const activeRecalibration =
        recalibration && recalibration.day === todayKey
          ? recalibration
          : null;
      const recalCount = activeRecalibration?.count || 0;

      const levels = computeLevels({
        history: pastDays,
        currentPrice: asset.currentPrice,
        referencePrice: activeRecalibration
          ? activeRecalibration.referencePrice
          : referencePrice,
        mode:
          strategyModes[strategyKey] === "trade"
            ? "trade"
            : "hold",
        // Prix validé par la vérification multi-sources (2 sources
        // d'accord, ou gros saut confirmé) : accepté même s'il est
        // très loin des prix d'hier (vrai krach / vraie envolée).
        trustedPrice: Boolean(asset.priceTrusted),
        // Plus de 2 recalages dans la journée = marché extrême,
        // sauf si le marché s'est stabilisé depuis (retour au calme)
        stormMode:
          recalCount >= 2 && !activeRecalibration?.calm,
        ignoreTodayMove: Boolean(activeRecalibration?.calm),
      });

      result[strategyKey] = {
        ...levels,
        recalCount,
        calm: Boolean(activeRecalibration?.calm),
        historySource: entry.source,
      };
    });

    return result;
  }, [assets, priceHistoryById, strategyModes, levelRecalibrations]);

  // Recalage : le prix a cassé le dernier palier (meilleur rachat ou
  // 3e vente) => on refait l'analyse autour du nouveau prix.
  // Au maximum un recalage toutes les 15 minutes par crypto.
  useEffect(() => {
    if (assets.length === 0) {
      return;
    }

    const todayKey = new Date().toISOString().slice(0, 10);
    const now = Date.now();
    const updates = {};
    const newAlerts = [];

    assets.forEach((asset) => {
      const strategyKey = String(asset.dbId);
      const auto = autoLevelsByAsset[strategyKey];

      // Niveaux saisis à la main : pas de recalage automatique
      if (manualLevels[strategyKey]?.enabled) {
        return;
      }

      if (
        !auto ||
        auto.status !== "ok" ||
        auto.provisional ||
        !asset.priceReliable
      ) {
        return;
      }

      const price = Number(asset.currentPrice);
      const good = auto.buyLevels[1];
      const best = auto.buyLevels[2];
      const second = auto.sellLevels[1];
      const third = auto.sellLevels[2];

      if (!good || !best || !second || !third) {
        return;
      }

      // "Casser" = aller au-delà du dernier palier d'une demi-marche
      const brokeDown =
        price < best.price - (good.price - best.price) / 2;
      const brokeUp =
        price > third.price + (third.price - second.price) / 2;

      const previous = levelRecalibrations[strategyKey];
      const active =
        previous && previous.day === todayKey ? previous : null;

      const tokenName = asset.name || asset.symbol || asset.id;
      const tokenSymbol = asset.symbol || asset.id;
      const roundedPrice = Number(price.toPrecision(6));

      // --- 1) Gros mouvement : recalage ---
      if (brokeDown || brokeUp) {
        if (active && now - active.lastAt < 15 * 60 * 1000) {
          return;
        }

        const count = (active?.count || 0) + 1;

        updates[strategyKey] = {
          day: todayKey,
          referencePrice: price,
          count,
          lastAt: now,
          watchSince: now,
          low: price,
          high: price,
          calm: false,
        };

        newAlerts.push({
          id: `${strategyKey}:auto:${todayKey}-r${count}:recalage:zone`,
          strategyKey,
          type: "auto",
          direction: "recalage",
          level: "zone",
          token: tokenName,
          symbol: tokenSymbol,
          title: "Alerte automatique",
          message: `${
            brokeDown ? "Forte baisse" : "Forte hausse"
          } : paliers recalculés${
            count >= 2 ? " · ⚠ marché extrême" : ""
          }`,
          targetPrice: auto.referencePrice,
          currentPrice: roundedPrice,
          createdAt: new Date().toISOString(),
        });

        return;
      }

      if (!active || active.calm) {
        return;
      }

      // --- 2) Après un recalage : le marché se calme-t-il ? ---
      // On suit le plus bas et le plus haut depuis le début de la
      // surveillance. Si en 3 heures le prix est resté dans une petite
      // fourchette (2 fois sa nervosité habituelle), on resserre.
      const low = Math.min(active.low ?? price, price);
      const high = Math.max(active.high ?? price, price);
      const watchSince = active.watchSince ?? active.lastAt;
      const usualVolatility =
        Number(auto.usualVolatilityPercent) / 100 || 0.02;
      const isStable =
        (high - low) / active.referencePrice <= 2 * usualVolatility;

      if (now - watchSince >= 3 * 60 * 60 * 1000) {
        if (isStable) {
          updates[strategyKey] = {
            ...active,
            referencePrice: price,
            lastAt: now,
            watchSince: now,
            low: price,
            high: price,
            calm: true,
          };

          newAlerts.push({
            id: `${strategyKey}:auto:${todayKey}-r${active.count}c:calme:zone`,
            strategyKey,
            type: "auto",
            direction: "calme",
            level: "zone",
            token: tokenName,
            symbol: tokenSymbol,
            title: "Alerte automatique",
            message: "Marché stabilisé : paliers resserrés",
            targetPrice: Number(price.toPrecision(6)),
            currentPrice: roundedPrice,
            createdAt: new Date().toISOString(),
          });
        } else {
          // Pas encore calme : nouvelle période de 3 heures
          updates[strategyKey] = {
            ...active,
            watchSince: now,
            low: price,
            high: price,
          };
        }

        return;
      }

      if (low !== active.low || high !== active.high) {
        updates[strategyKey] = { ...active, low, high };
      }
    });

    if (Object.keys(updates).length > 0) {
      setLevelRecalibrations((previous) => ({
        ...previous,
        ...updates,
      }));

      setActiveAlerts((previousAlerts) => [
        ...newAlerts.filter(
          (alert) =>
            !previousAlerts.some(
              (existing) => existing.id === alert.id
            )
        ),
        ...previousAlerts,
      ]);
    }
  }, [assets, autoLevelsByAsset, levelRecalibrations, manualLevels]);

  useEffect(() => {
    if (assets.length === 0) {
      return;
    }

    const dayKey = new Date().toISOString().slice(0, 10);

    const levelRank = {
      moyen: 1,
      premier: 1,
      zone: 1,
      bon: 2,
      deuxième: 2,
      meilleur: 3,
      troisième: 3,
    };

    // Oublie les alertes "lues" des jours précédents
    let acknowledgedChanged = false;
    Object.keys(acknowledgedAlerts.current).forEach((key) => {
      if (
        key.includes(":auto:") &&
        !key.includes(`:auto:${dayKey}`)
      ) {
        delete acknowledgedAlerts.current[key];
        acknowledgedChanged = true;
      }
    });
    if (acknowledgedChanged) {
      saveAcknowledgedAlerts();
    }

    assets.forEach((asset) => {
      const strategyKey = String(asset.dbId);
      let auto = autoLevelsByAsset[strategyKey];

      // Mode Manuel : les alertes suivent les prix saisis à la main
      const manualEntry = manualLevels[strategyKey];
      if (manualEntry?.enabled && auto && auto.status === "ok") {
        const manualMode =
          strategyModes[strategyKey] === "trade" ? "trade" : "hold";
        const typed = manualEntry[manualMode] || {};
        const livePrice = Number(asset.currentPrice);
        const sellLabels = ["premier", "deuxième", "troisième"];
        const buyLabels = ["moyen", "bon", "meilleur"];

        auto = {
          ...auto,
          provisional: false,
          sellLevels: (typed.sells || [])
            .map((value, index) => ({
              price: Number(value),
              label: sellLabels[index] || "troisième",
              reached: Number(value) > 0 && livePrice >= Number(value),
            }))
            .filter((level) => level.price > 0),
          buyLevels: (typed.reloads || [])
            .map((value, index) => ({
              price: Number(value),
              label: buyLabels[index] || "meilleur",
              reached: Number(value) > 0 && livePrice <= Number(value),
            }))
            .filter((level) => level.price > 0),
        };
      }

      // Pas de calcul, prix suspect ou prix non vérifié : aucune alerte
      if (
        !auto ||
        auto.status !== "ok" ||
        !asset.priceReliable
      ) {
        return;
      }

      // Une "phase" = la journée, ou la période depuis le dernier recalage
      const phaseKey = auto.recalCount
        ? `${dayKey}-r${auto.recalCount}${auto.calm ? "c" : ""}`
        : dayKey;

      const sourceNote =
        (asset.priceStatus === "source unique"
          ? " · 1 seule source"
          : "") +
        (auto.provisional ? " · paliers provisoires" : "");

      const currentPrice = Number(asset.currentPrice);
      const signals = [];

      const deepestBuy = [...auto.buyLevels]
        .reverse()
        .find((level) => level.reached);

      if (deepestBuy) {
        signals.push({
          direction: "buy",
          label: deepestBuy.label,
          targetPrice: deepestBuy.price,
          message: `Rachat : palier ${deepestBuy.label} atteint${sourceNote}`,
        });
      }

      const highestSell = [...auto.sellLevels]
        .reverse()
        .find((level) => level.reached);

      if (highestSell) {
        signals.push({
          direction: "sell",
          label: highestSell.label,
          targetPrice: highestSell.price,
          message: `Vente : ${highestSell.label} palier atteint${sourceNote}`,
        });
      }

      // Le plus bas / plus haut de 12 mois casse : événement important
      if (
        auto.yearLow &&
        !auto.provisional &&
        currentPrice < auto.yearLow.price
      ) {
        signals.push({
          direction: "annuel-bas",
          label: "zone",
          targetPrice: auto.yearLow.price,
          message: `Plus bas de 12 mois cassé${sourceNote}`,
        });
      }

      if (
        auto.yearHigh &&
        !auto.provisional &&
        currentPrice > auto.yearHigh.price
      ) {
        signals.push({
          direction: "annuel-haut",
          label: "zone",
          targetPrice: auto.yearHigh.price,
          message: `Plus haut de 12 mois cassé${sourceNote}`,
        });
      }

      signals.forEach((signal) => {
        const prefix = `${strategyKey}:auto:${phaseKey}:${signal.direction}:`;
        const alertId = `${prefix}${signal.label}`;
        const rank = levelRank[signal.label] || 1;

        // Déjà lue aujourd'hui (à ce niveau ou plus loin) : on ne
        // la remontre pas.
        const alreadyAcknowledged = Object.keys(
          acknowledgedAlerts.current
        ).some(
          (key) =>
            key.startsWith(prefix) &&
            (levelRank[key.slice(prefix.length)] || 1) >= rank
        );

        if (alreadyAcknowledged) {
          return;
        }

        setActiveAlerts((previousAlerts) => {
          const sameDirection = previousAlerts.filter(
            (alert) =>
              alert.type === "auto" &&
              alert.strategyKey === strategyKey &&
              alert.direction === signal.direction &&
              String(alert.id).includes(`:auto:${phaseKey}:`)
          );

          // Une seule alerte par crypto et par sens : on garde la
          // plus avancée de la journée.
          if (
            sameDirection.some(
              (alert) =>
                (levelRank[alert.level] || 1) >= rank
            )
          ) {
            return previousAlerts;
          }

          const others = previousAlerts.filter(
            (alert) =>
              !(
                alert.type === "auto" &&
                alert.strategyKey === strategyKey &&
                alert.direction === signal.direction
              )
          );

          return [
            {
              id: alertId,
              strategyKey,
              type: "auto",
              direction: signal.direction,
              level: signal.label,
              token:
                asset.name ||
                asset.symbol ||
                asset.id,
              symbol: asset.symbol || asset.id,
              title: "Alerte automatique",
              message: signal.message,
              targetPrice: signal.targetPrice,
              currentPrice: Number(currentPrice.toPrecision(6)),
              createdAt: new Date().toISOString(),
            },
            ...others,
          ];
        });
      });
    });
  }, [assets, autoLevelsByAsset, manualLevels, strategyModes]);

  function openStrategyLevelsEditor(asset) {
    const strategyKey = String(asset.dbId);
    const storedLevels = strategyLevels[strategyKey] || {};
    const existed = Object.prototype.hasOwnProperty.call(
      strategyLevels,
      strategyKey
    );

    setStrategyLevelsOriginal({
      strategyKey,
      existed,
      levels: {
        best: storedLevels.best ?? "",
        good: storedLevels.good ?? "",
        average: storedLevels.average ?? "",
      },
    });

    setStrategyLevelsDraft({
      best: storedLevels.best ?? "",
      good: storedLevels.good ?? "",
      average: storedLevels.average ?? "",
    });

    setStrategyEditorAsset(asset);
  }

  async function cancelStrategyLevels() {
    if (strategyEditorAsset) {
      const strategyKey = String(strategyEditorAsset.dbId);

      const { error } = await supabase
        .from("portfolios")
        .update({
          strategy_mode: null,
          hold_levels: null,
        })
        .eq("id", strategyEditorAsset.dbId);

      if (error) {
        console.error(
          "Erreur suppression stratégie Conserver :",
          error
        );
        setMessage(
          "Impossible de supprimer la stratégie Conserver."
        );
        return;
      }

      setStrategyModes((previousModes) => ({
        ...previousModes,
        [strategyKey]: null,
      }));

      setStrategyLevels((previousLevels) => {
        const nextLevels = { ...previousLevels };
        delete nextLevels[strategyKey];
        return nextLevels;
      });

      Object.keys(
        strategyAlertLifecycle.current
      ).forEach((alertKey) => {
        if (
          alertKey.startsWith(
            `${strategyKey}:hold:`
          )
        ) {
          delete strategyAlertLifecycle.current[
            alertKey
          ];
        }
      });

      saveAlertLifecycle();

      setActiveAlerts((previousAlerts) =>
        previousAlerts.filter(
          (alert) =>
            !(
              alert.strategyKey === strategyKey &&
              alert.type === "hold"
            )
        )
      );
    }

    setStrategyLevelsDraft({
      best: "",
      good: "",
      average: "",
    });

    setStrategyLevelsOriginal(null);
    setStrategyEditorAsset(null);
  }

  async function saveStrategyLevels() {
    if (!strategyEditorAsset) {
      return;
    }

    const strategyKey = String(strategyEditorAsset.dbId);

    const normalizeLevel = (value) =>
      String(value ?? "")
        .trim()
        .replace(",", ".");

    const savedLevels = {
      best: normalizeLevel(strategyLevelsDraft.best),
      good: normalizeLevel(strategyLevelsDraft.good),
      average: normalizeLevel(strategyLevelsDraft.average),
    };

    const { error } = await supabase
      .from("portfolios")
      .update({
        strategy_mode: "hold",
        hold_levels: savedLevels,
      })
      .eq("id", strategyEditorAsset.dbId);

    if (error) {
      console.error(
        "Erreur enregistrement stratégie Conserver :",
        error
      );
      setMessage(
        "Impossible d’enregistrer la stratégie Conserver."
      );
      return;
    }

    setStrategyModes((previousModes) => ({
      ...previousModes,
      [strategyKey]: "hold",
    }));

    setStrategyLevels((previousLevels) => ({
      ...previousLevels,
      [strategyKey]: savedLevels,
    }));

    setStrategyLevelsOriginal(null);
    setStrategyEditorAsset(null);
  }

  function getSavedStrategyLevels(asset) {
    return strategyLevels[String(asset.dbId)] || {};
  }

  function openTraderLevelsEditor(asset) {
    const strategyKey = String(asset.dbId);
    const storedLevels = Array.isArray(traderLevels[strategyKey])
      ? traderLevels[strategyKey]
      : [];

    const normalizedDraft = [0, 1, 2, 3].map(
      (index) => ({
        price: storedLevels[index]?.price ?? "",
        percent: storedLevels[index]?.percent ?? "",
      })
    );

    setTraderLevelsDraft(normalizedDraft);
    setStrategyEditorAsset(asset);
  }

  async function cancelTraderLevels() {
    if (strategyEditorAsset) {
      const strategyKey = String(strategyEditorAsset.dbId);

      const { error } = await supabase
        .from("portfolios")
        .update({
          strategy_mode: null,
          trader_levels: null,
        })
        .eq("id", strategyEditorAsset.dbId);

      if (error) {
        console.error(
          "Erreur suppression stratégie Trader :",
          error
        );
        setMessage(
          "Impossible de supprimer la stratégie Trader."
        );
        return;
      }

      setStrategyModes((previousModes) => ({
        ...previousModes,
        [strategyKey]: null,
      }));

      setTraderLevels((previousLevels) => {
        const nextLevels = { ...previousLevels };
        delete nextLevels[strategyKey];
        return nextLevels;
      });

      Object.keys(
        strategyAlertLifecycle.current
      ).forEach((alertKey) => {
        if (
          alertKey.startsWith(
            `${strategyKey}:trade:`
          )
        ) {
          delete strategyAlertLifecycle.current[
            alertKey
          ];
        }
      });

      saveAlertLifecycle();

      setActiveAlerts((previousAlerts) =>
        previousAlerts.filter(
          (alert) =>
            !(
              alert.strategyKey === strategyKey &&
              alert.type === "trade"
            )
        )
      );
    }

    setTraderLevelsDraft([
      { price: "", percent: "" },
      { price: "", percent: "" },
      { price: "", percent: "" },
      { price: "", percent: "" },
    ]);

    setStrategyEditorAsset(null);
  }

  async function saveTraderLevels() {
    if (!strategyEditorAsset) {
      return;
    }

    const strategyKey = String(strategyEditorAsset.dbId);

    const normalizeValue = (value) =>
      String(value ?? "")
        .trim()
        .replace(",", ".");

    const savedLevels = traderLevelsDraft.map(
      (level) => ({
        price: normalizeValue(level.price),
        percent: normalizeValue(level.percent),
      })
    );

    const { error } = await supabase
      .from("portfolios")
      .update({
        strategy_mode: "trade",
        trader_levels: savedLevels,
      })
      .eq("id", strategyEditorAsset.dbId);

    if (error) {
      console.error(
        "Erreur enregistrement stratégie Trader :",
        error
      );
      setMessage(
        "Impossible d’enregistrer la stratégie Trader."
      );
      return;
    }

    setStrategyModes((previousModes) => ({
      ...previousModes,
      [strategyKey]: "trade",
    }));

    setTraderLevels((previousLevels) => ({
      ...previousLevels,
      [strategyKey]: savedLevels,
    }));

    setStrategyEditorAsset(null);
  }

  async function changeStrategyMode(asset, nextMode) {
    const strategyKey = String(asset.dbId);

    const currentMode =
      strategyModes[strategyKey] || null;

    if (currentMode === nextMode) {
      const confirmed = window.confirm(
        `Désactiver le mode ${
          nextMode === "hold"
            ? "Conserver"
            : "Trader"
        } ?`
      );

      if (!confirmed) {
        return;
      }

      const { error } = await supabase
        .from("portfolios")
        .update({ strategy_mode: null })
        .eq("id", asset.dbId);

      if (error) {
        console.error(
          "Erreur désactivation stratégie :",
          error
        );
        setMessage(
          "Impossible de désactiver la stratégie."
        );
        return;
      }

      setStrategyModes((previousModes) => ({
        ...previousModes,
        [strategyKey]: null,
      }));

      return;
    }

    const confirmed = window.confirm(
      currentMode
        ? `Passer du mode ${
            currentMode === "hold"
              ? "Conserver"
              : "Trader"
          } au mode ${
            nextMode === "hold"
              ? "Conserver"
              : "Trader"
          } ?`
        : `Activer le mode ${
            nextMode === "hold"
              ? "Conserver"
              : "Trader"
          } ?`
    );

    if (!confirmed) {
      return;
    }

    const { error } = await supabase
      .from("portfolios")
      .update({ strategy_mode: nextMode })
      .eq("id", asset.dbId);

    if (error) {
      console.error(
        "Erreur changement stratégie :",
        error
      );
      setMessage(
        "Impossible de modifier la stratégie."
      );
      return;
    }

    setStrategyModes((previousModes) => ({
      ...previousModes,
      [strategyKey]: nextMode,
    }));

    // Les paliers sont maintenant calculés automatiquement :
    // plus de fenêtre de saisie à ouvrir.
  }

  // Bouton Conserver / Trader de la carte : changement immédiat,
  // sans confirmation, enregistré dans Supabase (gardé à la réouverture).
  async function switchStrategyMode(asset, nextMode) {
    const strategyKey = String(asset.dbId);
    const previousMode = strategyModes[strategyKey] || null;
    if (previousMode === nextMode) {
      return;
    }
    setStrategyModes((previousModes) => ({
      ...previousModes,
      [strategyKey]: nextMode,
    }));
    const { error } = await supabase
      .from("portfolios")
      .update({ strategy_mode: nextMode })
      .eq("id", asset.dbId);
    if (error) {
      console.error("Erreur changement de mode :", error);
      setStrategyModes((previousModes) => ({
        ...previousModes,
        [strategyKey]: previousMode,
      }));
      setMessage("Impossible d’enregistrer le mode Conserver / Trader.");
    }
  }

  // Touche Auto / Manuel : enregistre les niveaux manuels d'une position
  async function saveManualLevels(asset, nextEntry) {
    const strategyKey = String(asset.dbId);

    setManualLevels((previous) => ({
      ...previous,
      [strategyKey]: nextEntry,
    }));

    const { error } = await supabase
      .from("portfolios")
      .update({ manual_levels: nextEntry })
      .eq("id", asset.dbId);

    if (error) {
      console.error("Erreur enregistrement niveaux manuels :", error);
      setMessage(
        "Niveaux manuels gardés sur cet appareil seulement (colonne manual_levels absente dans Supabase ?)."
      );
    }
  }

  // Passe une position en Auto ou en Manuel. Au premier passage en
  // Manuel, les cases sont pré-remplies avec les prix automatiques.
  function switchLevelsMode(asset, mode, autoPlan, nextEnabled) {
    const strategyKey = String(asset.dbId);
    const current = manualLevels[strategyKey] || {};
    const slots = manualSlots(mode);
    const roundPrice = (price) =>
      Number(price) > 0 ? Number(Number(price).toPrecision(5)) : null;

    const next = { ...current, enabled: nextEnabled };

    if (nextEnabled && !current[mode]) {
      next[mode] = {
        sells: Array.from({ length: slots.sells }, (_, i) =>
          roundPrice(autoPlan?.sells?.[i]?.price)
        ),
        reloads: Array.from({ length: slots.reloads }, (_, i) =>
          roundPrice(autoPlan?.reloads?.[i]?.price)
        ),
      };
    }

    saveManualLevels(asset, next);
  }

  // Gestion choisie sur la carte (une des 4). Si rien n'a encore été
  // choisi : déduite de l'ancien mode (Trader = bénéfices rapides,
  // Conserver = sécuriser à long terme).
  function currentGestion(asset) {
    const strategyKey = String(asset.dbId);
    const saved = manualLevels[strategyKey]?.gestion;
    if (GESTIONS.some((gestion) => gestion.id === saved)) {
      return saved;
    }
    return strategyModes[strategyKey] === "trade" ? "quick" : "secure";
  }

  // Clic sur une des 4 gestions : on la garde (Supabase + appareil)
  // et on règle le calcul correspondant (Conserver ou Trader).
  function switchGestion(asset, gestion) {
    const strategyKey = String(asset.dbId);
    const current = manualLevels[strategyKey] || {};
    saveManualLevels(asset, { ...current, gestion: gestion.id });
    switchStrategyMode(asset, gestion.mode);
  }

  // Un prix tapé dans une case du mode Manuel
  function updateManualPrice(asset, mode, kind, index, rawValue) {
    const strategyKey = String(asset.dbId);
    const current = manualLevels[strategyKey] || { enabled: true };
    const slots = manualSlots(mode);
    const typed = current[mode] || {
      sells: Array(slots.sells).fill(null),
      reloads: Array(slots.reloads).fill(null),
    };
    const parsed = Number(
      String(rawValue || "")
        .replace(/\s/g, "")
        .replace(/[$US]/g, "")
        .replace(",", ".")
    );
    const value = Number.isFinite(parsed) && parsed > 0 ? parsed : null;
    const list = [...(typed[kind] || [])];

    if ((list[index] ?? null) === value) {
      return;
    }

    list[index] = value;

    saveManualLevels(asset, {
      ...current,
      [mode]: { ...typed, [kind]: list },
    });
  }

  const [investedCapitalUSD, setInvestedCapitalUSD] =
    useState(0);
    const [isDashboardReady, setIsDashboardReady] =
  useState(false);
  const [areInitialPricesLoaded, setAreInitialPricesLoaded] =
  useState(false);

     async function loadInvestedCapital() {
    const {
      data: capitalSettings,
      error: capitalSettingsError,
    } = await supabase
      .from("portfolio_capital_settings")
      .select(
        "historical_invested_usd, tracking_started_at"
      )
      .eq("id", 1)
      .single();

    if (capitalSettingsError) {
      console.error(
        "Erreur chargement capital historique :",
        capitalSettingsError
      );
      return;
    }

    const historicalInvestedUSD = Number(
      capitalSettings?.historical_invested_usd || 0
    );

    const trackingStartedAt =
      capitalSettings?.tracking_started_at || null;

    if (!trackingStartedAt) {
      setInvestedCapitalUSD(
        historicalInvestedUSD
      );
      return;
    }

    const {
      data: externalFundingTransactions,
      error: externalFundingError,
    } = await supabase
      .from("portfolio_transactions")
      .select("external_funding_usd")
      .eq("type", "purchase")
      .eq("is_test", false)
      .gte(
        "created_at",
        trackingStartedAt
      );

    if (externalFundingError) {
      console.error(
        "Erreur chargement fonds externes :",
        externalFundingError
      );

      setInvestedCapitalUSD(
        historicalInvestedUSD
      );
      return;
    }

    const externalFundingUSD = (
      externalFundingTransactions || []
    ).reduce(
      (total, transaction) =>
        total +
        Number(
          transaction.external_funding_usd || 0
        ),
      0
    );

    setInvestedCapitalUSD(
      historicalInvestedUSD +
        externalFundingUSD
    );
  }
   useEffect(() => {
  async function initializeDashboard() {
    setIsDashboardReady(false);

    await Promise.all([
      loadAssets(),
      loadRealizedGains(),
      loadInvestedCapital(),
    ]);

    setIsDashboardReady(true);
  }

  initializeDashboard();
}, []);


  async function loadAssets() {
    const { data, error } = await supabase
      .from("portfolios")
      .select("*")
      .order("id");

    if (error) {
      console.error("Erreur chargement :", error);
      setMessage("Impossible de charger le portefeuille.");
      return;
    }

    // Lire directement le localStorage au moment de la migration.
    // Cela évite d'utiliser un state React potentiellement déjà resynchronisé
    // avant que les anciennes stratégies locales aient été envoyées à Supabase.
    const readLocalStrategyMap = (storageKey) => {
      try {
        const raw = localStorage.getItem(storageKey);
        const parsed = raw ? JSON.parse(raw) : {};
        return parsed && typeof parsed === "object" && !Array.isArray(parsed)
          ? parsed
          : {};
      } catch (error) {
        console.error(`Erreur lecture ${storageKey} :`, error);
        return {};
      }
    };

    const localModes = readLocalStrategyMap("portfolio-strategy-modes");
    const localHoldLevels = readLocalStrategyMap("portfolio-strategy-levels");
    const localTraderLevels = readLocalStrategyMap("portfolio-trader-levels");

    const syncedModes = {};
    const syncedHoldLevels = {};
    const syncedTraderLevels = {};
    const migrations = [];

    (data || []).forEach((item) => {
      const strategyKey = String(item.id);

      const databaseMode =
        item.strategy_mode === "hold" ||
        item.strategy_mode === "trade"
          ? item.strategy_mode
          : null;

      const databaseHoldLevels =
        item.hold_levels &&
        typeof item.hold_levels === "object" &&
        !Array.isArray(item.hold_levels)
          ? item.hold_levels
          : null;

      const databaseTraderLevels = Array.isArray(
        item.trader_levels
      )
        ? item.trader_levels
        : null;

      const fallbackMode = localModes[strategyKey] || null;
      const fallbackHoldLevels =
        localHoldLevels[strategyKey] || null;
      const fallbackTraderLevels = Array.isArray(
        localTraderLevels[strategyKey]
      )
        ? localTraderLevels[strategyKey]
        : null;

      const resolvedMode = databaseMode || fallbackMode;
      const resolvedHoldLevels =
        databaseHoldLevels || fallbackHoldLevels;
      const resolvedTraderLevels =
        databaseTraderLevels || fallbackTraderLevels;

      if (resolvedMode) {
        syncedModes[strategyKey] = resolvedMode;
      }

      if (resolvedHoldLevels) {
        syncedHoldLevels[strategyKey] = resolvedHoldLevels;
      }

      if (resolvedTraderLevels) {
        syncedTraderLevels[strategyKey] = resolvedTraderLevels;
      }

      const migrationPayload = {};

      if (!databaseMode && fallbackMode) {
        migrationPayload.strategy_mode = fallbackMode;
      }

      if (!databaseHoldLevels && fallbackHoldLevels) {
        migrationPayload.hold_levels = fallbackHoldLevels;
      }

      if (!databaseTraderLevels && fallbackTraderLevels) {
        migrationPayload.trader_levels = fallbackTraderLevels;
      }

      if (Object.keys(migrationPayload).length > 0) {
        migrations.push(
          supabase
            .from("portfolios")
            .update(migrationPayload)
            .eq("id", item.id)
        );
      }
    });

    setStrategyModes(syncedModes);

    // Niveaux manuels : Supabase d'abord, sinon la copie de secours
    setManualLevels((previous) => {
      const next = { ...previous };
      (data || []).forEach((item) => {
        if (
          item.manual_levels &&
          typeof item.manual_levels === "object" &&
          !Array.isArray(item.manual_levels)
        ) {
          next[String(item.id)] = item.manual_levels;
        }
      });
      return next;
    });

    setStrategyLevels(syncedHoldLevels);
    setTraderLevels(syncedTraderLevels);

    if (migrations.length > 0) {
      const migrationResults = await Promise.all(migrations);
      const migrationError = migrationResults.find(
        (result) => result.error
      )?.error;

      if (migrationError) {
        console.error(
          "Erreur migration stratégies vers Supabase :",
          migrationError
        );
      }
    }

    setAssets((previousAssets) =>
      (data || [])
        .filter((item) => Number(item.quantite || 0) > 0)
        .map((item) => {
          const existingAsset = previousAssets.find(
            (asset) =>
              asset.dbId === item.id ||
              asset.id === item.crypto
          );

          return {
            dbId: item.id,
            id: item.crypto,
            name: existingAsset?.name || item.crypto,
            symbol: existingAsset?.symbol || "",
            image: existingAsset?.image || "",
            quantity: Number(item.quantite || 0),
            buyPrice: Number(item.prix_achat || 0),
            isTest: Boolean(item.is_test),

            network: item.network || null,
            contractAddress: item.contract_address || null,
            tokenType: item.token_type || null,

            currentPrice: existingAsset?.currentPrice || 0,
            priceChange24h: existingAsset?.priceChange24h || 0,
            priceStatus: existingAsset?.priceStatus || null,
            priceReliable: Boolean(existingAsset?.priceReliable),
            priceTrusted: Boolean(existingAsset?.priceTrusted),
            priceSources: existingAsset?.priceSources || [],
            pendingPrice: existingAsset?.pendingPrice ?? null,
          };
        })
    );
  }

  async function loadRealizedGains() {
    const { data, error } = await supabase
      .from("portfolio_transactions")
      .select(
        "id, portfolio_id, crypto, quantity, unit_price, average_price_before, created_at"
      )
      .eq("type", "sale")
      .eq("is_test", false)
      .order("created_at", { ascending: false });

    if (error) {
      console.error("Erreur chargement gains réalisés :", error);
      return;
    }

    const sales = data || [];
    // Lecture seule : ne jamais recréer des mouvements USDC historiques
    // au chargement. Toute régularisation doit être explicite et traçable.
           const {
      data: reserveMovements,
      error: reserveMovementsError,
    } = await supabase
      .from("usdc_reserve_movements")
      .select(
        "id, source_portfolio_id, source_crypto, destination_portfolio_id, destination_crypto, movement_type, amount_usdc, created_at"
      )
      .order("created_at", { ascending: true });

        if (reserveMovementsError) {
      console.error(
        "Erreur calcul réserves USDC :",
        reserveMovementsError
      );
    } else {
      const reserveBalances = {};

      function ensureReserve(
        portfolioId,
        crypto
      ) {
        const key =
          portfolioId != null
            ? String(portfolioId)
            : "";

        if (!key) {
          return null;
        }

        if (!reserveBalances[key]) {
          reserveBalances[key] = {
            portfolioId,
            crypto: String(crypto || ""),
            availableUsdc: 0,
            movements: [],
          };
        }

        return reserveBalances[key];
      }

      (reserveMovements || []).forEach(
        (movement) => {
          const sourcePortfolioId =
            movement.source_portfolio_id != null
              ? String(
                  movement.source_portfolio_id
                )
              : "";

          const destinationPortfolioId =
            movement.destination_portfolio_id != null
              ? String(
                  movement.destination_portfolio_id
                )
              : "";

          const sourceCrypto = String(
            movement.source_crypto || ""
          );

          const destinationCrypto = String(
            movement.destination_crypto || ""
          );

          const amount = Number(
            movement.amount_usdc || 0
          );

          if (
            !Number.isFinite(amount) ||
            amount <= 0
          ) {
            return;
          }

          // Régularisation explicite du solde USDC, sans vente ni achat.
          if (movement.movement_type === "adjustment") {
            const reserve = ensureReserve(
              movement.source_portfolio_id,
              sourceCrypto
            );

            if (!reserve) return;

            reserve.availableUsdc -= amount;
            reserve.movements.push({
              ...movement,
              reserveDirection: "out",
            });
            return;
          }

          if (movement.movement_type === "sale") {
            const sourceReserve =
              ensureReserve(
                movement.source_portfolio_id,
                sourceCrypto
              );

            if (!sourceReserve) {
              return;
            }

            sourceReserve.availableUsdc +=
              amount;

            sourceReserve.movements.push({
              ...movement,
              reserveDirection: "in",
            });

            return;
          }

          if (
            movement.movement_type ===
            "reload"
          ) {
            const sourceReserve =
              ensureReserve(
                movement.source_portfolio_id,
                sourceCrypto
              );

            if (!sourceReserve) {
              return;
            }

            sourceReserve.availableUsdc -=
              amount;

            sourceReserve.movements.push({
              ...movement,
              reserveDirection: "out",
            });

            return;
          }

          if (
            movement.movement_type ===
            "transfer"
          ) {
            if (
              !sourcePortfolioId ||
              !destinationPortfolioId
            ) {
              return;
            }

            const sourceReserve =
              ensureReserve(
                movement.source_portfolio_id,
                sourceCrypto
              );

            const destinationReserve =
              ensureReserve(
                movement.destination_portfolio_id,
                destinationCrypto
              );

            if (
              !sourceReserve ||
              !destinationReserve
            ) {
              return;
            }

            sourceReserve.availableUsdc -=
              amount;

            sourceReserve.movements.push({
              ...movement,
              reserveDirection: "out",
            });

            destinationReserve.availableUsdc +=
              amount;

            destinationReserve.movements.push({
              ...movement,
              reserveDirection: "in",
            });
          }
        }
      );

           setAvailableUsdcByToken(
        reserveBalances
      );
    }

    const detailedSales = sales.map((transaction) => {
      const quantity = Number(transaction.quantity || 0);
      const salePrice = Number(transaction.unit_price || 0);
      const averagePriceBefore = Number(
        transaction.average_price_before || 0
      );

      const gain =
       realizedGain({ salePrice, averagePriceBefore, quantity }); 

      return {
        ...transaction,
        quantity,
        gain,
      };
    });

        const totalGain = detailedSales.reduce(
      (total, transaction) => total + transaction.gain,
      0
    );

    const salesByToken = detailedSales.reduce(
      (result, transaction) => {
        const tokenKey = String(
          transaction.crypto || ""
        );

        const saleAmount =
          Number(transaction.quantity || 0) *
          Number(transaction.unit_price || 0);

        if (!tokenKey) {
          return result;
        }

        if (!result[tokenKey]) {
          result[tokenKey] = {
            crypto: tokenKey,
            totalSalesUSD: 0,
            saleCount: 0,
          };
        }

        result[tokenKey].totalSalesUSD +=
          saleAmount;

        result[tokenKey].saleCount += 1;

        return result;
      },
      {}
    );

    const totalSalesUSD = Object.values(
      salesByToken
    ).reduce(
      (total, tokenSales) =>
        total + tokenSales.totalSalesUSD,
      0
    );

    setRealizedGainUSD(totalGain);
    setRealizedGainDetails(detailedSales);
    setRealizedSalesUSD(totalSalesUSD);
    setRealizedSalesByToken(salesByToken);
  }

  useEffect(() => {
    const searchText = form.search.trim();

    if (selectedToken && searchText === selectedToken.name) {
      setSearchResults([]);
      return;
    }

    if (searchText.length < 2) {
      setSearchResults([]);
      setIsSearching(false);
      return;
    }

    const timeout = setTimeout(async () => {
      setIsSearching(true);

      try {
        const response = await fetch(
          `https://api.coingecko.com/api/v3/search?query=${encodeURIComponent(
            searchText
          )}`
        );

        if (!response.ok) {
          throw new Error("Erreur de recherche CoinGecko");
        }

        const data = await response.json();

        const [
          coinsListResponse,
          assetPlatformsResponse,
        ] = await Promise.all([
          fetch(
            "https://api.coingecko.com/api/v3/coins/list?include_platform=true"
          ),
          fetch(
            "https://api.coingecko.com/api/v3/asset_platforms"
          ),
        ]);

        const coinsList = coinsListResponse.ok
          ? await coinsListResponse.json()
          : [];

        const assetPlatforms = assetPlatformsResponse.ok
          ? await assetPlatformsResponse.json()
          : [];

        const coinsById = new Map(
          coinsList.map((coin) => [coin.id, coin])
        );

        const results = (data.coins || [])
          .slice(0, 20)
          .map((coin) => {
            const fullCoin = coinsById.get(coin.id);
            const networkOptions = [];

            const nativePlatform = assetPlatforms.find(
              (platform) =>
                platform?.native_coin_id === coin.id
            );

            if (nativePlatform?.id) {
              networkOptions.push({
                network: nativePlatform.id,
                contractAddress: null,
                tokenType: "native",
              });
            }

            Object.entries(
              fullCoin?.platforms || {}
            ).forEach(([network, contractAddress]) => {
              if (
                String(network || "").trim() === "" ||
                String(contractAddress || "").trim() === ""
              ) {
                return;
              }

              networkOptions.push({
                network,
                contractAddress,
                tokenType: coin.name
                  ?.toLowerCase()
                  .includes("wrapped")
                  ? "wrapped"
                  : "contract",
              });
            });

            return {
              id: coin.id,
              name: coin.name,
              symbol: coin.symbol?.toUpperCase() || "",
              image: coin.large || coin.thumb || "",
              marketCapRank: coin.market_cap_rank,
              networkOptions,
            };
          });

        setSearchResults(results);
      } catch (error) {
        console.error("Erreur recherche crypto :", error);
        setSearchResults([]);
      } finally {
        setIsSearching(false);
      }
    }, 500);

    return () => clearTimeout(timeout);
  }, [form.search, selectedToken]);

  function selectToken(token) {
    const networkOptions = token.networkOptions || [];

    setSelectedToken(token);

    setSelectedNetworkOption(
      networkOptions.length === 1
        ? networkOptions[0]
        : null
    );

    setForm((previousForm) => ({
      ...previousForm,
      search: token.name,
    }));

    setSearchResults([]);
    setMessage("");
  }

  function resetForm() {
    setForm({
      search: "",
      quantity: "",
      buyPrice: "",
    });

    setSelectedToken(null);
    setSearchResults([]);
    setIsTestPosition(false);
  }

       async function insertTransaction({
    portfolioId,
    crypto,
    type,
    quantity,
    unitPrice,
    quantityBefore,
    averagePriceBefore,
    quantityAfter,
    averagePriceAfter,
    isTest = false,
    externalFundingUSD = 0,
  }) {
    const { data, error } = await supabase
      .from("portfolio_transactions")
      .insert([
        {
          portfolio_id: portfolioId,
          crypto,
          type,
          quantity,
          unit_price: unitPrice,
          quantity_before: quantityBefore,
          average_price_before: averagePriceBefore,
          quantity_after: quantityAfter,
          average_price_after: averagePriceAfter,
          is_test: isTest,
          external_funding_usd:
            type === "purchase"
              ? Number(externalFundingUSD || 0)
              : 0,
        },
      ])
      .select("id")
      .single();

    if (error) {
      throw error;
    }

    return data?.id ?? null;
  }

  useEffect(() => {
    async function fetchFX() {
      try {
        const response = await fetch(
          "https://api.frankfurter.dev/v2/rate/usd/eur"
        );

        if (!response.ok) {
          throw new Error("Erreur taux de change");
        }

        const data = await response.json();
        const rate = Number(data?.rate);

        if (rate > 0) {
          setUsdToEur(rate);
        }
      } catch (error) {
        console.error("Erreur taux USD/EUR :", error);
      }
    }

    fetchFX();

    const interval = setInterval(fetchFX, 60000);

    return () => clearInterval(interval);
  }, []);

  useEffect(() => {
    if (assets.length === 0) {
      return;
    }

    let isCancelled = false;

   async function fetchCoinLoreAssets() {
  const response = await fetch(
    "https://api.coinlore.net/api/tickers/?start=0&limit=100"
  );

  if (!response.ok) {
    throw new Error(
      `CoinLore HTTP ${response.status}`
    );
  }

  const result = await response.json();

  return Array.isArray(result?.data)
    ? result.data
    : [];
}
    // Identifiant à utiliser pour le prix : le bon, si le contrôle
    // d'identité en a trouvé un autre que celui enregistré.
    const priceIdOf = (asset) =>
      String(
        priceIdOverridesRef.current[asset.id]?.id || asset.id || ""
      )
        .trim()
        .toLowerCase();

    // Contrôle d'identité (une fois par ouverture de l'appli et par
    // crypto) : si une autre fiche du même nom a le vrai prix, on la
    // retient et on relance tout de suite la lecture des prix.
    async function runIdentityCheck(asset, symbol) {
      const currentId = priceIdOf(asset);

      try {
        const params = new URLSearchParams({
          symbol,
          current: currentId,
        });
        const response = await fetch(`/api/identity?${params}`);

        if (!response.ok) {
          console.warn(
            `Contrôle d'identité impossible pour ${asset.id} (${response.status})`
          );
          return;
        }

        const result = await response.json();

        console.log(`Contrôle d'identité ${asset.id} :`, result);

        if (
          result?.decision === "remplacer" &&
          result.id &&
          result.id !== currentId &&
          !isCancelled
        ) {
          console.warn(
            `${asset.id} : mauvais jeton suivi, remplacé par ${result.id} (${result.reason})`
          );

          priceIdOverridesRef.current = {
            ...priceIdOverridesRef.current,
            [asset.id]: {
              id: result.id,
              reason: result.reason,
              checkedAt: new Date().toISOString(),
            },
          };
          setPriceIdOverrides(priceIdOverridesRef.current);
          identitySwitchedRef.current[String(asset.dbId)] = true;

          // On force une nouvelle lecture CoinGecko avec le bon identifiant
          coinGeckoCacheRef.current = { ids: "", fetchedAt: 0, data: [] };
          fetchPricesAndMetadata();
        }
      } catch (error) {
        console.warn(`Contrôle d'identité impossible pour ${asset.id} :`, error);
      }
    }

    async function fetchPricesAndMetadata() {
      try {
     
 
        const uniqueIds = [
          ...new Set(assets.map((asset) => priceIdOf(asset))),
        ]
          .filter(Boolean)
          .join(",");

        if (!uniqueIds) {
          return;
        }

     let data = [];
     let coinGeckoFresh = false;

try {
  const cache = coinGeckoCacheRef.current;
  const cacheIsRecent =
    cache.ids === uniqueIds &&
    Date.now() - cache.fetchedAt < 5 * 60 * 1000;

  if (cacheIsRecent) {
    data = cache.data;
  } else {
    const response = await fetch(
      `/api/coingecko?vs_currency=usd&ids=${encodeURIComponent(uniqueIds)}`
    );

    if (response.ok) {
      data = await response.json();
      coinGeckoCacheRef.current = {
        ids: uniqueIds,
        fetchedAt: Date.now(),
        data: Array.isArray(data) ? data : [],
      };
      coinGeckoFresh = true;
    } else {
      console.warn(
        `CoinGecko indisponible (${response.status}). Utilisation des sources secondaires.`
      );
      // On réutilise la dernière réponse connue si elle a moins de 30 min
      if (
        cache.ids === uniqueIds &&
        Date.now() - cache.fetchedAt < 30 * 60 * 1000
      ) {
        data = cache.data;
      }
    }
  }
} catch (coinGeckoError) {
  console.warn(
    "CoinGecko inaccessible. Utilisation des sources secondaires.",
    coinGeckoError
  );
}

   if (isCancelled) {
  return;
}

let coinLoreData = [];

try {
  console.log("COINLORE AVANT APPEL");

  coinLoreData = await fetchCoinLoreAssets();

  console.log(
    "COINLORE APRES APPEL",
    coinLoreData.length
  );
} catch (coinLoreError) {
  console.warn(
    "CoinLore inaccessible. Utilisation des autres sources secondaires.",
    coinLoreError
  );
}

// Source supplémentaire : Binance (données publiques, sans clé)
const binanceBySymbol = new Map();

try {
  const binanceResponse = await fetch(
    "https://data-api.binance.vision/api/v3/ticker/price"
  );

  if (binanceResponse.ok) {
    const tickers = await binanceResponse.json();
    const byQuote = { USDT: new Map(), USDC: new Map(), FDUSD: new Map() };

    (Array.isArray(tickers) ? tickers : []).forEach((ticker) => {
      const pair = String(ticker?.symbol || "");
      const price = Number(ticker?.price);

      if (!(price > 0)) {
        return;
      }

      for (const quote of Object.keys(byQuote)) {
        if (pair.endsWith(quote)) {
          byQuote[quote].set(pair.slice(0, -quote.length), price);
          break;
        }
      }
    });

    // Priorité aux paires en USDT, puis USDC, puis FDUSD
    ["FDUSD", "USDC", "USDT"].forEach((quote) => {
      byQuote[quote].forEach((price, base) => {
        binanceBySymbol.set(base, price);
      });
    });
  } else {
    console.warn(`Binance indisponible (${binanceResponse.status}).`);
  }
} catch (binanceError) {
  console.warn("Binance inaccessible.", binanceError);
}

const coinLoreBySymbol = new Map(
  coinLoreData
    .filter((coin) => coin?.symbol)
    .map((coin) => [
      String(coin.symbol).toUpperCase(),
      coin,
    ])
);

const coinLoreByName = new Map(
  coinLoreData
    .filter((coin) => coin?.name)
    .map((coin) => [
      String(coin.name)
        .toLowerCase()
        .replace(/[^a-z0-9]/g, ""),
      coin,
    ])
);

console.log(
  "DIAGNOSTIC PRIX",
  assets.map((asset) => {
    const nameKey = String(
      asset.name || asset.id || ""
    )
      .toLowerCase()
      .replace(/[^a-z0-9]/g, "");

    return {
      id: asset.id,
      symbol: asset.symbol,
      name: asset.name,
      coinLoreMatch:
        coinLoreByName.get(nameKey)?.name || null,
      coinLorePrice:
        coinLoreByName.get(nameKey)?.price_usd || null,
    };
  })
);    

        const coinMap = new Map(
          data.map((coin) => [
            coin.id,
            {
              name: coin.name,
              symbol:
                coin.symbol?.toUpperCase() || "",
              image: coin.image || "",
              currentPrice:
                coin.current_price !== null &&
                coin.current_price !== undefined &&
                Number(coin.current_price) > 0
                  ? Number(coin.current_price)
                  : null,
              priceChange24h:
                coin.price_change_percentage_24h !==
                  null &&
                coin.price_change_percentage_24h !==
                  undefined
                  ? Number(
                      coin.price_change_percentage_24h
                    )
                  : null,
            },
          ])
        );

        const dexChainAliases = {
          "binance-smart-chain": "bsc",
          ethereum: "ethereum",
          "polygon-pos": "polygon",
          solana: "solana",
          base: "base",
          "arbitrum-one": "arbitrum",
          "optimistic-ethereum": "optimism",
          avalanche: "avalanche",
        };

        const updatedAssets = await Promise.all(
          assets.map(async (asset) => {
        
const coinData = coinMap.get(priceIdOf(asset));
   
            

if (String(asset.id).toLowerCase().includes("grass")) {

  console.log("DIAGNOSTIC COINGECKO", {
    assetId: asset.id,
    coinFound: Boolean(coinData),
    price: coinData?.currentPrice ?? null,
    availableIds: [...coinMap.keys()],
  });
}

            const assetSymbol = String(
  coinData?.symbol ||
  asset.symbol ||
  ""
).toUpperCase();

const assetNameKey = String(
  asset.name ||
  asset.id ||
  ""
)
  .toLowerCase()
  .replace(/[^a-z0-9]/g, "");

const coinLoreCoin =
  (assetSymbol
    ? coinLoreBySymbol.get(assetSymbol)
    : null) ||
  (assetNameKey
    ? coinLoreByName.get(assetNameKey)
    : null);

            // ------------------------------------------------------
            // Vérification du prix par plusieurs sources
            // ------------------------------------------------------
            const candidates = [];

            // CoinGecko (réponse gardée jusqu'à 5 min) et CoinLore
            // (mis à jour lentement) sont des sources "lentes" : elles
            // peuvent confirmer un prix, pas contredire une source rapide.
            if (
              coinData?.currentPrice !== null &&
              coinData?.currentPrice !== undefined
            ) {
              candidates.push({
                source: "CoinGecko",
                price: coinData.currentPrice,
                slow: true,
              });
            }

            const binanceGuardKey = String(asset.dbId);
            const todayKeyForBinance = new Date()
              .toISOString()
              .slice(0, 10);

            if (
              binanceBlockedRef.current[binanceGuardKey] &&
              binanceBlockedRef.current[binanceGuardKey] !==
                todayKeyForBinance
            ) {
              delete binanceBlockedRef.current[binanceGuardKey];
            }

            const binancePrice = assetSymbol
              ? binanceBySymbol.get(assetSymbol)
              : null;

            // Contrôle d'identité : avec un CoinGecko tout frais, un écart
            // de plus de 30 % veut dire que Binance parle d'une autre
            // crypto qui a le même symbole.
            if (
              binancePrice &&
              coinGeckoFresh &&
              Number(coinData?.currentPrice) > 0 &&
              Math.abs(binancePrice - coinData.currentPrice) /
                coinData.currentPrice >
                0.3
            ) {
              binanceBlockedRef.current[binanceGuardKey] =
                todayKeyForBinance;
              console.warn(
                `Binance ignoré pour ${asset.id} : symbole ${assetSymbol} sans doute partagé avec une autre crypto.`
              );
            }

            if (
              binancePrice &&
              !binanceBlockedRef.current[binanceGuardKey]
            ) {
              candidates.push({
                source: "Binance",
                price: binancePrice,
              });
            }

            if (Number(coinLoreCoin?.price_usd) > 0) {
              candidates.push({
                source: "CoinLore",
                price: Number(coinLoreCoin.price_usd),
                slow: true,
              });
            }

            let priceChange24h =
              coinData?.priceChange24h !== null &&
              coinData?.priceChange24h !== undefined
                ? coinData.priceChange24h
                : asset.priceChange24h;

            if (asset.contractAddress) {
              try {
                const dexResponse = await fetch(
                  `https://api.dexscreener.com/latest/dex/tokens/${asset.contractAddress}`
                );

                if (dexResponse.ok) {
                  const dexData =
                    await dexResponse.json();

                  const dexChainId =
                    dexChainAliases[asset.network] ||
                    asset.network;

                  const bestPair = (
                    dexData?.pairs || []
                  )
                    .filter(
                      (pair) =>
                        pair?.chainId ===
                          dexChainId &&
                        Number(pair?.priceUsd) > 0 &&
                        // Le prix d'une paire est celui de son 1er jeton.
                        // Si notre jeton est le 2e de la paire, ce prix
                        // est celui de l'AUTRE jeton : on l'ignore.
                        String(pair?.baseToken?.address || "").toLowerCase() ===
                          String(asset.contractAddress).toLowerCase() &&
                        // Une réserve d'échange minuscule peut afficher
                        // n'importe quel prix
                        Number(pair?.liquidity?.usd || 0) >= 10000
                    )
                    .sort(
                      (a, b) =>
                        Number(
                          b?.liquidity?.usd || 0
                        ) -
                        Number(
                          a?.liquidity?.usd || 0
                        )
                    )[0];

                  const dexGuardKey = String(asset.dbId);
                  const todayKeyForDex = new Date()
                    .toISOString()
                    .slice(0, 10);

                  if (
                    dexBlockedRef.current[dexGuardKey] &&
                    dexBlockedRef.current[dexGuardKey] !== todayKeyForDex
                  ) {
                    delete dexBlockedRef.current[dexGuardKey];
                  }

                  // Contrôle : avec un CoinGecko tout frais, un écart de
                  // plus de 30 % veut dire que DexScreener ne parle pas du
                  // bon jeton (ou d'une réserve d'échange au prix faux).
                  if (
                    bestPair &&
                    coinGeckoFresh &&
                    Number(coinData?.currentPrice) > 0 &&
                    Math.abs(
                      Number(bestPair.priceUsd) - coinData.currentPrice
                    ) /
                      coinData.currentPrice >
                      0.3
                  ) {
                    dexBlockedRef.current[dexGuardKey] = todayKeyForDex;
                    console.warn(
                      `DexScreener ignoré pour ${asset.id} : ${Number(
                        bestPair.priceUsd
                      )} $ contre ${coinData.currentPrice} $ sur CoinGecko (adresse du jeton à vérifier).`
                    );
                  }

                  if (bestPair && !dexBlockedRef.current[dexGuardKey]) {
                    candidates.push({
                      source: "DexScreener",
                      price: Number(bestPair.priceUsd),
                    });

                    if (
                      (coinData?.priceChange24h === null ||
                        coinData?.priceChange24h === undefined) &&
                      bestPair?.priceChange?.h24 !== null &&
                      bestPair?.priceChange?.h24 !== undefined
                    ) {
                      priceChange24h = Number(
                        bestPair.priceChange.h24
                      );
                    }
                  }
                }
              } catch (dexError) {
                console.error(
                  `Erreur DEX Screener pour ${asset.id} :`,
                  dexError
                );
              }
            }

            // Source de secours : DexScreener par le symbole, pour les
            // cryptos sans adresse de jeton qui n'ont qu'une seule source.
            // Contrôle d'identité : le prix doit être à moins de 30 % du
            // prix connu, sinon c'est une autre crypto au même symbole.
            const hasDexScreener = candidates.some(
              (candidate) => candidate.source === "DexScreener"
            );
            const referenceForDex =
              Number(coinData?.currentPrice) > 0
                ? Number(coinData.currentPrice)
                : Number(asset.currentPrice);

            if (
              candidates.length < 2 &&
              !hasDexScreener &&
              assetSymbol &&
              referenceForDex > 0
            ) {
              try {
                const searchResponse = await fetch(
                  `https://api.dexscreener.com/latest/dex/search?q=${encodeURIComponent(
                    assetSymbol
                  )}`
                );

                if (searchResponse.ok) {
                  const searchData = await searchResponse.json();

                  const bestPair = (searchData?.pairs || [])
                    .filter(
                      (pair) =>
                        String(pair?.baseToken?.symbol || "").toUpperCase() ===
                          assetSymbol &&
                        Number(pair?.priceUsd) > 0 &&
                        Number(pair?.liquidity?.usd || 0) >= 20000 &&
                        Math.abs(Number(pair.priceUsd) - referenceForDex) /
                          referenceForDex <=
                          0.3
                    )
                    .sort(
                      (a, b) =>
                        Number(b?.liquidity?.usd || 0) -
                        Number(a?.liquidity?.usd || 0)
                    )[0];

                  if (bestPair) {
                    candidates.push({
                      source: "DexScreener",
                      price: Number(bestPair.priceUsd),
                    });
                  }
                }
              } catch (dexSearchError) {
                console.warn(
                  `Recherche DexScreener impossible pour ${asset.id} :`,
                  dexSearchError
                );
              }
            }

            const guardKey = String(asset.dbId);

            // Identifiant tout juste corrigé : l'ancien prix était faux,
            // on ne s'en sert pas comme référence.
            const identityJustSwitched = Boolean(
              identitySwitchedRef.current[guardKey]
            );

            if (identityJustSwitched) {
              delete identitySwitchedRef.current[guardKey];
              delete priceGuardRef.current[guardKey];
            }

            const consensus = buildPriceConsensus({
              candidates,
              previous: identityJustSwitched
                ? null
                : priceGuardRef.current[guardKey] ||
                (Number(asset.currentPrice) > 0
                  ? {
                      confirmedPrice: Number(
                        asset.currentPrice
                      ),
                    }
                  : null),
            });

            priceGuardRef.current[guardKey] =
              consensus.state;

            // Une seule source (ou des sources en désaccord) : on vérifie
            // que la crypto suit bien le bon jeton.
            if (
              (consensus.status === "source unique" ||
                consensus.status === "désaccord") &&
              assetSymbol &&
              !identityCheckedRef.current[asset.id]
            ) {
              identityCheckedRef.current[asset.id] = true;
              runIdentityCheck(asset, assetSymbol);
            }

            if (consensus.rejected.length > 0) {
              console.warn(
                `Prix écarté(s) pour ${asset.id} :`,
                JSON.stringify(consensus.rejected),
                "| sources :",
                JSON.stringify(candidates)
              );
            }

            const currentPrice =
              consensus.price ?? asset.currentPrice;

            return {
              ...asset,
              ...(coinData || {}),
              currentPrice,
              priceChange24h,
              priceStatus: consensus.status,
              priceReliable: consensus.reliable,
              priceTrusted: consensus.trusted,
              priceSources: consensus.sources,
              pendingPrice: consensus.pendingPrice,
            };
          })
        );

                if (!isCancelled) {
          setAssets((latestAssets) =>
            latestAssets.map((latestAsset) => {
              const refreshedAsset =
                updatedAssets.find(
                  (updatedAsset) =>
                    updatedAsset.dbId ===
                    latestAsset.dbId
                );

              if (!refreshedAsset) {
                return latestAsset;
              }

              return {
                ...latestAsset,
                name: refreshedAsset.name,
                symbol: refreshedAsset.symbol,
                image: refreshedAsset.image,
                currentPrice:
                  refreshedAsset.currentPrice,
                priceChange24h:
                  refreshedAsset.priceChange24h,
                priceStatus:
                  refreshedAsset.priceStatus,
                priceReliable:
                  refreshedAsset.priceReliable,
                priceTrusted:
                  refreshedAsset.priceTrusted,
                priceSources:
                  refreshedAsset.priceSources,
                pendingPrice:
                  refreshedAsset.pendingPrice,
              };
            })
          );
        }
        setAreInitialPricesLoaded(true);
      } catch (error) {
        console.error("Erreur prix crypto :", error);
      }
    }

    fetchPricesAndMetadata();

    const interval = setInterval(
      fetchPricesAndMetadata,
      30000
    );

    return () => {
      isCancelled = true;
      clearInterval(interval);
    };
  }, [assets.length]);

    async function addAsset() {
    const quantity = Number(form.quantity);
    const buyPrice = Number(form.buyPrice);

    if (!selectedToken) {
      setMessage(
        "Sélectionne une crypto dans la liste."
      );
      return;
    }

    if (
      !Number.isFinite(quantity) ||
      quantity <= 0
    ) {
      setMessage(
        "Entre une quantité supérieure à zéro."
      );
      return;
    }

    if (
      !Number.isFinite(buyPrice) ||
      buyPrice <= 0
    ) {
      setMessage(
        "Entre un prix d’achat supérieur à zéro."
      );
      return;
    }

    setIsAdding(true);
    setMessage("");

    try {
      const purchaseAmount =
        quantity * buyPrice;

      let remainingAmount =
        purchaseAmount;

      const selectedReserves =
        purchaseFunding.selectedReserveIds
          .map(
            (reserveId) =>
              availableUsdcByToken[
                String(reserveId)
              ]
          )
          .filter(
            (reserve) =>
              reserve &&
              Number(
                reserve.availableUsdc || 0
              ) > 0
          );

      const reserveAllocations = [];

      selectedReserves.forEach(
        (reserve) => {
          if (remainingAmount <= 0) {
            return;
          }

          const availableAmount =
            Number(
              reserve.availableUsdc || 0
            );

          const usedAmount = Math.min(
            availableAmount,
            remainingAmount
          );

          if (usedAmount <= 0) {
            return;
          }

          reserveAllocations.push({
            sourcePortfolioId:
              reserve.portfolioId,
            sourceCrypto:
              String(
                reserve.crypto || ""
              ),
            amountUsdc: usedAmount,
          });

          remainingAmount -= usedAmount;
        }
      );

      const externalFundingUSD =
        Math.max(0, remainingAmount);

      const existingAsset = assets.find(
        (asset) =>
          asset.id === selectedToken.id &&
          Boolean(asset.isTest) ===
            Boolean(isTestPosition)
      );

      if (existingAsset) {
        const quantityBefore =
          existingAsset.quantity;

        const averagePriceBefore =
          existingAsset.buyPrice;

        const oldInvestment =
          quantityBefore *
          averagePriceBefore;

        const newInvestment =
          quantity * buyPrice;

        const quantityAfter =
          quantityBefore + quantity;

        const averagePriceAfter =
          (oldInvestment + newInvestment) /
          quantityAfter;

        const { error } = await supabase
          .from("portfolios")
          .update({
            quantite: quantityAfter,
            prix_achat: averagePriceAfter,
          })
          .eq("id", existingAsset.dbId);

        if (error) throw error;

        const transactionId =
          await insertTransaction({
            portfolioId:
              existingAsset.dbId,
            crypto: selectedToken.id,
            type: "purchase",
            quantity,
            unitPrice: buyPrice,
            quantityBefore,
            averagePriceBefore,
            quantityAfter,
            averagePriceAfter,
            isTest: Boolean(
              existingAsset.isTest
            ),
            externalFundingUSD,
          });

        if (!transactionId) {
          throw new Error(
            "Identifiant de transaction introuvable."
          );
        }

        if (
          reserveAllocations.length > 0
        ) {
          const {
            error: reserveError,
          } = await supabase
            .from(
              "usdc_reserve_movements"
            )
            .insert(
              reserveAllocations.map(
                (allocation) => ({
                  source_portfolio_id:
                    allocation.sourcePortfolioId,
                  source_crypto:
                    allocation.sourceCrypto,
                  destination_portfolio_id:
                    null,
                  destination_crypto: null,
                  movement_type: "reload",
                  amount_usdc:
                    allocation.amountUsdc,
                  related_transaction_id:
                    transactionId,
                })
              )
            );

          if (reserveError) {
            await supabase
              .from(
                "portfolio_transactions"
              )
              .delete()
              .eq("id", transactionId);

            await supabase
              .from("portfolios")
              .update({
                quantite:
                  quantityBefore,
                prix_achat:
                  averagePriceBefore,
              })
              .eq(
                "id",
                existingAsset.dbId
              );

            throw reserveError;
          }
        }

        setMessage(
          `${selectedToken.name} a été mis à jour avec le nouveau prix moyen.`
        );
      } else {
        const { data, error } =
          await supabase
            .from("portfolios")
            .insert([
              {
                crypto:
                  selectedToken.id,
                quantite: quantity,
                prix_achat: buyPrice,
                is_test:
                  isTestPosition,
                network:
                  selectedNetworkOption?.network ||
                  null,
                contract_address:
                  selectedNetworkOption?.contractAddress ||
                  null,
                token_type:
                  selectedNetworkOption?.tokenType ||
                  null,
              },
            ])
            .select("id")
            .single();

        if (error) throw error;

        const transactionId =
          await insertTransaction({
            portfolioId: data.id,
            crypto: selectedToken.id,
            type: "purchase",
            quantity,
            unitPrice: buyPrice,
            quantityBefore: 0,
            averagePriceBefore: 0,
            quantityAfter: quantity,
            averagePriceAfter: buyPrice,
            isTest: isTestPosition,
            externalFundingUSD,
          });

        if (!transactionId) {
          await supabase
            .from("portfolios")
            .delete()
            .eq("id", data.id);

          throw new Error(
            "Identifiant de transaction introuvable."
          );
        }

        if (
          reserveAllocations.length > 0
        ) {
          const {
            error: reserveError,
          } = await supabase
            .from(
              "usdc_reserve_movements"
            )
            .insert(
              reserveAllocations.map(
                (allocation) => ({
                  source_portfolio_id:
                    allocation.sourcePortfolioId,
                  source_crypto:
                    allocation.sourceCrypto,
                  destination_portfolio_id:
                    null,
                  destination_crypto: null,
                  movement_type: "reload",
                  amount_usdc:
                    allocation.amountUsdc,
                  related_transaction_id:
                    transactionId,
                })
              )
            );

          if (reserveError) {
            await supabase
              .from(
                "portfolio_transactions"
              )
              .delete()
              .eq("id", transactionId);

            await supabase
              .from("portfolios")
              .delete()
              .eq("id", data.id);

            throw reserveError;
          }
        }

        setMessage(
          `${selectedToken.name} a été ajouté au portefeuille.`
        );
      }

      resetForm();

      setPurchaseFunding({
        selectedReserveIds: [],
      });

      await loadAssets();
      await loadRealizedGains();
await loadInvestedCapital();
    } catch (error) {
      console.error(
        "Erreur ajout / mise à jour :",
        error
      );

      setMessage(
        `Enregistrement impossible : ${
          error?.message ||
          "erreur inconnue"
        }`
      );
    } finally {
      setIsAdding(false);
    }
  }

   function openTransactionForm(
    asset,
    type = "purchase"
  ) {
    setEditingAsset(asset);
    setTransactionType(type);

    setTransactionForm({
      quantity: "",
      unitPrice: "",
    });

    setPurchaseFunding({
      selectedReserveIds: [],
    });

    setTransactionMessage("");
    setMessage("");
  }

  function closeTransactionForm() {
    setEditingAsset(null);
    setTransactionType("purchase");

    setTransactionForm({
      quantity: "",
      unitPrice: "",
    });

    setPurchaseFunding({
      selectedReserveIds: [],
    });

    setTransactionMessage("");
    setIsSavingTransaction(false);
  }
   async function saveTransaction() {
    if (
      !editingAsset ||
      isSavingTransaction
    ) {
      return;
    }

    const quantity = Number(
      transactionForm.quantity
    );

    const unitPrice = Number(
      transactionForm.unitPrice
    );

    const quantityBefore = Number(
      editingAsset.quantity
    );

    const averagePriceBefore = Number(
      editingAsset.buyPrice
    );

    const portfolioId = editingAsset.dbId;

    if (
      !Number.isFinite(quantity) ||
      quantity <= 0
    ) {
      setTransactionMessage(
        "Entre une quantité supérieure à zéro."
      );
      return;
    }

    if (
      !Number.isFinite(unitPrice) ||
      unitPrice <= 0
    ) {
      setTransactionMessage(
        transactionType === "purchase"
          ? "Entre le prix du nouvel achat."
          : "Entre le prix de vente."
      );
      return;
    }

    if (
      transactionType === "sale" &&
      quantity > quantityBefore
    ) {
      setTransactionMessage(
        `La quantité vendue ne peut pas dépasser ${formatNumber(
          quantityBefore
        )}.`
      );

      return;
    }

    setIsSavingTransaction(true);
    setTransactionMessage("");

    try {
      if (transactionType === "purchase") {
        const quantityAfter =
          quantityBefore + quantity;

        const averagePriceAfter =
                 positionAfterPurchase({
            quantityBefore,
            averagePriceBefore,
            quantity,
            unitPrice,
          }).averagePriceAfter;

        const purchaseAmount =
          quantity * unitPrice;

        let remainingAmount =
          purchaseAmount;

        const selectedReserves =
          purchaseFunding.selectedReserveIds
            .map(
              (reserveId) =>
                availableUsdcByToken[
                  String(reserveId)
                ]
            )
            .filter(
              (reserve) =>
                reserve &&
                Number(
                  reserve.availableUsdc || 0
                ) > 0
            )
            .sort((a, b) => {
              const aIsCurrent =
                String(a.portfolioId) ===
                String(portfolioId);

              const bIsCurrent =
                String(b.portfolioId) ===
                String(portfolioId);

              if (
                aIsCurrent !== bIsCurrent
              ) {
                return aIsCurrent ? -1 : 1;
              }

              return 0;
            });

        const reserveAllocations = [];

        selectedReserves.forEach(
          (reserve) => {
            if (remainingAmount <= 0) {
              return;
            }

            const availableAmount =
              Number(
                reserve.availableUsdc || 0
              );

            const usedAmount = Math.min(
              availableAmount,
              remainingAmount
            );

            if (usedAmount <= 0) {
              return;
            }

            reserveAllocations.push({
              sourcePortfolioId:
                reserve.portfolioId,
              sourceCrypto:
                String(
                  reserve.crypto || ""
                ),
              amountUsdc: usedAmount,
            });

            remainingAmount -=
              usedAmount;
          }
        );

        const externalFundingUSD =
          Math.max(0, remainingAmount);

        const { error } = await supabase
          .from("portfolios")
          .update({
            quantite: quantityAfter,
            prix_achat: averagePriceAfter,
          })
          .eq("id", portfolioId);

        if (error) throw error;

        const transactionId =
          await insertTransaction({
            portfolioId,
            crypto: editingAsset.id,
            type: "purchase",
            quantity,
            unitPrice,
            quantityBefore,
            averagePriceBefore,
            quantityAfter,
            averagePriceAfter,
            isTest: Boolean(
              editingAsset.isTest
            ),
            externalFundingUSD,
          });

        if (!transactionId) {
          throw new Error(
            "Identifiant de transaction introuvable."
          );
        }

        if (
          reserveAllocations.length > 0
        ) {
          const {
            error: reserveError,
          } = await supabase
            .from(
              "usdc_reserve_movements"
            )
            .insert(
              reserveAllocations.map(
                (allocation) => ({
                  source_portfolio_id:
                    allocation.sourcePortfolioId,
                  source_crypto:
                    allocation.sourceCrypto,
                  destination_portfolio_id:
                    null,
                  destination_crypto: null,
                  movement_type: "reload",
                  amount_usdc:
                    allocation.amountUsdc,
                  related_transaction_id:
                    transactionId,
                })
              )
            );

          if (reserveError) {
            await supabase
              .from(
                "portfolio_transactions"
              )
              .delete()
              .eq("id", transactionId);

            await supabase
              .from("portfolios")
              .update({
                quantite:
                  quantityBefore,
                prix_achat:
                  averagePriceBefore,
              })
              .eq("id", portfolioId);

            throw reserveError;
          }
        }

        setMessage(
          `Nouvel achat enregistré pour ${editingAsset.name}. Prix moyen recalculé.`
        );
      } else {
        const quantityAfter =
          quantityBefore - quantity;

        const averagePriceAfter =
          quantityAfter > 0
            ? averagePriceBefore
            : 0;

        if (quantityAfter <= 1e-9) {
          const confirmed =
            window.confirm(
              `Cette vente clôture entièrement ${editingAsset.name}. La position sera retirée du portefeuille, mais son historique et ses gains réalisés seront conservés. Continuer ?`
            );

          if (!confirmed) {
            setIsSavingTransaction(false);
            return;
          }

          const { error } =
            await supabase
              .from("portfolios")
              .update({
                quantite: 0,
                prix_achat: 0,
              })
              .eq("id", portfolioId);

          if (error) throw error;

          await insertTransaction({
            portfolioId,
            crypto: editingAsset.id,
            type: "sale",
            quantity,
            unitPrice,
            quantityBefore,
            averagePriceBefore,
            quantityAfter: 0,
            averagePriceAfter: 0,
            isTest: Boolean(
              editingAsset.isTest
            ),
          });

          setMessage(
            `${editingAsset.name} a été entièrement vendu. La position est clôturée et son historique est conservé.`
          );
        } else {
          const { error } =
            await supabase
              .from("portfolios")
              .update({
                quantite: quantityAfter,
              })
              .eq("id", portfolioId);

          if (error) throw error;

          await insertTransaction({
            portfolioId,
            crypto: editingAsset.id,
            type: "sale",
            quantity,
            unitPrice,
            quantityBefore,
            averagePriceBefore,
            quantityAfter,
            averagePriceAfter,
            isTest: Boolean(
              editingAsset.isTest
            ),
          });

          setMessage(
            `Vente partielle enregistrée pour ${editingAsset.name}. Le prix moyen restant est inchangé.`
          );
        }
      }

      closeTransactionForm();

      await loadAssets();
      await loadRealizedGains();
await loadInvestedCapital();
    } catch (error) {
      console.error(
        "Erreur transaction :",
        error
      );

      setTransactionMessage(
        `Enregistrement impossible : ${
          error?.message ||
          "erreur inconnue"
        }`
      );
    } finally {
      setIsSavingTransaction(false);
    }
  }
 

  async function openHistory(asset) {
    setHistoryAsset(asset);
    setHistoryItems([]);
    setHistoryMessage("");
    setIsLoadingHistory(true);

    const { data, error } = await supabase
      .from("portfolio_transactions")
      .select("*")
      .eq("portfolio_id", asset.dbId)
      .order("created_at", {
        ascending: false,
      });

    if (error) {
      console.error(
        "Erreur historique :",
        error
      );

      setHistoryMessage(
        `Impossible de charger l’historique : ${error.message}`
      );
    } else {
      setHistoryItems(data || []);
    }

    setIsLoadingHistory(false);
  }

  function closeHistory() {
    setHistoryAsset(null);
    setHistoryItems([]);
    setHistoryMessage("");
    setUndoingTransactionId(null);
  }

    async function undoTransaction(transaction) {
    if (
      !historyAsset ||
      undoingTransactionId
    ) {
      return;
    }

    const confirmed = window.confirm(
      `Annuler cette ${
        transaction.type === "purchase"
          ? "transaction d’achat"
          : "vente"
      } ? La position reviendra exactement à son état précédent.`
    );

    if (!confirmed) return;

    setUndoingTransactionId(
      transaction.id
    );

    setHistoryMessage("");

    try {
      const quantityBefore = Number(
        transaction.quantity_before || 0
      );

      const averagePriceBefore = Number(
        transaction.average_price_before ||
          0
      );

      const {
        error: reserveMovementError,
      } = await supabase
        .from("usdc_reserve_movements")
        .delete()
        .eq(
          "related_transaction_id",
          transaction.id
        );

      if (reserveMovementError) {
        throw reserveMovementError;
      }

      if (quantityBefore <= 0) {
        const {
          error: transactionDeleteError,
        } = await supabase
          .from("portfolio_transactions")
          .delete()
          .eq("id", transaction.id);

        if (transactionDeleteError) {
          throw transactionDeleteError;
        }

        const { error } = await supabase
          .from("portfolios")
          .delete()
          .eq("id", historyAsset.dbId);

        if (error) throw error;

        closeHistory();

        setMessage(
          `${historyAsset.name} a été retiré : son achat initial a été annulé.`
        );
      } else {
        const {
          error: updateError,
        } = await supabase
          .from("portfolios")
          .update({
            quantite: quantityBefore,
            prix_achat:
              averagePriceBefore,
          })
          .eq("id", historyAsset.dbId);

        if (updateError) {
          throw updateError;
        }

        const {
          error: deleteError,
        } = await supabase
          .from("portfolio_transactions")
          .delete()
          .eq("id", transaction.id);

        if (deleteError) {
          throw deleteError;
        }

        setHistoryItems((items) =>
          items.filter(
            (item) =>
              item.id !== transaction.id
          )
        );

        setMessage(
          "Transaction annulée. La position et les réserves USDC ont été restaurées."
        );
      }

      await loadAssets();
      await loadRealizedGains();
await loadInvestedCapital();
    } catch (error) {
      console.error(
        "Erreur annulation transaction :",
        error
      );

      setHistoryMessage(
        `Annulation impossible : ${
          error?.message || "erreur inconnue"
        }`
      );
    } finally {
      setUndoingTransactionId(null);
    }
  }
async function convertTestToReal(asset) {
  if (!asset?.isTest) {
    return;
  }

  const confirmed = window.confirm(
    `Passer ${asset.name} en position réelle ? Elle sera comptée dans les graphiques, le montant investi et les gains réalisés.`
  );

  if (!confirmed) {
    return;
  }

  try {
    const { error: portfolioError } = await supabase
      .from("portfolios")
      .update({ is_test: false })
      .eq("id", asset.dbId);

    if (portfolioError) {
      throw portfolioError;
    }

    const { error: transactionsError } = await supabase
      .from("portfolio_transactions")
      .update({ is_test: false })
      .eq("portfolio_id", asset.dbId);

    if (transactionsError) {
      await supabase
        .from("portfolios")
        .update({ is_test: true })
        .eq("id", asset.dbId);

      throw transactionsError;
    }

    setMessage(`${asset.name} est maintenant une position réelle.`);

    await loadAssets();
    await loadRealizedGains();
    await loadInvestedCapital();
  } catch (error) {
    console.error("Erreur passage en position réelle :", error);

    setMessage(
      `Impossible de passer en position réelle : ${
        error?.message || "erreur inconnue"
      }`
    );
  }
}

async function deleteAsset(asset) {
  if (Number(asset.quantity || 0) <= 0) {
    setMessage(
      `${asset.name} est une position clôturée. Son historique et ses gains réalisés sont conservés.`
    );

    await loadAssets();
    await loadRealizedGains();
await loadInvestedCapital();
    return;
  }

  const confirmed = window.confirm(
    `Supprimer ${asset.name} du portefeuille ? Cette suppression annulera son historique d'achat et restaurera les USDC utilisés.`
  );

  if (!confirmed) {
    return;
  }

  try {
    const {
      data: transactions,
      error: transactionsReadError,
    } = await supabase
      .from("portfolio_transactions")
      .select("id, type")
      .eq("portfolio_id", asset.dbId);

    if (transactionsReadError) {
      throw transactionsReadError;
    }

    const transactionIds = (
      transactions || []
    )
      .map((transaction) =>
        Number(transaction.id)
      )
      .filter(Number.isFinite);

    const hasSale = (
      transactions || []
    ).some(
      (transaction) =>
        transaction.type === "sale"
    );

       if (hasSale && !asset.isTest) {
      const { error: closeError } = await supabase
        .from("portfolios")
        .update({ quantite: 0, prix_achat: 0 })
        .eq("id", asset.dbId);

      if (closeError) {
        throw closeError;
      }

      setMessage(
        `${asset.name} a été clôturé. Son historique, ses gains réalisés et ses réserves USDC sont conservés.`
      );

      await loadAssets();
      await loadRealizedGains();
      await loadInvestedCapital();
      return;
    }

    if (transactionIds.length > 0) {
      const {
        error: reserveMovementsError,
      } = await supabase
        .from("usdc_reserve_movements")
        .delete()
        .in(
          "related_transaction_id",
          transactionIds
        );

      if (reserveMovementsError) {
        throw reserveMovementsError;
      }
    }

    const {
      error: transactionsError,
    } = await supabase
      .from("portfolio_transactions")
      .delete()
      .eq("portfolio_id", asset.dbId);

    if (transactionsError) {
      throw transactionsError;
    }

    const { error: portfolioError } =
      await supabase
        .from("portfolios")
        .delete()
        .eq("id", asset.dbId);

    if (portfolioError) {
      throw portfolioError;
    }

    setMessage(
      asset.isTest
        ? `${asset.name} test a été supprimé avec son historique et ses mouvements USDC.`
        : `${asset.name} a été supprimé. Ses achats ont été annulés et les USDC utilisés ont été restaurés.`
    );

    await loadAssets();
    await loadRealizedGains();
await loadInvestedCapital();
    await loadInvestedCapital();
  } catch (error) {
    console.error(
      "Erreur suppression :",
      error
    );

    setMessage(
      "Erreur lors de la suppression."
    );
  }
}
  
const availableUsdcTotal = useMemo(() => {
  return Object.values(availableUsdcByToken).reduce(
    (total, reserve) => {
      const amount = Number(
        reserve?.availableUsdc || 0
      );

      return Number.isFinite(amount)
        ? total + amount
        : total;
    },
    0
  );
}, [availableUsdcByToken]);

const realAssets = assets.filter((asset) => !asset.isTest);

const positionsCostUSD = realAssets.reduce(
  (total, asset) => total + asset.quantity * asset.buyPrice,
  0
);

const positionsValueUSD = realAssets.reduce(
  (total, asset) => total + asset.quantity * asset.currentPrice,
  0
);

const totals = useMemo(() => {
 const cryptoValueUSD = realAssets.reduce(
    (total, asset) =>
      total +
      asset.quantity *
        asset.currentPrice,
    0
  );

  const totalValueUSD =
    cryptoValueUSD +
    availableUsdcTotal;

  return {
    totalValueUSD,
    totalInvestedUSD:
      investedCapitalUSD,
  };
}, [
  assets,
  investedCapitalUSD,
  availableUsdcTotal,
]);

const profitUSD =
  totals.totalValueUSD -
  totals.totalInvestedUSD;

const totalValueEUR =
  totals.totalValueUSD * usdToEur;

const totalInvestedEUR =
  totals.totalInvestedUSD * usdToEur;

const profitEUR =
  profitUSD * usdToEur;

const globalPerformance =
  totals.totalInvestedUSD > 0
    ? (profitUSD /
        totals.totalInvestedUSD) *
      100
    : 0;
        

   const investedAllocation = computeAllocation(
  realAssets.map((asset) => ({
    id: asset.dbId,
    value: asset.quantity * asset.buyPrice,
  }))
);

const currentAllocation = computeAllocation(
  realAssets.map((asset) => ({
    id: asset.dbId,
    value: asset.quantity * asset.currentPrice,
  }))
);

const usdcReserveDetails = useMemo(() => {
    return Object.values(availableUsdcByToken)
      .map((reserve) => {
        const portfolioId = reserve?.portfolioId;

        const strategyMode =
          strategyModes[String(portfolioId)] || null;

        const movements = Array.isArray(
          reserve?.movements
        )
          ? [...reserve.movements].sort(
              (a, b) =>
                new Date(b.created_at || 0) -
                new Date(a.created_at || 0)
            )
          : [];

        return {
          ...reserve,
          strategyMode,
          movements,
          availableUsdc: Number(
            reserve?.availableUsdc || 0
          ),
        };
      })
      .filter(
        (reserve) =>
          Number.isFinite(reserve.availableUsdc) &&
          reserve.availableUsdc > 0
      )
      .sort(
        (a, b) =>
          b.availableUsdc - a.availableUsdc
      );
  }, [
    availableUsdcByToken,
    strategyModes,
  ]);

  function getPriceDecimals(value) {
    const v = Math.abs(
      Number(value) || 0
    );

    if (v >= 100) return 2;
    if (v >= 1) return 3;
    if (v >= 0.1) return 4;

    return 5;
  }

  function formatUSD(
    value,
    dynamicPrecision = false
  ) {
    const decimals =
      dynamicPrecision
        ? getPriceDecimals(value)
        : 2;

    return new Intl.NumberFormat(
      "fr-FR",
      {
        style: "currency",
        currency: "USD",
        minimumFractionDigits:
          decimals,
        maximumFractionDigits:
          decimals,
      }
    ).format(value || 0);
  }

  function formatEUR(value) {
    return new Intl.NumberFormat(
      "fr-FR",
      {
        style: "currency",
        currency: "EUR",
        minimumFractionDigits: 2,
        maximumFractionDigits: 2,
      }
    ).format(value || 0);
  }

  function formatNumber(
    value,
    maximumFractionDigits = 8
  ) {
    return new Intl.NumberFormat(
      "fr-FR",
      {
        maximumFractionDigits,
      }
    ).format(value || 0);
  }

  return (
    <div
      style={styles.page}
      className="ld-page"
    >
      <style>{responsiveCss}</style>

      <div
        style={styles.container}
        className="ld-container"
      >
        <header
          style={styles.header}
          className="ld-header"
        >
          <div style={styles.headerActions} className="ld-header-actions">
            <div style={styles.alertCenter} className="ld-alert-center">
              <button
                type="button"
                style={styles.alertButton}
                onClick={() =>
                  setShowAlerts(
                    (previousValue) =>
                      !previousValue
                  )
                }
                title="Alertes"
              >
                <span style={styles.alertBell}>
                  🔔
                </span>

                {activeAlerts.length > 0 && (
                  <span style={styles.alertBadge}>
                    {activeAlerts.length > 99
                      ? "99+"
                      : activeAlerts.length}
                  </span>
                )}
              </button>

              {showAlerts && (
                <div style={styles.alertPanel}>
                  <div
                    style={styles.alertPanelHeader}
                  >
                    <div>
                      <strong
                        style={styles.alertPanelTitle}
                      >
                        Alertes
                      </strong>

                      <span
                        style={styles.alertPanelCount}
                      >
                        {activeAlerts.length} alerte
                        {activeAlerts.length > 1
                          ? "s"
                          : ""}
                      </span>
                    </div>
                  </div>

                  {activeAlerts.length === 0 ? (
                    <div
                      style={styles.alertEmpty}
                    >
                      Aucune alerte active.
                    </div>
                  ) : (
                    <div
                      style={styles.alertList}
                    >
                      {activeAlerts.map(
                        (alert) => (
                          <div
                            key={alert.id}
                            style={
                              styles.alertItem
                            }
                          >
                            <div
                              style={
                                styles.alertItemContent
                              }
                            >
                              <div
                                style={
                                  styles.alertItemTop
                                }
                              >
                                <strong
                                  style={{
                                    ...styles.alertItemTitle,
                                    color:
                                      String(
                                        alert.direction || ""
                                      ).startsWith("annuel")
                                        ? "#b9b2ff"
                                        : alert.direction ===
                                          "calme"
                                        ? "#7fdc8e"
                                        : alert.direction ===
                                          "recalage"
                                        ? "#f1c75b"
                                        : alert.direction ===
                                          "sell"
                                        ? "#fda4af"
                                        : String(
                                            alert.direction ||
                                              ""
                                          ).startsWith(
                                            "liquidity"
                                          )
                                        ? "#8fb3ff"
                                        : "#74e78a",
                                  }}
                                >
                                  {alert.token}
                                </strong>

                                <span
                                  style={
                                    styles.alertType
                                  }
                                >
                                  {String(
                                    alert.direction || ""
                                  ).startsWith("annuel")
                                    ? "12 MOIS"
                                    : alert.direction ===
                                      "calme"
                                    ? "CALME"
                                    : alert.direction ===
                                      "recalage"
                                    ? "RECALAGE"
                                    : alert.direction ===
                                      "sell"
                                    ? "VENTE"
                                    : String(
                                        alert.direction ||
                                          ""
                                      ).startsWith(
                                        "liquidity"
                                      )
                                    ? "LIQUIDITÉ"
                                    : "RACHAT"}
                                </span>
                              </div>

                              <span
                                style={
                                  styles.alertMessage
                                }
                              >
                                {alert.message}
                              </span>

                              <span
                                style={
                                  styles.alertPrices
                                }
                              >
                                Niveau : $
                                {alert.targetPrice}
                                {" · "}
                                Prix détecté : $
                                {alert.currentPrice}
                              </span>
                            </div>

                            <button
                              type="button"
                              style={
                                styles.alertDismissButton
                              }
                              onClick={() =>
                                dismissAlert(
                                  alert.id
                                )
                              }
                              title="Alerte lue"
                            >
                              ×
                            </button>
                          </div>
                        )
                      )}
                    </div>
                  )}
                </div>
              )}
            </div>

            <div style={styles.logoFrame} className="ld-logo-frame">
              <img
                src={ldLogo}
                alt="Logo Live Dashboard"
                style={styles.brandLogo}
              />
            </div>
          </div>

          <div style={styles.headerCopy} className="ld-header-copy">
            <p className="ld-header-tagline">
              Gestionnaire personnel de portefeuille
            </p>
          </div>
        </header>

        <section
          style={
            styles.performanceTopCard
          }
          className="ld-performance"
        >
          <span
            style={
              styles.performanceTopLabel
            }
          >
            Performance totale du
            portefeuille
          </span>

          <strong
            style={{
              ...styles.performanceTopValue,
              color:
                globalPerformance >= 0
                  ? "#4ade80"
                  : "#fb7185",
            }}
          >
            {isDashboardReady && areInitialPricesLoaded
  ? `${globalPerformance >= 0 ? "+" : ""}${globalPerformance.toFixed(2)} %`
  : "—"}
          </strong>

          <span
            style={
              styles.performanceTopDescription
            }
          >
            Depuis le prix moyen d’achat
          </span>
        </section>

        <section
          style={styles.addSection}
          className="ld-add-section"
        >
          <div
            style={styles.sectionHeading}
          >
            <div
              style={
                styles.sectionTitleRow
              }
            >
              <span
                style={styles.addIcon}
              >
                +
              </span>

              <div>
                <h2
                  style={
                    styles.sectionTitle
                  }
                >
                  Ajouter une crypto
                </h2>

                <p
                  style={
                    styles.sectionDescription
                  }
                >
                  Recherche par nom ou
                  symbole
                </p>

                                {TEST_MODE_ENABLED && (
                  <label
                    style={{
                      display:
                        "inline-flex",
                      alignItems: "center",
                      gap: 8,
                      marginTop: 10,
                      color: "#f1c94c",
                      fontSize: 13,
                      fontWeight: 700,
                      cursor: "pointer",
                    }}
                  >
                    <input
                      type="checkbox"
                      checked={
                        isTestPosition
                      }
                      onChange={(event) => {
                        setIsTestPosition(
                          event.target.checked
                        );

                        setSelectedToken(null);
                        setSelectedNetworkOption(
                          null
                        );
                        setSearchResults([]);

                        setForm((previousForm) => ({
                          ...previousForm,
                          search: "",
                        }));

                        setMessage("");
                      }}
                    />

                    Position de test
                  </label>
                )}
              </div>
            </div>
          </div>

          <div
            style={styles.searchWrapper}
          >
            <label
              style={styles.label}
            >
              Crypto
            </label>

            <input
              style={styles.input}
              type="text"
              placeholder="Exemple : Bitcoin, BTC, Solana..."
              value={form.search}
              autoComplete="off"
              onChange={(event) => {
                setForm({
                  ...form,
                  search:
                    event.target.value,
                });

                setSelectedToken(null);
                setMessage("");
              }}
            />

            {isSearching && (
              <div
                style={
                  styles.searchStatus
                }
              >
                Recherche en cours...
              </div>
            )}

            {searchResults.length > 0 && (
              <div
                style={styles.resultsBox}
              >
                {searchResults.flatMap(
                  (token) => {
                    const options =
                      token
                        .networkOptions
                        ?.length > 0
                        ? token.networkOptions
                        : [null];

                    return options.map(
                      (
                        option,
                        optionIndex
                      ) => (
                        <button
                          key={`${token.id}-${option?.network || "unknown"}-${option?.contractAddress || optionIndex}`}
                          type="button"
                          style={
                            styles.resultButton
                          }
                          onClick={() =>
                            selectToken({
                              ...token,
                              networkOptions:
                                option
                                  ? [
                                      option,
                                    ]
                                  : [],
                            })
                          }
                        >
                          <img
                            src={
                              token.image
                            }
                            alt=""
                            style={
                              styles.resultLogo
                            }
                          />

                          <div
                            style={
                              styles.resultText
                            }
                          >
                            <strong
                              style={
                                styles.resultName
                              }
                            >
                              {
                                token.name
                              }
                            </strong>

                            <span
                              style={
                                styles.resultSymbol
                              }
                            >
                              {
                                token.symbol
                              }
                            </span>

                            {option ? (
                              <>
                                <span
                                  style={{
                                    ...styles.resultSymbol,
                                    display:
                                      "block",
                                    marginTop: 4,
                                  }}
                                >
                                  Réseau :{" "}
                                  {
                                    option.network
                                  }
                                  {option.tokenType ===
                                  "native"
                                    ? " · Token natif"
                                    : ` · ${option.tokenType}`}
                                </span>

                                <span
                                  style={{
                                    ...styles.resultSymbol,
                                    display:
                                      "block",
                                    marginTop: 3,
                                    overflowWrap:
                                      "anywhere",
                                  }}
                                >
                                  {option.contractAddress
                                    ? `Contrat : ${option.contractAddress}`
                                    : "Contrat : aucun — token natif"}
                                </span>
                              </>
                            ) : (
                              <span
                                style={{
                                  ...styles.resultSymbol,
                                  display:
                                    "block",
                                  marginTop: 4,
                                }}
                              >
                                Réseau non
                                identifié
                              </span>
                            )}
                          </div>

                          <span
                            style={
                              styles.rank
                            }
                          >
                            {token.marketCapRank
                              ? `#${token.marketCapRank}`
                              : "Non classé"}
                          </span>
                        </button>
                      )
                    );
                  }
                )}
              </div>
            )}
          </div>

          {selectedToken && (
            <div
              style={styles.selectedToken}
            >
              <img
                src={selectedToken.image}
                alt=""
                style={
                  styles.selectedLogo
                }
              />

              <div>
                <strong
                  style={
                    styles.selectedName
                  }
                >
                  {selectedToken.name}
                </strong>

                <span
                  style={
                    styles.selectedSymbol
                  }
                >
                  {selectedToken.symbol} · ID
                  CoinGecko :{" "}
                  {selectedToken.id}
                </span>

                {selectedToken
                  .networkOptions?.length ===
                1 ? (
                  <span
                    style={{
                      ...styles.selectedSymbol,
                      display: "block",
                      marginTop: 6,
                    }}
                  >
                    Réseau :{" "}
                    {
                      selectedToken
                        .networkOptions[0]
                        .network
                    }
                    {selectedToken
                      .networkOptions[0]
                      .tokenType ===
                    "native"
                      ? " · Token natif"
                      : ` · ${selectedToken.networkOptions[0].tokenType}`}
                    {selectedToken
                      .networkOptions[0]
                      .contractAddress
                      ? ` · Contrat : ${selectedToken.networkOptions[0].contractAddress}`
                      : ""}
                  </span>
                ) : selectedToken
                    .networkOptions
                    ?.length > 1 ? (
                  <div
                    style={{
                      display: "flex",
                      flexDirection:
                        "column",
                      gap: 8,
                      marginTop: 8,
                    }}
                  >
                    {selectedToken.networkOptions.map(
                      (option) => {
                        const isSelected =
                          selectedNetworkOption?.network ===
                            option.network &&
                          selectedNetworkOption?.contractAddress ===
                            option.contractAddress;

                        return (
                          <button
                            key={`${option.network}-${option.contractAddress || "native"}`}
                            type="button"
                            onClick={() =>
                              setSelectedNetworkOption(
                                option
                              )
                            }
                            style={{
                              padding:
                                "9px 11px",
                              borderRadius: 10,
                              border:
                                isSelected
                                  ? "1px solid rgba(94, 219, 54, .85)"
                                  : "1px solid rgba(76,89,81,.60)",
                              background:
                                isSelected
                                  ? "rgba(49, 145, 54, .18)"
                                  : "rgba(3,15,11,.72)",
                              color:
                                isSelected
                                  ? "#9bea87"
                                  : "#b5bdb7",
                              textAlign:
                                "left",
                              cursor:
                                "pointer",
                            }}
                          >
                            <strong>
                              {
                                option.network
                              }
                            </strong>
                            {" · "}
                            {option.tokenType ===
                            "native"
                              ? "Token natif"
                              : option.tokenType}

                            {option.contractAddress
                              ? ` · Contrat : ${option.contractAddress}`
                              : ""}
                          </button>
                        );
                      }
                    )}
                  </div>
                ) : (
                  <span
                    style={{
                      ...styles.selectedSymbol,
                      display: "block",
                      marginTop: 4,
                    }}
                  >
                    Réseau non identifié
                  </span>
                )}
              </div>
            </div>
          )}

          <div
            style={styles.formGrid}
            className="ld-form-grid"
          >
            <div>
              <label
                style={styles.label}
              >
                Quantité achetée
              </label>

              <input
                style={styles.input}
                type="number"
                min="0"
                step="any"
                placeholder="Exemple : 0,25"
                value={form.quantity}
                onChange={(event) =>
                  setForm({
                    ...form,
                    quantity:
                      event.target.value,
                  })
                }
              />
            </div>

            <div>
              <label
                style={styles.label}
              >
                Prix d’achat unitaire en
                USD
              </label>

              <input
                style={styles.input}
                type="number"
                min="0"
                step="any"
                placeholder="Exemple : 65 000"
                value={form.buyPrice}
                onChange={(event) =>
                  setForm({
                    ...form,
                    buyPrice:
                      event.target.value,
                  })
                }
              />
            </div>
          </div>

                  {selectedToken &&
            Object.values(
              availableUsdcByToken
            ).some(
              (reserve) =>
                Number(
                  reserve?.availableUsdc || 0
                ) > 0
            ) && (
              <div
                style={{
                  marginTop: 18,
                  marginBottom: 18,
                  padding: 14,
                  borderRadius: 12,
                  border:
                    "1px solid rgba(76,89,81,.60)",
                  background:
                    "rgba(3,15,11,.72)",
                }}
              >
                <div
                  style={{
                    color: "#f1f4f2",
                    fontSize: 14,
                    fontWeight: 800,
                    marginBottom: 10,
                  }}
                >
                  Réserves USDC disponibles
                </div>

                <div
                  style={{
                    display: "flex",
                    flexDirection: "column",
                    gap: 8,
                  }}
                >
                  {Object.values(
                    availableUsdcByToken
                  )
                    .filter(
                      (reserve) =>
                        Number(
                          reserve?.availableUsdc ||
                            0
                        ) > 0
                    )
                    .map((reserve) => {
                      const reserveId = String(
                        reserve.portfolioId
                      );

                      const isSelected =
                        purchaseFunding.selectedReserveIds.includes(
                          reserveId
                        );

                      return (
                        <label
                          key={reserveId}
                          style={{
                            display: "flex",
                            alignItems: "center",
                            justifyContent:
                              "space-between",
                            gap: 12,
                            padding: "10px 12px",
                            borderRadius: 10,
                            border:
                              "1px solid rgba(76,89,81,.45)",
                            background:
                              "rgba(7,20,15,.72)",
                            cursor: "pointer",
                          }}
                        >
                          <span
                            style={{
                              display: "flex",
                              alignItems:
                                "center",
                              gap: 9,
                            }}
                          >
                            <input
                              type="checkbox"
                              checked={isSelected}
                              onChange={() => {
                                setPurchaseFunding(
                                  (
                                    previousFunding
                                  ) => ({
                                    ...previousFunding,
                                    selectedReserveIds:
                                      isSelected
                                        ? previousFunding.selectedReserveIds.filter(
                                            (
                                              id
                                            ) =>
                                              id !==
                                              reserveId
                                          )
                                        : [
                                            ...previousFunding.selectedReserveIds,
                                            reserveId,
                                          ],
                                  })
                                );
                              }}
                            />

                            <span
                              style={{
                                color:
                                  "#d7ded9",
                                fontSize: 13,
                                fontWeight: 700,
                              }}
                            >
                              {reserve.crypto}
                            </span>
                          </span>

                          <strong
                            style={{
                              color: "#9bea87",
                              fontSize: 13,
                            }}
                          >
                                                        {formatUSD(
                              Number(
                                reserve.availableUsdc ||
                                  0
                              )
                            )}
                          </strong>
                        </label>
                      );
                    })}
                </div>
              </div>
            )}

          <button
            style={{
              ...styles.addButton,
              opacity: isAdding
                ? 0.65
                : 1,
              cursor: isAdding
                ? "wait"
                : "pointer",
            }}
            type="button"
            disabled={isAdding}
            onClick={addAsset}
          >
            {isAdding
              ? "Enregistrement..."
              : "Ajouter au portefeuille"}
          </button>
        </section>

        {message && (
          <div style={styles.message}>
            {message}
          </div>
        )}

        <section
          style={styles.portfolioSection}
        >
          <div
            style={styles.sectionHeading}
          >
            <div>
              <h2
                style={styles.sectionTitle}
              >
                Mes positions
              </h2>

              <p
                style={
                  styles.sectionDescription
                }
              >
                {assets.length} crypto
                {assets.length > 1
                  ? "s"
                  : ""}{" "}
                enregistrée
                {assets.length > 1
                  ? "s"
                  : ""}
              </p>
            </div>
          </div>

          {assets.length === 0 ? (
            <div
              style={styles.emptyState}
            >
              <div
                style={styles.emptyIcon}
              >
                ₿
              </div>

              <h3
                style={styles.emptyTitle}
              >
                Ton portefeuille est vide
              </h3>

              <p
                style={styles.emptyText}
              >
                Recherche une crypto
                ci-dessus pour ajouter ta
                première position.
              </p>
            </div>
          ) : (
            <div
              style={styles.cardGrid}
              className="ld-card-grid"
            >
              {assets.map((asset) => {
                const currentValue =
                  asset.quantity *
                  asset.currentPrice;

                const investedValue =
                  asset.quantity *
                  asset.buyPrice;

                const profit =
                  currentValue -
                  investedValue;

                const performance =
                  investedValue > 0
                    ? (profit /
                        investedValue) *
                      100
                    : 0;

                return (
                  <article
                    key={asset.dbId}
                    style={
                      styles.cryptoCard
                    }
                   className="ld-crypto-card" data-test={asset.isTest ? "true" : "false"}
                  >
                    {/* ---- En-tête compact : nom à gauche, prix à droite ---- */}
                    <div
                      style={styles.compactHeader}
                      className="ld-card-header"
                    >
                      <div
                        style={styles.tokenIdentity}
                        className="ld-token-identity"
                      >
                        {asset.image ? (
                          <img
                            src={asset.image}
                            alt=""
                            style={styles.compactLogo}
                            className="ld-compact-logo"
                          />
                        ) : (
                          <div
                            style={{
                              ...styles.logoPlaceholder,
                              ...styles.compactLogo,
                              fontSize: 15,
                            }}
                            className="ld-compact-logo"
                          >
                            {asset.name
                              ?.slice(0, 1)
                              .toUpperCase()}
                          </div>
                        )}

                        <div style={{ minWidth: 0 }}>
                          <h3
                            style={{
                              ...styles.compactTitle,
                              fontSize: 22,
                              lineHeight: 1.1,
                            }}
                            className="ld-compact-title"
                          >
                            {asset.symbol || asset.id}
                          </h3>
                          <span
                            style={{
                              ...styles.compactName,
                              marginTop: 3,
                              fontSize: 12,
                            }}
                            className="ld-compact-name"
                          >
                            {asset.name}
                          </span>
                        </div>
                      </div>

                      <div style={styles.compactPriceBlock}>
                        <strong
                          style={styles.compactPrice}
                          className="ld-compact-price"
                        >
                          {formatUSD(asset.currentPrice, true)}
                        </strong>

                        <div style={styles.compactSubline}>
                          <span
                            style={{
                              color:
                                asset.priceChange24h >= 0
                                  ? "#4ade80"
                                  : "#fb7185",
                            }}
                          >
                            {asset.priceChange24h >= 0 ? "+" : ""}
                            {Number(
                              asset.priceChange24h || 0
                            ).toFixed(2)}{" "}
                            %
                          </span>

                          {asset.priceStatus && (
                            <span
                              title={
                                asset.priceStatus === "à confirmer"
                                  ? `Prix ${formatUSD(asset.pendingPrice, true)} mis de côté en attendant confirmation`
                                  : (asset.priceSources || []).join(", ")
                              }
                              style={{
                                color:
                                  asset.priceStatus === "confirmé" ||
                                  asset.priceStatus === "saut confirmé"
                                    ? "#7fdc8e"
                                    : "#f1c75b",
                              }}
                            >
                              {" · "}
                              {asset.priceStatus === "confirmé"
                                ? `✓ ${(asset.priceSources || []).length} sources`
                                : asset.priceStatus === "saut confirmé"
                                ? "✓ mouvement confirmé"
                                : asset.priceStatus === "source unique"
                                ? "⚠ 1 source"
                                : asset.priceStatus === "à confirmer"
                                ? "⚠ prix à confirmer"
                                : asset.priceStatus === "désaccord"
                                ? "⚠ sources en désaccord"
                                : "⚠ hors ligne"}
                            </span>
                          )}
                        </div>
                      </div>
                    </div>

                    {/* ---- Chiffres sur 2 colonnes : Quantité / Investi, puis Prix moyen / Valeur ---- */}
                    <div
                      style={styles.compactStats}
                      className="ld-compact-stats"
                    >
                      {[
                        [
                          "Quantité",
                          formatNumber(
                            asset.quantity,
                            asset.quantity >= 1000
                              ? 2
                              : asset.quantity >= 1
                              ? 4
                              : 6
                          ),
                        ],
                        ["Investi", formatUSD(investedValue)],
                        [
                          "Prix moyen",
                          formatUSD(asset.buyPrice, true),
                        ],
                        ["Valeur", formatUSD(currentValue)],
                      ].map(([label, value]) => (
                        <div
                          key={label}
                          style={styles.compactStat}
                        >
                          <span style={styles.compactStatLabel}>
                            {label}
                          </span>
                          <strong style={styles.compactStatValue}>
                            {value}
                          </strong>
                        </div>
                      ))}
                    </div>

                    {/* ---- Résultat : % aligné sur la colonne de gauche, montant à droite ---- */}
                    <div
                      style={{
                        ...styles.compactResultBox,
                        ...(profit >= 0
                          ? styles.compactResultUp
                          : styles.compactResultDown),
                        display: "grid",
                        gridTemplateColumns: "repeat(2, minmax(0, 1fr))",
                        columnGap: 16,
                        alignItems: "center",
                        marginTop: 10,
                      }}
                    >
                      <div
                        style={{
                          display: "flex",
                          justifyContent: "space-between",
                          alignItems: "baseline",
                          gap: 6,
                          minWidth: 0,
                          whiteSpace: "nowrap",
                        }}
                      >
                        <span style={styles.compactResultLabel}>
                          Résultat
                        </span>
                        <strong
                          style={{
                            ...styles.compactResultValue,
                            color: profit >= 0 ? "#4ade80" : "#fb7185",
                          }}
                        >
                          {performance >= 0 ? "+" : ""}
                          {performance.toFixed(2).replace(".", ",")} %
                        </strong>
                      </div>
                      <strong
                        style={{
                          ...styles.compactResultValue,
                          color: profit >= 0 ? "#4ade80" : "#fb7185",
                          textAlign: "right",
                        }}
                      >
                        {profit >= 0 ? "+" : ""}
                        {formatUSD(profit)}
                      </strong>
                    </div>
                    <div
                      style={styles.strategyBox}
                      className="ld-strategy-box"
                    >
                      {(() => {
                        const auto =
                          autoLevelsByAsset[String(asset.dbId)];

                        if (!auto || auto.status !== "ok") {
                          return (
                            <div style={styles.autoLevelsNote}>
                              {!auto
                                ? "Chargement de l’historique des prix…"
                                : auto.status === "prix_suspect"
                                ? `Prix suspect ignoré : ${auto.explanation}`
                                : "Historique des prix indisponible pour cette crypto."}
                            </div>
                          );
                        }

                        const mode =
                          strategyModes[String(asset.dbId)] === "trade"
                            ? "trade"
                            : "hold";

                        const autoPlan = buildManagementPlan({
                          mode,
                          quantity: asset.quantity,
                          averagePrice: asset.buyPrice,
                          currentPrice: asset.currentPrice,
                          levels: auto,
                        });

                        // Touche Auto / Manuel
                        const manualEntry =
                          manualLevels[String(asset.dbId)];
                        const isManual = Boolean(manualEntry?.enabled);
                        const manualPlan = isManual
                          ? buildManagementPlan({
                              mode,
                              quantity: asset.quantity,
                              averagePrice: asset.buyPrice,
                              currentPrice: asset.currentPrice,
                              levels: auto,
                              manualPrices: manualEntry?.[mode] || {
                                sells: [],
                                reloads: [],
                              },
                            })
                          : null;
                        const plan = manualPlan || autoPlan;

                        // Encart de tendance : mini graphique + flèche + mot,
                        // tout dans la couleur de la tendance
                        const trendPill = (trend, spark, label) => {
                          const color =
                            trend === "hausse"
                              ? "#4ade80"
                              : trend === "baisse"
                              ? "#fb7185"
                              : "#9aa69f";
                          const background =
                            trend === "hausse"
                              ? "#11261c"
                              : trend === "baisse"
                              ? "#241416"
                              : "#161d1a";
                          const arrow =
                            trend === "hausse" ? "↗" : trend === "baisse" ? "↘" : "→";
                          const values = (spark || []).filter((v) =>
                            Number.isFinite(v)
                          );
                          let line = null;
                          if (values.length >= 2) {
                            const min = Math.min(...values);
                            const max = Math.max(...values);
                            const span = max - min || 1;
                            const points = values
                              .map((v, i) => {
                                const x = 1 + (i * 28) / (values.length - 1);
                                const y = 11 - ((v - min) / span) * 10;
                                return `${x.toFixed(1)},${y.toFixed(1)}`;
                              })
                              .join(" ");
                            line = (
                              <svg width="30" height="12" viewBox="0 0 30 12" aria-hidden="true">
                                <polyline points={points} fill="none" stroke={color} strokeWidth="1.8" />
                              </svg>
                            );
                          }
                          return (
                            <span
                              style={{
                                flex: 1,
                                display: "flex",
                                alignItems: "center",
                                justifyContent: "center",
                                gap: 6,
                                padding: "5px 6px",
                                borderRadius: 8,
                                border: `1px solid ${color}55`,
                                background,
                                color,
                                fontSize: 12,
                                fontWeight: 700,
                                whiteSpace: "nowrap",
                              }}
                            >
                              {line}
                              {arrow} {label}
                            </span>
                          );
                        };

                        const strategyKey = String(asset.dbId);
                        const activeGestion = currentGestion(asset);

                        // Case de prix (même taille en Auto et en Manuel)
                        const levelBoxStyle = {
                          flex: 1,
                          minWidth: 0,
                          height: 30,
                          boxSizing: "border-box",
                          display: "flex",
                          alignItems: "center",
                          justifyContent: "center",
                          padding: "0 6px",
                          background: "#0a0f0d",
                          border: "1px solid #2e3a35",
                          borderRadius: 7,
                          color: "#f2f4f3",
                          fontSize: 13,
                          textAlign: "center",
                          whiteSpace: "nowrap",
                          overflow: "hidden",
                        };

                        // Mode Manuel : pas de % conseillé, seulement des
                        // pastilles pour se repérer (orange = moyen,
                        // jaune = bon, vert = meilleur)
                        const dotColors = ["#f2a04a", "#f0d95a", "#4ade80"];

                        // Case de saisie d'un prix (mode Manuel)
                        const priceInput = (level, kind, index) => (
                          <input
                            key={`${asset.dbId}-${mode}-${kind}-${index}-${level.price ?? ""}`}
                            type="text"
                            inputMode="decimal"
                            defaultValue={
                              level.price === null
                                ? ""
                                : String(level.price).replace(".", ",")
                            }
                            placeholder="prix"
                            aria-label="Prix du niveau"
                            onBlur={(event) =>
                              updateManualPrice(
                                asset,
                                mode,
                                kind,
                                index,
                                event.target.value
                              )
                            }
                            onKeyDown={(event) => {
                              if (event.key === "Enter") {
                                event.currentTarget.blur();
                              }
                            }}
                            style={{
                              ...levelBoxStyle,
                              width: "100%",
                              outline: "none",
                            }}
                          />
                        );

                        const levelRow = (level, sign, color, kind, index) => (
                          <div
                            key={`${kind}-${index}`}
                            style={{
                              display: "flex",
                              alignItems: "center",
                              gap: 6,
                              marginTop: 6,
                            }}
                          >
                            {/* Mode Manuel : la pastille est à gauche de sa
                                case, tout près, pour qu'on voie bien à quelle
                                case elle appartient */}
                            {isManual && (
                              <span
                                aria-hidden="true"
                                style={{
                                  width: 12,
                                  height: 12,
                                  flexShrink: 0,
                                  borderRadius: "50%",
                                  background:
                                    dotColors[index] || dotColors[0],
                                }}
                              />
                            )}
                            {isManual ? (
                              priceInput(level, kind, index)
                            ) : (
                              <span style={levelBoxStyle}>
                                {level.price === null
                                  ? "—"
                                  : formatUSD(level.price, true)}
                              </span>
                            )}
                            {isManual ? null : (
                              <span
                                style={{
                                  width: 40,
                                  flexShrink: 0,
                                  textAlign: "right",
                                  color,
                                  fontSize: 12,
                                  fontWeight: 700,
                                  whiteSpace: "nowrap",
                                }}
                              >
                                {sign}
                                {level.sharePercent} %
                              </span>
                            )}
                          </div>
                        );

                        const columnTitle = (text, color) => (
                          <div
                            style={{
                              textAlign: "center",
                              color,
                              fontSize: 12,
                              fontWeight: 700,
                            }}
                          >
                            {text}
                          </div>
                        );

                        // Dernière alerte de cette crypto (affichée dans
                        // l'encart du bas ; remplacée par la suivante)
                        const cardAlert = activeAlerts.find(
                          (alert) => alert.strategyKey === strategyKey
                        );

                        const alertLook = (direction) => {
                          const dir = String(direction || "");
                          if (dir === "sell") {
                            return { title: "VENTE", color: "#fb7185", border: "#7a3036", background: "#241416" };
                          }
                          if (dir === "buy") {
                            return { title: "RACHAT", color: "#4ade80", border: "#2f6b45", background: "#10201a" };
                          }
                          if (dir === "recalage") {
                            return { title: "RECALAGE", color: "#f1c75b", border: "#8a7030", background: "#1f1a0e" };
                          }
                          if (dir === "calme") {
                            return { title: "MARCHÉ CALME", color: "#7fdc8e", border: "#2f6b45", background: "#10201a" };
                          }
                          if (dir.startsWith("annuel")) {
                            return { title: "12 MOIS", color: "#b9b2ff", border: "#4b4680", background: "#16152a" };
                          }
                          return { title: "ALERTE", color: "#efd08a", border: "#8a7030", background: "#1f1a0e" };
                        };

                        return (
                          <div>
                            <div style={{ display: "flex", gap: 6 }}>
                              {trendPill(auto.trend, auto.sparkShort, "Court terme")}
                              {!auto.provisional &&
                                trendPill(auto.trendLong, auto.sparkLong, "Long terme")}
                            </div>

                            {/* Petite touche Auto / Manuel (provisoire) */}
                            <div
                              style={{
                                display: "flex",
                                justifyContent: "flex-end",
                                alignItems: "center",
                                gap: 6,
                                marginTop: 10,
                              }}
                            >
                              <span style={{ color: "#8a9a93", fontSize: 11 }}>
                                Niveaux
                              </span>
                              <div
                                style={{
                                  display: "inline-flex",
                                  border: "1px solid #2c3a34",
                                  borderRadius: 6,
                                  overflow: "hidden",
                                  fontSize: 11,
                                }}
                              >
                                {[
                                  ["Auto", false],
                                  ["Manuel", true],
                                ].map(([label, value]) => (
                                  <button
                                    key={label}
                                    type="button"
                                    onClick={() =>
                                      isManual !== value &&
                                      switchLevelsMode(asset, mode, autoPlan, value)
                                    }
                                    style={{
                                      padding: "3px 10px",
                                      border: "none",
                                      cursor: "pointer",
                                      fontSize: 11,
                                      fontWeight: 700,
                                      background:
                                        isManual === value ? "#c9a227" : "transparent",
                                      color:
                                        isManual === value ? "#1d1603" : "#c9d0cc",
                                    }}
                                  >
                                    {label}
                                  </button>
                                ))}
                              </div>
                            </div>

                            {/* Les 4 gestions : visibles seulement en Auto */}
                            {!isManual && (
                              <div
                                style={{
                                  display: "grid",
                                  gridTemplateColumns: "repeat(2, minmax(0, 1fr))",
                                  gap: 8,
                                  marginTop: 10,
                                }}
                              >
                                {GESTIONS.map((gestion) => {
                                  const isActive = activeGestion === gestion.id;
                                  return (
                                    <button
                                      key={gestion.id}
                                      type="button"
                                      onClick={() =>
                                        !isActive && switchGestion(asset, gestion)
                                      }
                                      style={{
                                        display: "flex",
                                        alignItems: "center",
                                        gap: 8,
                                        minHeight: 46,
                                        padding: "8px 10px",
                                        borderRadius: 9,
                                        border: `1px solid ${
                                          isActive ? "#c9a227" : "#2e3a35"
                                        }`,
                                        background: isActive ? "#2a2310" : "#121a16",
                                        color: isActive ? "#f5c84a" : "#e6ece9",
                                        fontSize: 12,
                                        fontWeight: 700,
                                        lineHeight: 1.3,
                                        textAlign: "left",
                                        cursor: "pointer",
                                      }}
                                    >
                                      <GestionIcon
                                        kind={gestion.icon}
                                        color={isActive ? "#f5c84a" : "#9aa69f"}
                                      />
                                      <span>{gestion.label}</span>
                                    </button>
                                  );
                                })}
                              </div>
                            )}

                            {/* Paliers : Vente partielle à gauche, Rechargement à droite */}
                            <div
                              style={{
                                display: "grid",
                                gridTemplateColumns: "repeat(2, minmax(0, 1fr))",
                                // Un peu plus d'espace entre les 2 colonnes en Manuel
                                columnGap: isManual ? 22 : 12,
                                marginTop: 12,
                              }}
                            >
                              <div style={{ minWidth: 0 }}>
                                {columnTitle("Vente partielle", "#fb7185")}
                                {plan.sells.length === 0 ? (
                                  <div style={{ ...styles.autoLevelsNote, textAlign: "center" }}>
                                    —
                                  </div>
                                ) : (
                                  plan.sells
                                    .map((level, i) => ({ level, i }))
                                    .reverse()
                                    .map(({ level, i }) =>
                                      levelRow(level, "−", "#fb7185", "sells", i)
                                    )
                                )}
                              </div>
                              <div style={{ minWidth: 0 }}>
                                {columnTitle("Rechargement", "#4ade80")}
                                {plan.reloads.length === 0 ? (
                                  <div style={{ ...styles.autoLevelsNote, textAlign: "center" }}>
                                    Aucun support sous le prix actuel.
                                  </div>
                                ) : (
                                  plan.reloads.map((level, i) =>
                                    levelRow(level, "+", "#4ade80", "reloads", i)
                                  )
                                )}
                              </div>
                            </div>

                            {/* Encart d'alerte : disparaît avec la croix */}
                            {cardAlert &&
                              (() => {
                                const look = alertLook(cardAlert.direction);
                                return (
                                  <div
                                    style={{
                                      position: "relative",
                                      marginTop: 12,
                                      padding: "12px 30px",
                                      border: `1px solid ${look.border}`,
                                      borderRadius: 10,
                                      background: look.background,
                                      textAlign: "center",
                                    }}
                                  >
                                    <button
                                      type="button"
                                      onClick={() => dismissAlert(cardAlert.id)}
                                      aria-label="Fermer l’alerte"
                                      title="Fermer l’alerte"
                                      style={{
                                        position: "absolute",
                                        top: 6,
                                        right: 6,
                                        width: 26,
                                        height: 26,
                                        padding: 0,
                                        border: "none",
                                        background: "transparent",
                                        color: "#b9c2bd",
                                        fontSize: 18,
                                        lineHeight: 1,
                                        cursor: "pointer",
                                      }}
                                    >
                                      ×
                                    </button>
                                    <div
                                      style={{
                                        color: look.color,
                                        fontSize: 13,
                                        fontWeight: 800,
                                        letterSpacing: 0.5,
                                      }}
                                    >
                                      {look.title}
                                    </div>
                                    {Number(cardAlert.targetPrice) > 0 && (
                                      <div
                                        style={{
                                          color: look.color,
                                          fontSize: 18,
                                          fontWeight: 800,
                                          marginTop: 6,
                                          whiteSpace: "nowrap",
                                        }}
                                      >
                                        {formatUSD(Number(cardAlert.targetPrice), true)}
                                      </div>
                                    )}
                                    <div
                                      style={{
                                        color: "#e6ece9",
                                        fontSize: 12,
                                        marginTop: 6,
                                      }}
                                    >
                                      {cardAlert.message}
                                    </div>
                                    {Number(cardAlert.currentPrice) > 0 && (
                                      <div
                                        style={{
                                          color: "#8a9a93",
                                          fontSize: 11,
                                          marginTop: 4,
                                        }}
                                      >
                                        Prix détecté :{" "}
                                        {formatUSD(Number(cardAlert.currentPrice), true)}
                                      </div>
                                    )}
                                  </div>
                                );
                              })()}

                            <div
                              style={{
                                display: "flex",
                                justifyContent: "space-between",
                                marginTop: 10,
                                fontSize: 12,
                                color: "#8a9a93",
                              }}
                            >
                              <span>
                                {auto.provisional ? "Niveaux provisoires" : ""}
                                {auto.stormMode ? "⚠ Marché extrême" : ""}
                              </span>
                              <span>
                                Réserve USDC :{" "}
                                <span style={{ color: "#e6ece9" }}>
                                  {Number(availableUsdcTotal || 0).toLocaleString(
                                    "fr-FR",
                                    { maximumFractionDigits: 0 }
                                  )}
                                </span>
                              </span>
                            </div>
                          </div>
                        );
                      })()}
                    </div>
                    <div
                      style={
                        styles.cardActions
                      }
                      className="ld-card-actions"
                    >
                      <button
                        type="button"
                        style={
                          styles.editButton
                        }
                        className="ld-card-action ld-card-action--buy"
                        onClick={() =>
                          openTransactionForm(
                            asset,
                            "purchase"
                          )
                        }
                      >
                        Acheter
                      </button>

                      <button
                        type="button"
                        style={
                          styles.sellButton
                        }
                        className="ld-card-action ld-card-action--sell"
                        onClick={() =>
                          openTransactionForm(
                            asset,
                            "sale"
                          )
                        }
                      >
                        Vendre
                      </button>

                      <button
                        type="button"
                        style={
                          styles.historyButton
                        }
                        className="ld-card-action ld-card-action--history"
                        onClick={() =>
                          openHistory(
                            asset
                          )
                        }
                      >
                        Historique
                      </button>

                     {asset.isTest && (
  <button
    type="button"
    style={styles.historyButton}
    className="ld-card-action ld-card-action--history"
    onClick={() => convertTestToReal(asset)}
  >
    Passer en réel
  </button>
)}

<button
  type="button"
  style={
    styles.deleteButton
  }
  className="ld-card-action ld-card-action--delete"
  onClick={() =>
    deleteAsset(
      asset
    )
  }
>
  Supprimer
</button>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </section>

        <section
          style={
            styles.bottomSummarySection
          }
        >
          <div
            style={{
              ...styles.bottomSummaryHeader,
              justifyContent: "center",
              textAlign: "center",
            }}
          >
            <div>
              <h2
                style={styles.sectionTitle}
              >
                Résumé du portefeuille
              </h2>

              <p
                style={
                  styles.sectionDescription
                }
              >
                Montants en dollars et
                conversion en euros
              </p>
            </div>
          </div>

          <div
            style={styles.summaryGrid}
            className="ld-summary-grid"
          >
                        <div
              style={{
                ...styles.summaryCard,
                gridColumn: "1 / -1",
                padding: "24px 18px",
              }}
            >
              <span
                style={{
                  ...styles.summaryLabel,
                  color: "#efd08a",
                  textAlign: "center",
                  fontSize: 16,
                }}
              >
                Montant investi
              </span>

              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  gap: 10,
                  marginTop: 8,
                }}
              >
                <strong
                  style={{
                    ...styles.summaryValue,
                    fontSize: 30,
                  }}
                >
                  {showInvestedAmounts
                    ? formatUSD(
                        totals.totalInvestedUSD
                      )
                    : "••••••"}
                </strong>

                <button
                  type="button"
                  onClick={() =>
                    setShowInvestedAmounts(
                      (current) => !current
                    )
                  }
                  aria-label={
                    showInvestedAmounts
                      ? "Masquer le montant investi"
                      : "Afficher le montant investi"
                  }
                  title={
                    showInvestedAmounts
                      ? "Masquer le montant investi"
                      : "Afficher le montant investi"
                  }
                  style={{
                    border: "none",
                    background: "transparent",
                    color: "#efd08a",
                    fontSize: 24,
                    cursor: "pointer",
                    padding: 4,
                    lineHeight: 1,
                  }}
                >
                 {showInvestedAmounts ? (
  <svg
    width="24"
    height="24"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="2"
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
  >
    <path d="M3 3l18 18" />
    <path d="M10.6 10.6a2 2 0 0 0 2.8 2.8" />
    <path d="M9.9 4.2A10.5 10.5 0 0 1 12 4c5 0 9 4 10 8a11.8 11.8 0 0 1-2.2 4.1" />
    <path d="M6.6 6.6A11.5 11.5 0 0 0 2 12c1 4 5 8 10 8a10.7 10.7 0 0 0 5.4-1.4" />
  </svg>
) : (
  <svg
    width="24"
    height="24"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="2"
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
  >
    <path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12Z" />
    <circle cx="12" cy="12" r="3" />
  </svg>
)} 
                </button>
              </div>

              <div
                style={{
                  width: "100%",
                  display: "flex",
                  justifyContent: "center",
                  marginTop: 10,
                }}
              >
                <button
                  type="button"
                  onClick={() =>
                    setShowInvestedChart(
                      (current) => !current
                    )
                  }
                  aria-label={
                    showInvestedChart
                      ? "Masquer la répartition du montant investi"
                      : "Afficher la répartition du montant investi"
                  }
                  title={
                    showInvestedChart
                      ? "Masquer la répartition"
                      : "Afficher la répartition"
                  }
                  style={{
                    minHeight: 38,
                    padding: "8px 18px",
                    border:
                      "1px solid rgba(213,167,75,.45)",
                    borderRadius: 10,
                    background:
                      "rgba(146,102,24,.10)",
                    color: "#efd08a",
                    fontWeight: 800,
                    cursor: "pointer",
                    display: "inline-flex",
                    alignItems: "center",
                    gap: 8,
                  }}
                >
                  <svg
                    width="18"
                    height="18"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    aria-hidden="true"
                  >
                    <path d="M21 12a9 9 0 1 1-9-9v9Z" />
                    <path d="M12 3a9 9 0 0 1 9 9h-9Z" />
                  </svg>
                  Répartition
                </button>
              </div>

              {showInvestedChart && (
                <div
                  style={{
                    width: "100%",
                    marginTop: 28,
                    overflow: "hidden",
                  }}
                >
                  <div
                    className="ld-summary-chart-grid"
                  style={{
                    display: "grid",
                    gridTemplateColumns: `repeat(${Math.min(
                      Math.max(assets.length, 1),
                      8
                    )}, minmax(0, 1fr))`,
                    gridAutoRows: "290px",
                    alignItems: "end",
                    gap: 10,
                    width: "100%",
                    minWidth: 0,
                    height: "auto",
                    padding: "0 4px",
                  }}
                >
                  {[...realAssets]
                    .map((asset) => {
                      const value =
                        Number(asset.quantity || 0) *
                        Number(asset.buyPrice || 0);

                      const percentage =
investedAllocation.rows.find(
  (row) => row.id === asset.dbId
)?.percentage ?? 0;

                      return {
                        ...asset,
                        chartValue: value,
                        percentage,
                      };
                    })
                    .filter(
                      (asset) =>
                        asset.chartValue > 0
                    )
                    .sort(
                      (a, b) =>
                        b.chartValue -
                        a.chartValue
                    )
                    .map((asset) => {
                      const barHeight =
                        Math.max(
                          8,
                          Math.min(
                            160,
                            (asset.percentage /
                              40) *
                              160
                          )
                        );

                      return (
                        <div
                          key={`invested-${asset.dbId}`}
                          style={{
                            height: "100%",
                            display: "flex",
                            flexDirection:
                              "column",
                            justifyContent:
                              "flex-end",
                            alignItems:
                              "center",
                            minWidth: 0,
                          }}
                        >
                          <span
                            style={{
                              color: "#dce4de",
                              fontSize: 12,
                              fontWeight: 800,
                              marginBottom: 6,
                            }}
                          >
                            {asset.percentage.toFixed(
                              1
                            )}
                            %
                          </span>

                          <div
                            style={{
                              width: 42,
                              height: barHeight,
                              minHeight: 8,
                              borderRadius:
                                "5px 5px 0 0",
                              background:
                                "linear-gradient(180deg, #f6b51b 0%, #b96d00 100%)",
                              boxShadow:
                                "0 0 14px rgba(246,181,27,.14)",
                            }}
                          />

                          <div
                            style={{
                              width: "100%",
                              borderTop:
                                "1px solid rgba(76,89,81,.70)",
                              paddingTop: 10,
                              display: "flex",
                              flexDirection:
                                "column",
                              alignItems:
                                "center",
                              gap: 5,
                            }}
                          >
                            {asset.image ? (
                              <img
                                src={asset.image}
                                alt=""
                                style={{
                                  width: 32,
                                  height: 32,
                                  borderRadius:
                                    "50%",
                                  objectFit:
                                    "cover",
                                }}
                              />
                            ) : (
                              <div
                                style={{
                                  width: 32,
                                  height: 32,
                                  borderRadius:
                                    "50%",
                                  display:
                                    "grid",
                                  placeItems:
                                    "center",
                                  background:
                                    "rgba(255,255,255,.06)",
                                  color:
                                    "#dce4de",
                                  fontWeight:
                                    800,
                                }}
                              >
                                {String(
                                  asset.symbol ||
                                    asset.id ||
                                    "?"
                                )
                                  .slice(0, 1)
                                  .toUpperCase()}
                              </div>
                            )}

                            <span
                             style={{
  color: "#aeb8b1",
  fontSize: 10,
  fontFamily: "Arial, sans-serif",
  fontWeight: 700,
  maxWidth: "100%",
  overflow: "visible",
  whiteSpace: "nowrap",
}}
                            >
                              {String(
                                asset.symbol ||
                                  asset.id ||
                                  ""
                              ).toUpperCase()}
                            </span>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>

            <div
              style={{
                ...styles.summaryCard,
                gridColumn: "1 / -1",
                padding: "24px 18px",
              }}
            >
              <span
                style={{
                  ...styles.summaryLabel,
                  color: "#4ade80",
                  textAlign: "center",
                  fontSize: 16,
                }}
              >
                Valeur actuelle
              </span>

              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  gap: 10,
                  marginTop: 8,
                }}
              >
                <strong
                  style={{
                    ...styles.summaryValue,
                    fontSize: 30,
                  }}
                >
                  {showCurrentAmounts
                    ? formatUSD(
                        totals.totalValueUSD
                      )
                    : "••••••"}
                </strong>

                <button
                  type="button"
                  onClick={() =>
                    setShowCurrentAmounts(
                      (current) => !current
                    )
                  }
                  aria-label={
                    showCurrentAmounts
                      ? "Masquer la valeur actuelle"
                      : "Afficher la valeur actuelle"
                  }
                  title={
                    showCurrentAmounts
                      ? "Masquer la valeur actuelle"
                      : "Afficher la valeur actuelle"
                  }
                  style={{
                    border: "none",
                    background: "transparent",
                    color: "#4ade80",
                    fontSize: 24,
                    cursor: "pointer",
                    padding: 4,
                    lineHeight: 1,
                  }}
                >
                  {showCurrentAmounts ? (
  <svg
    width="24"
    height="24"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="2"
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
  >
    <path d="M3 3l18 18" />
    <path d="M10.6 10.6a2 2 0 0 0 2.8 2.8" />
    <path d="M9.9 4.2A10.5 10.5 0 0 1 12 4c5 0 9 4 10 8a11.8 11.8 0 0 1-2.2 4.1" />
    <path d="M6.6 6.6A11.5 11.5 0 0 0 2 12c1 4 5 8 10 8a10.7 10.7 0 0 0 5.4-1.4" />
  </svg>
) : (
  <svg
    width="24"
    height="24"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="2"
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
  >
    <path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12Z" />
    <circle cx="12" cy="12" r="3" />
  </svg>
)}
                </button>
              </div>

              <div
                style={{
                  width: "100%",
                  display: "flex",
                  justifyContent: "center",
                  marginTop: 10,
                }}
              >
                <button
                  type="button"
                  onClick={() =>
                    setShowCurrentChart(
                      (current) => !current
                    )
                  }
                  aria-label={
                    showCurrentChart
                      ? "Masquer la répartition de la valeur actuelle"
                      : "Afficher la répartition de la valeur actuelle"
                  }
                  title={
                    showCurrentChart
                      ? "Masquer la répartition"
                      : "Afficher la répartition"
                  }
                  style={{
                    minHeight: 38,
                    padding: "8px 18px",
                    border:
                      "1px solid rgba(74,222,128,.38)",
                    borderRadius: 10,
                    background:
                      "rgba(34,214,111,.08)",
                    color: "#4ade80",
                    fontWeight: 800,
                    cursor: "pointer",
                    display: "inline-flex",
                    alignItems: "center",
                    gap: 8,
                  }}
                >
                  <svg
                    width="18"
                    height="18"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    aria-hidden="true"
                  >
                    <path d="M21 12a9 9 0 1 1-9-9v9Z" />
                    <path d="M12 3a9 9 0 0 1 9 9h-9Z" />
                  </svg>
                  Répartition
                </button>
              </div>

              {showCurrentChart && (
                <div
                  style={{
                    width: "100%",
                    marginTop: 28,
                    overflow: "hidden",
                  }}
                >
                  <div
                    className="ld-summary-chart-grid"
                  style={{
                    display: "grid",
                    gridTemplateColumns: `repeat(${Math.min(
                      Math.max(assets.length, 1),
                      8
                    )}, minmax(0, 1fr))`,
                    gridAutoRows: "290px",
                    alignItems: "end",
                    gap: 10,
                    width: "100%",
                    minWidth: 0,
                    height: "auto",
                    padding: "0 4px",
                  }}
                >
                  {[...realAssets]
                    .map((asset) => {
                      const value =
                        Number(asset.quantity || 0) *
                        Number(
                          asset.currentPrice || 0
                        );

                      const percentage =
                      positionsValueUSD > 0
  ? (value /
      positionsValueUSD) *
    100
  : 0;  

                      return {
                        ...asset,
                        chartValue: value,
                        percentage,
                      };
                    })
                    .filter(
                      (asset) =>
                        asset.chartValue > 0
                    )
                    .sort(
                      (a, b) =>
                        b.chartValue -
                        a.chartValue
                    )
                    .map((asset) => {
                      const barHeight =
                        Math.max(
                          8,
                          Math.min(
                            160,
                            (asset.percentage /
                              40) *
                              160
                          )
                        );

                      return (
                        <div
                          key={`current-${asset.dbId}`}
                          style={{
                            height: "100%",
                            display: "flex",
                            flexDirection:
                              "column",
                            justifyContent:
                              "flex-end",
                            alignItems:
                              "center",
                            minWidth: 0,
                          }}
                        >
                          <span
                            style={{
                              color: "#dce4de",
                              fontSize: 12,
                              fontWeight: 800,
                              marginBottom: 6,
                            }}
                          >
                            {asset.percentage.toFixed(
                              1
                            )}
                            %
                          </span>

                          <div
                            style={{
                              width: 42,
                              height: barHeight,
                              minHeight: 8,
                              borderRadius:
                                "5px 5px 0 0",
                              background:
                                "linear-gradient(180deg, #22d66f 0%, #08783e 100%)",
                              boxShadow:
                                "0 0 14px rgba(34,214,111,.14)",
                            }}
                          />

                          <div
                            style={{
                              width: "100%",
                              borderTop:
                                "1px solid rgba(76,89,81,.70)",
                              paddingTop: 10,
                              display: "flex",
                              flexDirection:
                                "column",
                              alignItems:
                                "center",
                              gap: 5,
                            }}
                          >
                            {asset.image ? (
                              <img
                                src={asset.image}
                                alt=""
                                style={{
                                  width: 32,
                                  height: 32,
                                  borderRadius:
                                    "50%",
                                  objectFit:
                                    "cover",
                                }}
                              />
                            ) : (
                              <div
                                style={{
                                  width: 32,
                                  height: 32,
                                  borderRadius:
                                    "50%",
                                  display:
                                    "grid",
                                  placeItems:
                                    "center",
                                  background:
                                    "rgba(255,255,255,.06)",
                                  color:
                                    "#dce4de",
                                  fontWeight:
                                    800,
                                }}
                              >
                                {String(
                                  asset.symbol ||
                                    asset.id ||
                                    "?"
                                )
                                  .slice(0, 1)
                                  .toUpperCase()}
                              </div>
                            )}

                            <span
                              style={{
  color: "#aeb8b1",
  fontSize: 10,
  fontFamily: "Arial, sans-serif",
  fontWeight: 700,
  maxWidth: "100%",
  overflow: "visible",
  whiteSpace: "nowrap",
}}
                            >
                              {String(
                                asset.symbol ||
                                  asset.id ||
                                  ""
                              ).toUpperCase()}
                            </span>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>

                             <div
              className="ld-summary-profit-card"
              style={{
                ...styles.summaryCard,
                gridColumn: "1 / -1",
              }}
            >
              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  gap: 8,
                }}
              >
                <span
                  style={styles.summaryLabel}
                >
                  Bénéfice total
                </span>

                <button
                  type="button"
                  onClick={() =>
                    setShowProfitAmounts(
                      (current) => !current
                    )
                  }
                  aria-label={
                    showProfitAmounts
                      ? "Masquer le bénéfice total"
                      : "Afficher le bénéfice total"
                  }
                  title={
                    showProfitAmounts
                      ? "Masquer le bénéfice"
                      : "Afficher le bénéfice"
                  }
                  style={{
                    border: "none",
                    background: "transparent",
                    color: "#4ade80",
                    padding: 0,
                    display: "grid",
                    placeItems: "center",
                    cursor: "pointer",
                    lineHeight: 1,
                  }}
                >
                  {showProfitAmounts ? (
                    <svg
                      width="20"
                      height="20"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      aria-hidden="true"
                    >
                      <path d="M3 3l18 18" />
                      <path d="M10.6 10.6a2 2 0 0 0 2.8 2.8" />
                      <path d="M9.9 4.2A10.5 10.5 0 0 1 12 4c5 0 9 4 10 8a11.8 11.8 0 0 1-2.2 4.1" />
                      <path d="M6.6 6.6A11.5 11.5 0 0 0 2 12c1 4 5 8 10 8a10.7 10.7 0 0 0 5.4-1.4" />
                    </svg>
                  ) : (
                    <svg
                      width="20"
                      height="20"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      aria-hidden="true"
                    >
                      <path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12Z" />
                      <circle
                        cx="12"
                        cy="12"
                        r="3"
                      />
                    </svg>
                  )}
                </button>
              </div>

              <strong
                style={{
                  ...styles.summaryValue,
                  color:
                    profitUSD >= 0
                      ? "#4ade80"
                      : "#fb7185",
                }}
              >
                {showProfitAmounts
                  ? `${
                      profitUSD >= 0
                        ? "+"
                        : ""
                    }${formatUSD(
                      profitUSD
                    )}`
                  : "••••••"}
              </strong>

              <span
                style={{
                  ...styles.summarySecondary,
                  color:
                    profitEUR >= 0
                      ? "#4ade80"
                      : "#fb7185",
                }}
              >
                {showProfitAmounts
                  ? `${
                      profitEUR >= 0
                        ? "+"
                        : ""
                    }${formatEUR(
                      profitEUR
                    )}`
                  : "••••••"}
              </span>
            </div>

            <div
              className="ld-summary-realized-card"
              style={styles.summaryCard}
            >
              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  gap: 8,
                }}
              >
                <span
                  style={styles.summaryLabel}
                >
                  Gains réalisés
                </span>

                <button
                  type="button"
                  onClick={() =>
                    setShowRealizedAmounts(
                      (current) => !current
                    )
                  }
                  aria-label={
                    showRealizedAmounts
                      ? "Masquer les gains réalisés"
                      : "Afficher les gains réalisés"
                  }
                  title={
                    showRealizedAmounts
                      ? "Masquer les gains"
                      : "Afficher les gains"
                  }
                  style={{
                    border: "none",
                    background: "transparent",
                    color: "#4ade80",
                    padding: 0,
                    display: "grid",
                    placeItems: "center",
                    cursor: "pointer",
                    lineHeight: 1,
                  }}
                >
                  {showRealizedAmounts ? (
                    <svg
                      width="20"
                      height="20"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      aria-hidden="true"
                    >
                      <path d="M3 3l18 18" />
                      <path d="M10.6 10.6a2 2 0 0 0 2.8 2.8" />
                      <path d="M9.9 4.2A10.5 10.5 0 0 1 12 4c5 0 9 4 10 8a11.8 11.8 0 0 1-2.2 4.1" />
                      <path d="M6.6 6.6A11.5 11.5 0 0 0 2 12c1 4 5 8 10 8a10.7 10.7 0 0 0 5.4-1.4" />
                    </svg>
                  ) : (
                    <svg
                      width="20"
                      height="20"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      aria-hidden="true"
                    >
                      <path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12Z" />
                      <circle
                        cx="12"
                        cy="12"
                        r="3"
                      />
                    </svg>
                  )}
                </button>
              </div>

              <strong
                style={{
                  ...styles.summaryValue,
                  color:
                    realizedGainUSD >= 0
                      ? "#4ade80"
                      : "#fb7185",
                }}
              >
                {showRealizedAmounts
                  ? `${
                      realizedGainUSD >= 0
                        ? "+"
                        : ""
                    }${formatUSD(
                      realizedGainUSD
                    )}`
                  : "••••••"}
              </strong>

              <span
                style={{
                  ...styles.summarySecondary,
                  color:
                    realizedGainUSD >= 0
                      ? "#4ade80"
                      : "#fb7185",
                }}
              >
                {showRealizedAmounts
                  ? `${
                      realizedGainUSD >= 0
                        ? "+"
                        : ""
                    }${formatEUR(
                      realizedGainUSD *
                        usdToEur
                    )}`
                  : "••••••"}
              </span>

              <div
                style={{
                  width: "100%",
                  display: "flex",
                  justifyContent: "center",
                  marginTop: 10,
                }}
              >
                <button
                  type="button"
                  onClick={() =>
                    setShowRealizedDetails(
                      true
                    )
                  }
                  style={{
                    minHeight: 38,
                    padding:
                      "8px 24px",
                    border:
                      "1px solid rgba(213,167,75,.45)",
                    borderRadius: 10,
                    background:
                      "rgba(146,102,24,.10)",
                    color: "#efd08a",
                    fontWeight: 800,
                    cursor: "pointer",
                  }}
                >
                  Historique
                </button>
              </div>
            </div>

            <div
              className="ld-summary-usdc-card"
              style={styles.summaryCard}
            >
              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  gap: 8,
                }}
              >
                <span
                  style={styles.summaryLabel}
                >
                  USDC disponibles
                </span>

                <button
                  type="button"
                  onClick={() =>
                    setShowUsdcAmounts(
                      (current) => !current
                    )
                  }
                  aria-label={
                    showUsdcAmounts
                      ? "Masquer les USDC disponibles"
                      : "Afficher les USDC disponibles"
                  }
                  title={
                    showUsdcAmounts
                      ? "Masquer les USDC disponibles"
                      : "Afficher les USDC disponibles"
                  }
                  style={{
                    border: "none",
                    background: "transparent",
                    color: "#4ade80",
                    padding: 0,
                    display: "grid",
                    placeItems: "center",
                    cursor: "pointer",
                    lineHeight: 1,
                  }}
                >
                  {showUsdcAmounts ? (
                    <svg
                      width="20"
                      height="20"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      aria-hidden="true"
                    >
                      <path d="M3 3l18 18" />
                      <path d="M10.6 10.6a2 2 0 0 0 2.8 2.8" />
                      <path d="M9.9 4.2A10.5 10.5 0 0 1 12 4c5 0 9 4 10 8a11.8 11.8 0 0 1-2.2 4.1" />
                      <path d="M6.6 6.6A11.5 11.5 0 0 0 2 12c1 4 5 8 10 8a10.7 10.7 0 0 0 5.4-1.4" />
                    </svg>
                  ) : (
                    <svg
                      width="20"
                      height="20"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      aria-hidden="true"
                    >
                      <path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12Z" />
                      <circle
                        cx="12"
                        cy="12"
                        r="3"
                      />
                    </svg>
                  )}
                </button>
              </div>

              <strong
  style={{
    ...styles.summaryValue,
    color: "#4ade80",
    textAlign: "center",
  }}
>
  {showUsdcAmounts
   ? `${availableUsdcTotal.toLocaleString("fr-FR", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })} USDC`
    : "••••••"}
</strong>

              <div
                style={{
                  width: "100%",
                  display: "flex",
                  justifyContent: "center",
                  marginTop: 10,
                }}
              >
                <button
                  type="button"
                  onClick={() =>
                    setShowUsdcDetails(true)
                  }
                  style={{
                    minHeight: 38,
                    padding: "8px 24px",
                    border:
                      "1px solid rgba(213,167,75,.45)",
                    borderRadius: 10,
                    background:
                      "rgba(146,102,24,.10)",
                    color: "#efd08a",
                    fontWeight: 800,
                    cursor: "pointer",
                  }}
                >
                  Historique
                </button>
              </div>
            </div>
          </div>
        </section>
      </div>

      {showUsdcDetails && (
        <div style={styles.modalOverlay}>
          <div
            style={{
              ...styles.modal,
              maxWidth: 820,
            }}
          >
            <div style={styles.modalHeader}>
              <div>
                <p style={styles.modalEyebrow}>
                  Portefeuille
                </p>

                <h2 style={styles.modalTitle}>
                  Historique USDC disponibles
                </h2>
              </div>

              <button
                type="button"
                style={styles.closeButton}
                onClick={() =>
                  setShowUsdcDetails(false)
                }
                aria-label="Fermer l’historique USDC"
              >
                ×
              </button>
            </div>

            {usdcReserveDetails.length === 0 ? (
              <div style={styles.historyEmpty}>
                Aucun USDC disponible pour le moment.
              </div>
            ) : (
              <div
                style={{
                  display: "grid",
                  gap: 18,
                }}
              >
                {[
                  { key: "hold", label: "HOLD" },
                  { key: "trade", label: "TRADE" },
                  { key: null, label: "NON ATTRIBUÉ" },
                ].map((section) => {
                  const sectionReserves =
                    usdcReserveDetails.filter(
                      (reserve) =>
                        reserve.strategyMode ===
                        section.key
                    );

                  if (sectionReserves.length === 0) {
                    return null;
                  }

                  return (
                    <div
                      key={
                        section.key || "unassigned"
                      }
                      style={{
                        padding: 14,
                        border:
                          "1px solid rgba(76,89,81,.54)",
                        borderRadius: 14,
                        background:
                          "rgba(3,15,11,.72)",
                      }}
                    >
                      <div
                        style={{
                          display: "flex",
                          justifyContent: "space-between",
                          alignItems: "center",
                          gap: 12,
                          marginBottom: 12,
                        }}
                      >
                        <strong
                          style={{
                            color: "#efd08a",
                            fontSize: 13,
                            letterSpacing: 0.7,
                          }}
                        >
                          {section.label}
                        </strong>

                        <strong
                          style={{
                            color: "#4ade80",
                            fontSize: 14,
                          }}
                        >
                          {formatUSD(
                            sectionReserves.reduce(
                              (total, reserve) =>
                                total + reserve.availableUsdc,
                              0
                            )
                          )} USDC
                        </strong>
                      </div>

                      <div
                        style={{
                          display: "grid",
                          gap: 10,
                        }}
                      >
                        {sectionReserves.map(
                          (reserve) => (
                            <div
                              key={String(
                                reserve.portfolioId
                              )}
                              style={{
                                padding: 12,
                                border:
                                  "1px solid rgba(76,89,81,.38)",
                                borderRadius: 12,
                                background:
                                  "rgba(0,0,0,.16)",
                              }}
                            >
                              <div
                                style={{
                                  display: "flex",
                                  justifyContent:
                                    "space-between",
                                  alignItems: "center",
                                  gap: 12,
                                }}
                              >
                                <strong
                                  style={{
                                    color: "#e6ebe7",
                                    overflowWrap:
                                      "anywhere",
                                  }}
                                >
                                  {String(
                                    reserve.crypto || "—"
                                  ).toUpperCase()}
                                </strong>

                                <strong
                                  style={{
                                    color: "#4ade80",
                                  }}
                                >
                                  {formatUSD(
                                    reserve.availableUsdc
                                  )} USDC
                                </strong>
                              </div>

                              {reserve.movements.length > 0 && (
                                <div
                                  style={{
                                    display: "grid",
                                    gap: 6,
                                    marginTop: 10,
                                  }}
                                >
                                 {reserve.movements.map(
  (movement) => (
                                      <div
                                        key={movement.id}
                                        style={{
                                          display: "grid",
                                          gridTemplateColumns:
                                            "1fr auto",
                                          gap: 12,
                                          color: "#9aa69f",
                                          fontSize: 12,
                                        }}
                                      >
                                        <span>
  {movement.created_at
    ? new Intl.DateTimeFormat(
        "fr-FR",
        {
          day: "2-digit",
          month: "2-digit",
          year: "numeric",
        }
      ).format(
        new Date(
          movement.created_at
        )
      )
    : "—"}
  {" · "}
  {movement.movement_type === "sale"
    ? "Vente"
    : movement.movement_type === "reload"
    ? "Rechargement"
    : movement.movement_type === "adjustment"
    ? "Régularisation du solde réel"
    : movement.reserveDirection === "in"
    ? `Transfert reçu${
        movement.source_crypto
          ? ` depuis ${String(
              movement.source_crypto
            ).toUpperCase()}`
          : ""
      }`
    : `Transfert envoyé${
        movement.destination_crypto
          ? ` vers ${String(
              movement.destination_crypto
            ).toUpperCase()}`
          : ""
      }`}
</span>

<strong
  style={{
    color:
      movement.reserveDirection === "out"
        ? "#fb7185"
        : "#4ade80",
  }}
>
  {movement.reserveDirection === "out"
    ? "-"
    : "+"}
  {formatUSD(
    Number(
      movement.amount_usdc || 0
    )
  )}
</strong>
                                      </div>
                                    )
                                  )}
                                </div>
                              )}
                            </div>
                          )
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}

      {showRealizedDetails && (
        <div
          style={styles.modalOverlay}
        >
          <div
            style={{
              ...styles.modal,
              maxWidth: 760,
            }}
          >
            <div
              style={styles.modalHeader}
            >
              <div>
                <p
                  style={
                    styles.modalEyebrow
                  }
                >
                  Portefeuille
                </p>

                <h2
                  style={
                    styles.modalTitle
                  }
                >
                  Historique des gains
                  réalisés
                </h2>
              </div>

              <button
                type="button"
                style={
                  styles.closeButton
                }
                onClick={() =>
                  setShowRealizedDetails(
                    false
                  )
                }
                aria-label="Fermer l’historique"
              >
                ×
              </button>
            </div>

            {realizedGainDetails.length ===
            0 ? (
              <div
                style={
                  styles.historyEmpty
                }
              >
                Aucune vente réalisée pour
                le moment.
              </div>
            ) : (
                            <div
                style={{
                  width: "100%",
                  overflowX: "hidden",
                }}
              >
                <div
                  style={{
                    width: "100%",
                    minWidth: 0,
                  }}
                >
                  <div
                    style={{
                      display: "grid",
                      gridTemplateColumns:
                        "1.35fr 1fr 1fr 1.25fr",
                      gap: 12,
                      padding:
                        "0 12px 10px",
                      borderBottom:
                        "1px solid rgba(76,89,81,.60)",
                      color:
                        "#8e9891",
                      fontSize: 12,
                      fontWeight: 900,
                      textTransform:
                        "uppercase",
                      letterSpacing:
                        0.6,
                    }}
                  >
                    <span>Date</span>
                    <span>Token</span>
                    <span>
                      Quantité
                    </span>

                    <span
                      style={{
                        textAlign:
                          "right",
                      }}
                    >
                      Gain-Perte
                    </span>
                  </div>

                  {realizedGainDetails.map(
                    (transaction) => {
                      const asset =
                        assets.find(
                          (item) =>
                            item.id ===
                            transaction.crypto
                        );

                      const tokenName =
                        asset?.symbol ||
                        asset?.name ||
                        String(
                          transaction.crypto ||
                            "—"
                        ).toUpperCase();

                      return (
                        <div
                          key={
                            transaction.id
                          }
                          style={{
                            display:
                              "grid",
                            gridTemplateColumns:
                              "1.35fr 1fr 1fr 1.25fr",
                            alignItems:
                              "center",
                            gap: 12,
                            padding:
                              "13px 12px",
                            borderBottom:
                              "1px solid rgba(76,89,81,.38)",
                            color:
                              "#dce4de",
                            fontSize: 13,
                          }}
                        >
                          <span>
                            {transaction.created_at
                              ? new Intl.DateTimeFormat(
                                  "fr-FR",
                                  {
                                    day: "2-digit",
                                    month:
                                      "2-digit",
                                    year: "numeric",
                                    hour: "2-digit",
                                    minute:
                                      "2-digit",
                                  }
                                ).format(
                                  new Date(
                                    transaction.created_at
                                  )
                                )
                              : "—"}
                          </span>

                          <strong
                            style={{
                              color:
                                "#efd08a",
                              overflowWrap:
                                "anywhere",
                            }}
                          >
                            {tokenName}
                          </strong>

                          <span>
                            {formatNumber(
                              transaction.quantity
                            )}
                          </span>

                          <strong
                            style={{
                              textAlign:
                                "right",
                              color:
                                transaction.gain >=
                                0
                                  ? "#4ade80"
                                  : "#fb7185",
                            }}
                          >
                            {transaction.gain >=
                            0
                              ? "+"
                              : ""}
                            {formatUSD(
                              transaction.gain
                            )}
                          </strong>
                        </div>
                      );
                    }
                  )}
                </div>
              </div>
            )}
          </div>
        </div>
      )}
      {strategyEditorAsset &&
        strategyModes[
          String(strategyEditorAsset.dbId)
        ] === "hold" && (
          <div
            style={styles.modalOverlay}
          >
            <div style={styles.modal}>
              <div
                style={styles.modalHeader}
              >
                <div
                  style={styles.tokenIdentity}
                >
                  {strategyEditorAsset.image ? (
                    <img
                      src={
                        strategyEditorAsset.image
                      }
                      alt=""
                      style={styles.tokenLogo}
                    />
                  ) : (
                    <div
                      style={
                        styles.logoPlaceholder
                      }
                    >
                      {strategyEditorAsset.name
                        ?.slice(0, 1)
                        .toUpperCase()}
                    </div>
                  )}

                  <div>
                    <h3
                      style={styles.cardTitle}
                    >
                      {strategyEditorAsset.name}
                    </h3>

                    <span
                      style={styles.cardSymbol}
                    >
                      {strategyEditorAsset.symbol ||
                        strategyEditorAsset.id}
                    </span>
                  </div>
                </div>

                <button
                  type="button"
                  style={styles.closeButton}
                  onClick={() =>
                    setStrategyEditorAsset(
                      null
                    )
                  }
                >
                  ×
                </button>
              </div>

                           <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  justifyContent:
                    "space-between",
                  gap: 16,
                  marginBottom: 20,
                }}
              >
                <h2 style={styles.modalTitle}>
                  Mode Conserver
                </h2>

                <strong
                  style={{
                    ...styles.currentPrice,
                    fontSize: 18,
                  }}
                >
                  {formatUSD(
                    strategyEditorAsset.currentPrice,
                    true
                  )}
                </strong>
              </div>

              <div
                style={{
                  padding: 16,
                  border:
                    "1px solid rgba(46,126,72,.55)",
                  borderRadius: 12,
                  background:
                    "rgba(2,18,11,.72)",
                }}
              >
                <h3
                  style={{
                    margin: "0 0 16px",
                    color: "#e6ebe7",
                    fontSize: 15,
                  }}
                >
                  Niveaux de rechargement
                </h3>

                <div
                  style={{
                    display: "grid",
                    gap: 12,
                  }}
                >
                  <label>
                    <div
                      style={{
                        display: "flex",
                        alignItems: "center",
                        gap: 8,
                        marginBottom: 6,
                        color: "#68e879",
                        fontSize: 12,
                        fontWeight: 800,
                      }}
                    >
                      <span
                        style={{
                          width: 10,
                          height: 10,
                          borderRadius: "50%",
                          background: "#22df62",
                        }}
                      />
                      Meilleur niveau
                    </div>

                    <input
                      type="text"
                      inputMode="decimal"
                      value={strategyLevelsDraft.best}
                      onChange={(event) =>
                        setStrategyLevelsDraft(
                          (previousDraft) => ({
                            ...previousDraft,
                            best: event.target.value,
                          })
                        )
                      }
                      placeholder="Prix de rechargement ($US)"
                      style={styles.input}
                    />
                  </label>

                  <label>
                    <div
                      style={{
                        display: "flex",
                        alignItems: "center",
                        gap: 8,
                        marginBottom: 6,
                        color: "#f0d95a",
                        fontSize: 12,
                        fontWeight: 800,
                      }}
                    >
                      <span
                        style={{
                          width: 10,
                          height: 10,
                          borderRadius: "50%",
                          background: "#ffd52a",
                        }}
                      />
                      Bon niveau
                    </div>

                    <input
                      type="text"
                      inputMode="decimal"
                      value={strategyLevelsDraft.good}
                      onChange={(event) =>
                        setStrategyLevelsDraft(
                          (previousDraft) => ({
                            ...previousDraft,
                            good: event.target.value,
                          })
                        )
                      }
                      placeholder="Prix de rechargement ($US)"
                      style={styles.input}
                    />
                  </label>

                  <label>
                    <div
                      style={{
                        display: "flex",
                        alignItems: "center",
                        gap: 8,
                        marginBottom: 6,
                        color: "#f2a04a",
                        fontSize: 12,
                        fontWeight: 800,
                      }}
                    >
                      <span
                        style={{
                          width: 10,
                          height: 10,
                          borderRadius: "50%",
                          background: "#ff7900",
                        }}
                      />
                      Niveau moyen
                    </div>

                    <input
                      type="text"
                      inputMode="decimal"
                      value={strategyLevelsDraft.average}
                      onChange={(event) =>
                        setStrategyLevelsDraft(
                          (previousDraft) => ({
                            ...previousDraft,
                            average: event.target.value,
                          })
                        )
                      }
                      placeholder="Prix de rechargement ($US)"
                      style={styles.input}
                    />
                  </label>
                </div>
              </div>

              <div
                style={{
                  display: "flex",
                  justifyContent: "flex-end",
                  gap: 10,
                  marginTop: 18,
                }}
              >
                <button
                  type="button"
                  style={styles.secondaryButton}
                  onClick={cancelStrategyLevels}
                >
                  Annuler
                </button>

                <button
                  type="button"
                  style={styles.primaryButton}
                  onClick={saveStrategyLevels}
                >
                  Enregistrer
                </button>
              </div>
            </div>
          </div>
        )}
      {strategyEditorAsset &&
        strategyModes[
          String(strategyEditorAsset.dbId)
        ] === "trade" && (
          <div style={styles.modalOverlay}>
            <div
              style={styles.modal}
              className="ld-trader-modal"
            >
              <div style={styles.modalHeader}>
                <div style={styles.tokenIdentity}>
                  {strategyEditorAsset.image ? (
                    <img
                      src={strategyEditorAsset.image}
                      alt=""
                      style={styles.tokenLogo}
                    />
                  ) : (
                    <div style={styles.logoPlaceholder}>
                      {(
                        strategyEditorAsset.symbol ||
                        strategyEditorAsset.name ||
                        strategyEditorAsset.id ||
                        "?"
                      )
                        .slice(0, 1)
                        .toUpperCase()}
                    </div>
                  )}

                  <div>
                    <h3 style={styles.cardTitle}>
                      {strategyEditorAsset.symbol ||
                        strategyEditorAsset.id}
                    </h3>
                    <span style={styles.cardSymbol}>
                      {strategyEditorAsset.name ||
                        strategyEditorAsset.id}
                    </span>
                  </div>
                </div>

                <button
                  type="button"
                  style={styles.closeButton}
                  onClick={() =>
                    setStrategyEditorAsset(null)
                  }
                >
                  ×
                </button>
              </div>

              <div
                className="ld-trader-title-row"
                style={{
                  display: "flex",
                  alignItems: "flex-start",
                  justifyContent: "space-between",
                  gap: 16,
                  marginBottom: 14,
                }}
              >
                <h2 style={styles.modalTitle}>
                  Mode Trader
                </h2>

                <div
                  style={{
                    textAlign: "right",
                    minWidth: 0,
                  }}
                >
                  <strong
                    style={{
                      ...styles.currentPrice,
                      fontSize: 18,
                      display: "block",
                    }}
                  >
                    {formatUSD(
                      strategyEditorAsset.currentPrice,
                      true
                    )}
                  </strong>
                  <span
                    style={{
                      display: "block",
                      marginTop: 2,
                      color: "#8f9f97",
                      fontSize: 10,
                      fontWeight: 700,
                    }}
                  >
                    Prix actuel
                  </span>
                </div>
              </div>

              <div
                className="ld-trader-levels-panel"
                style={{
                  padding: 12,
                  border:
                    "1px solid rgba(46,126,72,.55)",
                  borderRadius: 12,
                  background: "rgba(2,18,11,.72)",
                }}
              >
                <h3
                  style={{
                    margin: "0 0 10px",
                    color: "#e6ebe7",
                    fontSize: 15,
                  }}
                >
                  Niveaux de sorties
                </h3>

                <div
                  style={{
                    display: "grid",
                    gap: 8,
                  }}
                >
                  {[0, 1, 2, 3].map((index) => {
                    const percent = Number(
                      String(
                        traderLevelsDraft[index]
                          ?.percent ?? ""
                      )
                        .trim()
                        .replace(",", ".")
                    );
                    const quantity = Number(
                      strategyEditorAsset?.quantity || 0
                    );
                    const levelQuantity =
                      Number.isFinite(percent) &&
                      percent > 0 &&
                      percent <= 100 &&
                      Number.isFinite(quantity) &&
                      quantity > 0
                        ? (quantity * percent) / 100
                        : 0;

                    return (
                      <div
                        key={`trader-edit-${index}`}
                        className="ld-trader-level-row"
                        style={{
                          display: "grid",
                          gridTemplateColumns:
                            "48px minmax(0, 1fr) minmax(0, .85fr) minmax(105px, .9fr)",
                          alignItems: "end",
                          gap: 8,
                          padding: "10px 9px",
                          border:
                            "1px solid rgba(46,126,72,.42)",
                          borderRadius: 10,
                          background: "rgba(2,14,10,.58)",
                        }}
                      >
                        <div
                          className="ld-trader-level-index"
                          style={{
                            alignSelf: "center",
                            color: "#e7ece9",
                            fontSize: 11,
                            fontWeight: 800,
                            lineHeight: 1.1,
                          }}
                        >
                          Niveau
                          <br />
                          {index + 1}
                        </div>

                        <label
                          className="ld-trader-field"
                          style={{
                            display: "grid",
                            gap: 5,
                            minWidth: 0,
                          }}
                        >
                          <span
                            className="ld-trader-field-label"
                            style={{
                              color: "#9fb0a7",
                              fontSize: 10,
                              fontWeight: 700,
                              whiteSpace: "nowrap",
                            }}
                          >
                            Prix de sortie ($)
                          </span>
                          <input
                            className="ld-trader-level-input"
                            type="text"
                            inputMode="decimal"
                            value={
                              traderLevelsDraft[index]
                                ?.price ?? ""
                            }
                            onChange={(event) =>
                              setTraderLevelsDraft(
                                (previousDraft) =>
                                  previousDraft.map(
                                    (level, levelIndex) =>
                                      levelIndex === index
                                        ? {
                                            ...level,
                                            price:
                                              event.target
                                                .value,
                                          }
                                        : level
                                  )
                              )
                            }
                            placeholder="0,0000"
                            style={styles.input}
                          />
                        </label>

                        <label
                          className="ld-trader-field"
                          style={{
                            display: "grid",
                            gap: 5,
                            minWidth: 0,
                          }}
                        >
                          <span
                            className="ld-trader-field-label"
                            style={{
                              color: "#9fb0a7",
                              fontSize: 10,
                              fontWeight: 700,
                              whiteSpace: "nowrap",
                            }}
                          >
                            % à vendre
                          </span>
                          <div
                            style={{
                              position: "relative",
                              minWidth: 0,
                            }}
                          >
                            <input
                              className="ld-trader-level-input ld-trader-percent-input"
                              type="text"
                              inputMode="decimal"
                              value={
                                traderLevelsDraft[index]
                                  ?.percent ?? ""
                              }
                              onChange={(event) =>
                                setTraderLevelsDraft(
                                  (previousDraft) =>
                                    previousDraft.map(
                                      (level, levelIndex) =>
                                        levelIndex === index
                                          ? {
                                              ...level,
                                              percent:
                                                event
                                                  .target
                                                  .value,
                                            }
                                          : level
                                    )
                                )
                              }
                              placeholder="0"
                              style={{
                                ...styles.input,
                                paddingRight: 28,
                              }}
                            />
                            <span
                              style={{
                                position: "absolute",
                                right: 10,
                                top: "50%",
                                transform:
                                  "translateY(-50%)",
                                color: "#dce7e0",
                                fontSize: 12,
                                fontWeight: 800,
                                pointerEvents: "none",
                              }}
                            >
                              %
                            </span>
                          </div>
                        </label>

                        <div
                          className="ld-trader-quantity"
                          style={{
                            display: "grid",
                            gap: 5,
                            minWidth: 0,
                            alignSelf: "stretch",
                            alignContent: "end",
                          }}
                        >
                          <span
                            className="ld-trader-field-label"
                            style={{
                              color: "#9fb0a7",
                              fontSize: 10,
                              fontWeight: 700,
                              whiteSpace: "nowrap",
                              textAlign: "right",
                            }}
                          >
                            Quantité ({
                              strategyEditorAsset.symbol ||
                              strategyEditorAsset.id
                            })
                          </span>
                          <div
                            style={{
                              minHeight: 42,
                              display: "flex",
                              alignItems: "center",
                              justifyContent: "flex-end",
                              color: "#eef6f1",
                              fontSize: 13,
                              fontWeight: 800,
                              textAlign: "right",
                              overflowWrap: "anywhere",
                            }}
                          >
                            {levelQuantity > 0
  ? formatNumber(
      levelQuantity,
      levelQuantity < 0.01
        ? 8
        : levelQuantity < 1
        ? 6
        : 2
    )
  : "—"}
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>

                {(() => {
                  const quantity = Number(
                    strategyEditorAsset?.quantity || 0
                  );
                  const totalPercent =
                    traderLevelsDraft.reduce(
                      (total, level) => {
                        const percent = Number(
                          String(level?.percent ?? "")
                            .trim()
                            .replace(",", ".")
                        );
                        return (
                          Number.isFinite(percent) &&
                          percent > 0
                            ? total + percent
                            : total
                        );
                      },
                      0
                    );
                  const totalQuantity =
                    Number.isFinite(quantity) &&
                    quantity > 0
                      ? (quantity * totalPercent) /
                        100
                      : 0;

                  return (
                    <div
                      className="ld-trader-summary"
                      style={{
                        marginTop: 9,
                        padding: "10px 11px",
                        border:
                          "1px solid rgba(46,126,72,.42)",
                        borderRadius: 10,
                        background: "rgba(2,14,10,.58)",
                        display: "flex",
                        alignItems: "flex-end",
                        justifyContent: "space-between",
                        gap: 12,
                      }}
                    >
                      <div>
                        <div
                          style={{
                            color: "#9fb0a7",
                            fontSize: 10,
                          }}
                        >
                          Quantité totale à vendre
                        </div>
                        <strong
                          style={{
                            display: "block",
                            marginTop: 3,
                            color: "#eef6f1",
                            fontSize: 14,
                          }}
                        >
                          {formatNumber(
                            totalQuantity,
                            2
                          )}{" "}
                          {strategyEditorAsset.symbol ||
                            strategyEditorAsset.id}
                        </strong>
                      </div>

                      <div style={{ textAlign: "right" }}>
                        <div
                          style={{
                            color: "#9fb0a7",
                            fontSize: 10,
                          }}
                        >
                          Total
                        </div>
                        <strong
                          style={{
                            display: "block",
                            marginTop: 3,
                            color:
                              totalPercent === 100
                                ? "#4ade80"
                                : "#efd08a",
                            fontSize: 16,
                          }}
                        >
                          {formatNumber(
                            totalPercent,
                            2
                          )}{" "}
                          %
                        </strong>
                      </div>
                    </div>
                  );
                })()}
              </div>

              <div
                className="ld-trader-actions"
                style={{
                  display: "flex",
                  justifyContent: "flex-end",
                  gap: 10,
                  marginTop: 14,
                }}
              >
                <button
                  type="button"
                  style={{
                    ...styles.secondaryButton,
                    flex: 1,
                  }}
                  onClick={cancelTraderLevels}
                >
                  Annuler
                </button>

                <button
                  type="button"
                  style={{
                    ...styles.primaryButton,
                    flex: 1,
                  }}
                  onClick={saveTraderLevels}
                >
                  Enregistrer
                </button>
              </div>
            </div>
          </div>
        )}
      {editingAsset && (
        <div
          style={styles.modalOverlay}
        >
          <div style={styles.modal}>
            <div
              style={styles.modalHeader}
            >
              <div>
                <p
                  style={
                    styles.modalEyebrow
                  }
                >
                  Nouvelle transaction
                </p>

                <h2
                  style={
                    styles.modalTitle
                  }
                >
                  {editingAsset.name}
                </h2>
              </div>

              <button
                type="button"
                style={
                  styles.closeButton
                }
                onClick={
                  closeTransactionForm
                }
              >
                ×
              </button>
            </div>

            <div
              style={
                styles.transactionTabs
              }
            >
              <button
                type="button"
                style={{
                  ...styles.transactionTab,
                  ...(transactionType ===
                  "purchase"
                    ? styles.transactionTabActive
                    : {}),
                }}
                onClick={() => {
                  setTransactionType(
                    "purchase"
                  );

                  setTransactionMessage(
                    ""
                  );
                }}
              >
                Achat
              </button>

              <button
                type="button"
                style={{
                  ...styles.transactionTab,
                  ...(transactionType ===
                  "sale"
                    ? styles.transactionTabSaleActive
                    : {}),
                }}
                onClick={() => {
                  setTransactionType(
                    "sale"
                  );

                  setTransactionMessage(
                    ""
                  );
                }}
              >
                Vente
              </button>
            </div>

            <div
              style={
                styles.currentPositionBox
              }
            >
              <div
                style={styles.line}
              >
                <span
                  style={
                    styles.lineLabel
                  }
                >
                  Quantité actuelle
                </span>

                <strong
                  style={
                    styles.lineValue
                  }
                >
                  {formatNumber(
                    editingAsset.quantity
                  )}
                </strong>
              </div>

              <div
                style={styles.line}
              >
                <span
                  style={
                    styles.lineLabel
                  }
                >
                  Prix moyen actuel
                </span>

                <strong
                  style={
                    styles.lineValue
                  }
                >
                  {formatUSD(
                    editingAsset.buyPrice,
                    true
                  )}
                </strong>
              </div>
            </div>

            {transactionType ===
              "sale" && (
              <div
                style={
                  styles.saleInformationBox
                }
              >
                Indique uniquement la
                quantité vendue. Le prix
                moyen des tokens restants
                restera inchangé.
              </div>
            )}

                        <div
              style={styles.modalFields}
            >
              <div>
                <label
                  style={styles.label}
                >
                  {transactionType ===
                  "purchase"
                    ? "Quantité achetée"
                    : "Quantité vendue"}
                </label>

                <input
                  style={styles.input}
                  type="number"
                  min="0"
                  max={
                    transactionType ===
                    "sale"
                      ? editingAsset.quantity
                      : undefined
                  }
                  step="any"
                  placeholder="Quantité"
                  value={
                    transactionForm.quantity
                  }
                  onChange={(event) =>
                    setTransactionForm({
                      ...transactionForm,
                      quantity:
                        event.target.value,
                    })
                  }
                />
              </div>

              <div>
                <label
                  style={styles.label}
                >
                  {transactionType ===
                  "purchase"
                    ? "Prix du nouvel achat"
                    : "Prix de vente"}
                </label>

                <input
                  style={styles.input}
                  type="number"
                  min="0"
                  step="any"
                  placeholder={
                    transactionType ===
                    "purchase"
                      ? "Prix unitaire en USD"
                      : "Prix de vente unitaire en USD"
                  }
                  value={
                    transactionForm.unitPrice
                  }
                  onChange={(event) =>
                    setTransactionForm({
                      ...transactionForm,
                      unitPrice:
                        event.target.value,
                    })
                  }
                />
              </div>

              {transactionType ===
                "purchase" &&
                Object.values(
                  availableUsdcByToken
                ).some(
                  (reserve) =>
                    Number(
                      reserve?.availableUsdc ||
                        0
                    ) > 0
                ) && (
                  <div
                    style={{
                      gridColumn: "1 / -1",
                    }}
                  >
                    <label
                      style={styles.label}
                    >
                      Réserves USDC disponibles
                    </label>

                    <div
                      style={
                        styles.currentPositionBox
                      }
                    >
                      {Object.values(
                        availableUsdcByToken
                      )
                        .filter(
                          (reserve) =>
                            Number(
                              reserve?.availableUsdc ||
                                0
                            ) > 0
                        )
                        .sort((a, b) => {
                          const aIsCurrent =
                            String(
                              a?.portfolioId
                            ) ===
                            String(
                              editingAsset.dbId
                            );

                          const bIsCurrent =
                            String(
                              b?.portfolioId
                            ) ===
                            String(
                              editingAsset.dbId
                            );

                          if (
                            aIsCurrent !==
                            bIsCurrent
                          ) {
                            return aIsCurrent
                              ? -1
                              : 1;
                          }

                          return (
                            Number(
                              b?.availableUsdc ||
                                0
                            ) -
                            Number(
                              a?.availableUsdc ||
                                0
                            )
                          );
                        })
                        .map((reserve) => {
                          const reserveId =
                            String(
                              reserve.portfolioId
                            );

                          const isSelected =
                            purchaseFunding.selectedReserveIds.includes(
                              reserveId
                            );

                          const isCurrentToken =
                            reserveId ===
                            String(
                              editingAsset.dbId
                            );

                          return (
                            <label
                              key={reserveId}
                              style={{
                                ...styles.line,
                                cursor:
                                  "pointer",
                              }}
                            >
                              <span
                                style={{
                                  display:
                                    "flex",
                                  alignItems:
                                    "center",
                                  gap: 8,
                                }}
                              >
                                <input
                                  type="checkbox"
                                  checked={
                                    isSelected
                                  }
                                  onChange={() =>
                                    setPurchaseFunding(
                                      (
                                        previous
                                      ) => ({
                                        ...previous,
                                        selectedReserveIds:
                                          isSelected
                                            ? previous.selectedReserveIds.filter(
                                                (
                                                  id
                                                ) =>
                                                  id !==
                                                  reserveId
                                              )
                                            : [
                                                ...previous.selectedReserveIds,
                                                reserveId,
                                              ],
                                      })
                                    )
                                  }
                                />

                                <span
                                  style={
                                    styles.lineLabel
                                  }
                                >
                                  {String(
                                    reserve.crypto ||
                                      "USDC"
                                  ).toUpperCase()}
                                  {isCurrentToken
                                    ? " · réserve du token"
                                    : ""}
                                </span>
                              </span>

                              <strong
                                style={
                                  styles.lineValue
                                }
                              >
                                {formatUSD(
                                  Number(
                                    reserve.availableUsdc ||
                                      0
                                  )
                                )}
                              </strong>
                            </label>
                          );
                        })}
                    </div>
                  </div>
                )}
            </div>

            {Number(
              transactionForm.quantity
            ) > 0 &&
              (transactionType ===
                "sale" ||
                Number(
                  transactionForm.unitPrice
                ) > 0) && (
                <div
                  style={
                    styles.previewBox
                  }
                >
                  <span
                    style={
                      styles.previewLabel
                    }
                  >
                    {transactionType ===
                    "purchase"
                      ? "Nouveau prix moyen estimé"
                      : "Quantité restante après la vente"}
                  </span>

                  <strong
                    style={
                      styles.previewValue
                    }
                  >
                    {transactionType ===
                    "purchase"
                      ? formatUSD(
                          (editingAsset.quantity *
                            editingAsset.buyPrice +
                            Number(
                              transactionForm.quantity
                            ) *
                              Number(
                                transactionForm.unitPrice
                              )) /
                            (editingAsset.quantity +
                              Number(
                                transactionForm.quantity
                              )),
                          true
                        )
                      : formatNumber(
                          Math.max(
                            0,
                            editingAsset.quantity -
                              Number(
                                transactionForm.quantity
                              )
                          )
                        )}
                  </strong>

                  {transactionType ===
                    "sale" && (
                    <span
                      style={
                        styles.previewHint
                      }
                    >
                      Le prix moyen d’achat
                      restant demeure
                      inchangé.
                    </span>
                  )}
                </div>
              )}

            {transactionMessage && (
              <div
                style={
                  styles.purchaseMessage
                }
              >
                {transactionMessage}
              </div>
            )}

            <div
              style={
                styles.modalActions
              }
            >
              <button
                type="button"
                style={
                  styles.cancelButton
                }
                onClick={
                  closeTransactionForm
                }
              >
                Fermer
              </button>

              <button
                type="button"
                style={{
                  ...styles.confirmButton,
                  ...(transactionType ===
                  "sale"
                    ? styles.confirmSaleButton
                    : {}),
                  opacity:
                    isSavingTransaction
                      ? 0.65
                      : 1,
                  cursor:
                    isSavingTransaction
                      ? "wait"
                      : "pointer",
                }}
                disabled={
                  isSavingTransaction
                }
                onClick={
                  saveTransaction
                }
              >
                {isSavingTransaction
                  ? "Enregistrement..."
                  : transactionType ===
                    "purchase"
                  ? "Enregistrer l’achat"
                  : "Enregistrer la vente"}
              </button>
            </div>
          </div>
        </div>
      )}

      {historyAsset && (
        <div
          style={styles.modalOverlay}
        >
          <div
            style={{
              ...styles.modal,
              maxWidth: 720,
            }}
          >
            <div
              style={styles.modalHeader}
            >
              <div>
                <p
                  style={
                    styles.modalEyebrow
                  }
                >
                  Historique détaillé
                </p>

                <h2
                  style={
                    styles.modalTitle
                  }
                >
                  {historyAsset.name}
                </h2>
              </div>

              <button
                type="button"
                style={
                  styles.closeButton
                }
                onClick={closeHistory}
              >
                ×
              </button>
            </div>

            {isLoadingHistory ? (
              <div
                style={
                  styles.historyEmpty
                }
              >
                Chargement...
              </div>
            ) : historyItems.length ===
              0 ? (
              <div
                style={
                  styles.historyEmpty
                }
              >
                Aucun historique détaillé.
                Les positions créées avant
                cette mise à jour ne
                disposent pas encore de
                transactions individuelles.
              </div>
            ) : (
              <div
                style={styles.historyList}
              >
                

                {historyItems.map(
                  (
                    transaction,
                    index
                  ) => {
                    const canUndo =
                      index === 0;

                    const isPurchase =
                      transaction.type ===
                      "purchase";

                    const realizedGain =
                      !isPurchase
                        ? (Number(
                            transaction.unit_price ||
                              0
                          ) -
                            Number(
                              transaction.average_price_before ||
                                0
                            )) *
                          Number(
                            transaction.quantity ||
                              0
                          )
                        : 0;

                    return (
                      <div
                        key={
                          transaction.id
                        }
                        style={
                          styles.historyItem
                        }
                      >
                        <div
                          style={
                            styles.historyTopRow
                          }
                        >
                          <span
                            style={{
                              ...styles.historyType,
                              color:
                                isPurchase
                                  ? "#86efac"
                                  : "#fda4af",
                              background:
                                isPurchase
                                  ? "rgba(34,197,94,.10)"
                                  : "rgba(244,63,94,.10)",
                            }}
                          >
                            {isPurchase
                              ? "Achat"
                              : "Vente"}
                          </span>

                          <span
                            style={
                              styles.historyDate
                            }
                          >
                            {new Intl.DateTimeFormat(
                              "fr-FR",
                              {
                                dateStyle:
                                  "medium",
                                timeStyle:
                                  "short",
                              }
                            ).format(
                              new Date(
                                transaction.created_at
                              )
                            )}
                          </span>
                        </div>

                        <div
                          style={
                            styles.historyDetails
                          }
                        >
                          <span>
                            Quantité :{" "}
                            <strong>
                              {formatNumber(
                                transaction.quantity
                              )}
                            </strong>
                          </span>

                          {isPurchase ? (
                            <span>
                              Prix d’achat :{" "}
                              <strong>
                                {formatUSD(
                                  transaction.unit_price,
                                  true
                                )}
                              </strong>
                            </span>
                          ) : (
                            <>
                              <span>
                                Prix de vente :{" "}
                                <strong>
                                  {formatUSD(
                                    transaction.unit_price,
                                    true
                                  )}
                                </strong>
                              </span>

                              <span>
                                Gain réalisé :{" "}
                                <strong
                                  style={{
                                    color:
                                      realizedGain >=
                                      0
                                        ? "#4ade80"
                                        : "#fb7185",
                                  }}
                                >
                                  {realizedGain >=
                                  0
                                    ? "+"
                                    : ""}
                                  {formatUSD(
                                    realizedGain
                                  )}
                                </strong>
                              </span>
                            </>
                          )}

                          <span>
                            Position :{" "}
                            <strong>
                              {formatNumber(
                                transaction.quantity_before
                              )}
                            </strong>{" "}
                            →{" "}
                            <strong>
                              {formatNumber(
                                transaction.quantity_after
                              )}
                            </strong>
                          </span>

                          <span>
                            {isPurchase
                              ? "Prix moyen après : "
                              : "Prix moyen restant : "}

                            <strong>
                              {formatUSD(
                                transaction.average_price_after,
                                true
                              )}
                            </strong>
                          </span>
                        </div>

                        <button
                          type="button"
                          style={{
                            ...styles.undoButton,
                            opacity:
                              canUndo
                                ? 1
                                : 0.45,
                            cursor:
                              canUndo
                                ? "pointer"
                                : "not-allowed",
                          }}
                          disabled={
                            !canUndo ||
                            undoingTransactionId ===
                              transaction.id
                          }
                          onClick={() =>
                            undoTransaction(
                              transaction
                            )
                          }
                          title={
                            canUndo
                              ? "Annuler la dernière transaction"
                              : "Seule la transaction la plus récente peut être annulée"
                          }
                        >
                          {undoingTransactionId ===
                          transaction.id
                            ? "Annulation..."
                            : canUndo
                            ? "Annuler cette transaction"
                            : "Transaction verrouillée"}
                        </button>
                      </div>
                    );
                  }
                )}
              </div>
            )}

            {historyMessage && (
              <div
                style={
                  styles.purchaseMessage
                }
              >
                {historyMessage}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

const responsiveCss = `
  * { box-sizing: border-box; }
  body { margin: 0; background: #020807; }
  button, input { font: inherit; }
  input::placeholder { color: #6f7773; opacity: 1; }
  input:focus { border-color: rgba(94, 219, 54, .78) !important; box-shadow: 0 0 0 3px rgba(66, 210, 38, .10), 0 0 28px rgba(38, 191, 30, .07); }
  button { transition: transform .18s ease, filter .18s ease, border-color .18s ease, background .18s ease; }
  button:hover { filter: brightness(1.08); }
  button:active { transform: translateY(1px); }
  .ld-strategy-label-mobile { display: none; }
  .ld-crypto-card[data-test="true"] { border: 1px dashed rgba(241,201,76,.85) !important; }
  .ld-crypto-card[data-test="true"]::before { content: "POSITION DE TEST"; display: block; margin-bottom: 8px; color: #f1c94c; font-size: 11px; font-weight: 900; letter-spacing: .8px; }
  .ld-header-tagline {
    margin: 0;
    color: #efd08a;
    font-size: 20px;
    font-weight: 800;
    letter-spacing: .2px;
    line-height: 1.3;
  }
  .ld-summary-profit-card { grid-column: 1 / -1 !important; }
  .ld-summary-realized-card { grid-column: auto !important; }
  .ld-summary-usdc-card { grid-column: auto !important; }
  .ld-header {
    align-items: stretch !important;
    flex-direction: column !important;
    gap: 10px !important;
  }
  .ld-header-actions {
    width: 100% !important;
    display: flex !important;
    align-items: center !important;
    justify-content: space-between !important;
    gap: 12px !important;
    order: 1 !important;
  }
  .ld-logo-frame { order: 1 !important; }
  .ld-alert-center {
    order: 2 !important;
    margin-left: auto !important;
  }
  .ld-header-copy {
    width: 100% !important;
    order: 2 !important;
    text-align: center !important;
  }


  @media (max-width: 720px) {
    .ld-page { padding: 18px 12px 36px !important; }
    .ld-header {
      align-items: stretch !important;
      flex-direction: column !important;
      gap: 10px !important;
      margin-bottom: 22px !important;
    }
    .ld-header-actions {
      width: 100% !important;
      display: flex !important;
      align-items: center !important;
      justify-content: space-between !important;
      gap: 12px !important;
      order: 1 !important;
    }
    .ld-logo-frame {
      order: 1 !important;
    }
    .ld-alert-center {
      order: 2 !important;
      margin-left: auto !important;
    }
    .ld-header-copy {
      width: 100% !important;
      order: 2 !important;
      text-align: center !important;
    }
    .ld-header-tagline {
      margin: 2px 0 0 !important;
      font-size: 16px !important;
    }
    .ld-performance { padding: 18px 14px !important; min-height: 138px !important; }
    .ld-add-section { padding: 18px 14px !important; }
    .ld-form-grid { grid-template-columns: 1fr !important; }
    .ld-card-grid { grid-template-columns: 1fr !important; }
    .ld-summary-grid { grid-template-columns: repeat(2, minmax(0, 1fr)) !important; }
    .ld-summary-chart-grid {
  grid-template-columns: repeat(6, minmax(0, 1fr)) !important;
}
    .ld-card-grid {
      width: 100% !important;
      min-width: 0 !important;
      gap: 12px !important;
    }

    .ld-crypto-card {
      width: 100% !important;
      max-width: 100% !important;
      min-width: 0 !important;
      padding: 12px !important;
      border-radius: 16px !important;
      overflow: hidden !important;
    }

    .ld-card-header {
      align-items: center !important;
      gap: 6px !important;
      min-width: 0 !important;
    }

    .ld-token-identity {
      flex: 1 1 auto !important;
      min-width: 0 !important;
      gap: 8px !important;
    }

    .ld-token-logo {
      width: 40px !important;
      height: 40px !important;
      flex: 0 0 40px !important;
    }

    .ld-card-title {
      max-width: 100% !important;
      font-size: 17px !important;
      line-height: 1.15 !important;
    }

    .ld-card-symbol {
      margin-top: 2px !important;
      font-size: 10px !important;
    }

    .ld-change-badge {
      padding: 6px 7px !important;
      font-size: 11px !important;
      white-space: nowrap !important;
    }

    .ld-price-block {
      margin: 8px 0 9px !important;
      gap: 2px !important;
    }

    .ld-price-label,
    .ld-profit-label {
      font-size: 11px !important;
    }

    .ld-current-price {
      font-size: 22px !important;
      line-height: 1.15 !important;
      overflow-wrap: anywhere !important;
    }

    .ld-data-rows {
      gap: 4px !important;
    }

    .ld-data-line {
      gap: 6px !important;
      min-width: 0 !important;
    }

    .ld-line-label {
      flex: 1 1 auto !important;
      min-width: 0 !important;
      font-size: 12px !important;
    }

    .ld-line-value {
      flex: 0 1 58% !important;
      min-width: 0 !important;
      font-size: 12px !important;
      overflow-wrap: anywhere !important;
    }

    .ld-profit-box {
      align-items: center !important;
      gap: 8px !important;
      margin-top: 8px !important;
      padding-top: 8px !important;
    }

    .ld-profit-value {
      font-size: 17px !important;
      overflow-wrap: anywhere !important;
    }

    .ld-card-performance {
      flex-shrink: 0 !important;
      font-size: 15px !important;
      white-space: nowrap !important;
    }

    .ld-strategy-label-desktop {
      display: none !important;
    }

    .ld-strategy-label-mobile {
      display: inline !important;
    }

    .ld-strategy-top-row {
      gap: 6px !important;
    }

    .ld-strategy-label {
      gap: 4px !important;
      font-size: 11px !important;
    }

    .ld-strategy-controls {
      gap: 4px !important;
    }

    .ld-strategy-choice {
      gap: 4px !important;
      padding: 6px 7px !important;
      border-radius: 7px !important;
      flex: 0 1 auto !important;
    }

    .ld-strategy-checkbox {
      width: 16px !important;
      height: 16px !important;
      font-size: 11px !important;
    }

    .ld-strategy-choice-text {
      font-size: 12px !important;
      white-space: nowrap !important;
    }

    .ld-card-actions {
      grid-template-columns: repeat(auto-fit, minmax(70px, 1fr)) !important;
      gap: 6px !important;
      margin-top: 8px !important;
    }

    .ld-card-action {
      width: 100% !important;
      min-width: 0 !important;
      padding: 8px 5px !important;
      font-size: 12px !important;
      line-height: 1.15 !important;
      white-space: nowrap !important;
    }
  }

  @media (max-width: 400px) {
    .ld-compact-price { font-size: 19px !important; }
  }

  @media (max-width: 500px) {
    .ld-logo-frame {
      width: 82px !important;
      height: 82px !important;
      border-radius: 18px !important;
    }
    .ld-header-tagline {
      font-size: 15px !important;
    }
    .ld-crypto-card { padding: 11px !important; }
    .ld-card-action { font-size: 12px !important; padding-inline: 4px !important; }

    .ld-summary-grid strong {
      font-size: 15px !important;
      white-space: nowrap !important;
    }

    .ld-trader-modal {
      width: calc(100vw - 20px) !important;
      max-width: calc(100vw - 20px) !important;
      box-sizing: border-box !important;
      padding: 14px !important;
      border-radius: 16px !important;
    }

    .ld-trader-title-row {
      gap: 10px !important;
      margin-bottom: 12px !important;
    }

    .ld-trader-levels-panel {
      padding: 9px !important;
    }

    .ld-trader-level-row {
      grid-template-columns: 38px minmax(0, 1fr) minmax(68px, .8fr) minmax(82px, .9fr) !important;
      gap: 6px !important;
      padding: 9px 7px !important;
    }

    .ld-trader-level-index {
      font-size: 10px !important;
    }

    .ld-trader-field-label {
      font-size: 9px !important;
    }

    .ld-trader-level-input {
      min-height: 38px !important;
      padding: 9px 8px !important;
      font-size: 12px !important;
    }

    .ld-trader-percent-input {
      padding-right: 24px !important;
    }

    .ld-trader-quantity {
      font-size: 12px !important;
    }

    .ld-trader-summary {
      padding: 9px !important;
    }

    .ld-trader-actions {
      gap: 8px !important;
    }
  }
`;

const styles = {
  page: {
    minHeight: "100vh",
    padding: "26px 18px 54px",
    background:
      "radial-gradient(circle at 18% -10%, rgba(18, 85, 57, 0.20), transparent 34%), radial-gradient(circle at 90% 7%, rgba(190, 137, 28, 0.07), transparent 28%), linear-gradient(180deg, #010706 0%, #020908 48%, #010504 100%)",
    color: "#f5f7f4",
    fontFamily:
      "Inter, system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif",
  },

  container: {
    width: "100%",
    maxWidth: 1180,
    margin: "0 auto",
  },

  header: {
    display: "flex",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 24,
    marginBottom: 28,
    padding: "0 2px",
  },

  headerCopy: {
    minWidth: 0,
  },

  eyebrow: {
    margin: "0 0 8px",
    color: "#56c23d",
    fontSize: 13,
    fontWeight: 900,
    letterSpacing: 1.25,
    textTransform: "uppercase",
  },

  title: {
    margin: 0,
    fontSize: "clamp(38px, 7vw, 58px)",
    lineHeight: 0.98,
    letterSpacing: -1.8,
    background:
      "linear-gradient(95deg, #ffcf57 0%, #d89a20 42%, #f8ead0 94%)",
    WebkitBackgroundClip: "text",
    backgroundClip: "text",
    color: "transparent",
    textShadow:
      "0 0 26px rgba(223, 164, 42, 0.09)",
  },

  subtitle: {
    margin: "14px 0 0",
    color: "#b7bab7",
    fontSize: 17,
    fontWeight: 500,
  },

  logoFrame: {
    width: 132,
    height: 132,
    flexShrink: 0,
    padding: 0,
    overflow: "hidden",
    border:
      "1px solid rgba(213, 167, 75, 0.66)",
    borderRadius: 28,
    background:
      "linear-gradient(145deg, rgba(17, 73, 47, .28), rgba(2, 8, 7, .96))",
    boxShadow:
      "0 20px 50px rgba(0,0,0,.38), 0 0 28px rgba(206,151,44,.08)",
  },

  brandLogo: {
    width: "100%",
    height: "100%",
    objectFit: "cover",
    display: "block",
  },
  headerActions: {
    display: "flex",
    alignItems: "center",
    justifyContent: "flex-end",
    gap: 14,
    flexShrink: 0,
  },

  alertCenter: {
    position: "relative",
    zIndex: 60,
  },

  alertButton: {
    position: "relative",
    width: 48,
    height: 48,
    display: "grid",
    placeItems: "center",
    padding: 0,
    border:
      "1px solid rgba(213,167,75,.42)",
    borderRadius: "50%",
    background:
      "linear-gradient(145deg, rgba(15,48,34,.96), rgba(3,15,11,.98))",
    color: "#f4d98f",
    cursor: "pointer",
    boxShadow:
      "0 12px 30px rgba(0,0,0,.28)",
  },

  alertBell: {
    fontSize: 21,
    lineHeight: 1,
  },

  alertBadge: {
    position: "absolute",
    top: -6,
    right: -6,
    minWidth: 23,
    height: 23,
    display: "grid",
    placeItems: "center",
    padding: "0 5px",
    border:
      "2px solid #04100d",
    borderRadius: 999,
    background: "#ef4444",
    color: "#ffffff",
    fontSize: 11,
    fontWeight: 950,
    lineHeight: 1,
    boxShadow:
      "0 0 12px rgba(239,68,68,.38)",
  },

  alertPanel: {
    position: "absolute",
    top: 58,
    right: 0,
    width:
      "min(370px, calc(100vw - 36px))",
    maxHeight: 430,
    overflowY: "auto",
    padding: 14,
    border:
      "1px solid rgba(213,167,75,.42)",
    borderRadius: 16,
    background: "#04100d",
    boxShadow:
      "0 24px 70px rgba(0,0,0,.72)",
  },

  alertPanelHeader: {
    display: "flex",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 12,
    marginBottom: 12,
    paddingBottom: 10,
    borderBottom:
      "1px solid rgba(82,99,89,.45)",
  },

  alertPanelTitle: {
    display: "block",
    color: "#efd08a",
    fontSize: 17,
  },

  alertPanelCount: {
    display: "block",
    marginTop: 3,
    color: "#89938c",
    fontSize: 11,
    fontWeight: 700,
  },

  alertList: {
    display: "flex",
    flexDirection: "column",
    gap: 9,
  },

  alertItem: {
    display: "flex",
    alignItems: "flex-start",
    justifyContent: "space-between",
    gap: 10,
    padding: 11,
    border:
      "1px solid rgba(76,89,81,.55)",
    borderRadius: 11,
    background:
      "rgba(3,20,14,.92)",
  },

  alertItemContent: {
    minWidth: 0,
    flex: 1,
  },

  alertItemTop: {
    display: "flex",
    alignItems: "center",
    flexWrap: "wrap",
    gap: 7,
  },

  alertItemTitle: {
    fontSize: 14,
    fontWeight: 900,
  },

  alertType: {
    padding: "3px 6px",
    borderRadius: 999,
    background:
      "rgba(255,255,255,.06)",
    color: "#9ca69f",
    fontSize: 9,
    fontWeight: 900,
    letterSpacing: 0.5,
  },

  alertMessage: {
    display: "block",
    marginTop: 5,
    color: "#d8ded9",
    fontSize: 12,
    fontWeight: 700,
    lineHeight: 1.4,
  },

  alertPrices: {
    display: "block",
    marginTop: 5,
    color: "#88948c",
    fontSize: 11,
    lineHeight: 1.4,
  },

  alertDismissButton: {
    width: 30,
    height: 30,
    flexShrink: 0,
    display: "grid",
    placeItems: "center",
    padding: 0,
    border:
      "1px solid rgba(239,68,68,.38)",
    borderRadius: 8,
    background:
      "rgba(239,68,68,.08)",
    color: "#fda4af",
    fontSize: 20,
    lineHeight: 1,
    cursor: "pointer",
  },

  alertEmpty: {
    padding: "20px 10px",
    color: "#89938c",
    fontSize: 13,
    textAlign: "center",
  },
  liveBadge: {
    display: "none",
  },

  liveDot: {
    display: "none",
  },

  performanceTopCard: {
    display: "flex",
    flexDirection: "column",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    minHeight: 160,
    marginBottom: 24,
    padding: "22px",
    border:
      "1px solid rgba(200, 151, 56, 0.72)",
    borderRadius: 21,
    background:
      "radial-gradient(circle at 50% 18%, rgba(25, 119, 68, .16), transparent 54%), linear-gradient(135deg, rgba(4, 31, 23, .84), rgba(2, 11, 10, .95))",
    boxShadow:
      "inset 0 1px 0 rgba(255,255,255,.025), 0 22px 55px rgba(0,0,0,.28)",
    textAlign: "center",
  },

  performanceTopLabel: {
    color: "#5fc847",
    fontSize: 14,
    fontWeight: 900,
    textTransform: "uppercase",
    letterSpacing: 0.75,
  },

  performanceTopValue: {
    fontSize:
      "clamp(34px, 7vw, 48px)",
    lineHeight: 1.05,
    textShadow:
      "0 0 22px rgba(77, 211, 54, .22)",
  },

  performanceTopDescription: {
    color: "#c0c3c0",
    fontSize: 14,
    fontWeight: 550,
  },

  addSection: {
    position: "relative",
    padding: 24,
    marginBottom: 18,
    border:
      "1px solid rgba(97, 105, 100, .48)",
    borderRadius: 21,
    background:
      "linear-gradient(145deg, rgba(5, 17, 15, .98), rgba(3, 11, 10, .96))",
    boxShadow:
      "inset 0 1px 0 rgba(255,255,255,.018), 0 22px 60px rgba(0,0,0,.27)",
  },

  sectionHeading: {
    display: "flex",
    justifyContent: "space-between",
    alignItems: "center",
    gap: 16,
    marginBottom: 18,
  },

  sectionTitleRow: {
    display: "flex",
    alignItems: "center",
    gap: 15,
  },

  addIcon: {
    width: 43,
    height: 43,
    display: "grid",
    placeItems: "center",
    flexShrink: 0,
    border: "2px solid #58c83e",
    borderRadius: "50%",
    color: "#5ed446",
    fontSize: 31,
    fontWeight: 500,
    lineHeight: 1,
    boxShadow:
      "0 0 18px rgba(75, 208, 51, .11)",
  },

  sectionTitle: {
    margin: 0,
    fontSize: 23,
    color: "#f2d493",
    letterSpacing: -0.25,
  },

  sectionDescription: {
    margin: "5px 0 0",
    color: "#a7aaa7",
    fontSize: 14,
  },

  searchWrapper: {
    position: "relative",
    zIndex: 20,
  },

  label: {
    display: "block",
    marginBottom: 8,
    color: "#55c33d",
    fontSize: 13,
    fontWeight: 900,
  },

  input: {
    width: "100%",
    boxSizing: "border-box",
    padding: "16px 17px",
    border:
      "1px solid rgba(78, 92, 84, .56)",
    borderRadius: 12,
    outline: "none",
    background:
      "rgba(1, 8, 7, .95)",
    color: "#f3f5f2",
    fontSize: 16,
    boxShadow:
      "inset 0 0 0 1px rgba(191,145,58,.025)",
    transition: "all .2s ease",
  },

  searchStatus: {
    marginTop: 8,
    color: "#9aa19c",
    fontSize: 13,
  },

  resultsBox: {
    position: "absolute",
    top: "calc(100% + 8px)",
    left: 0,
    right: 0,
    maxHeight: 390,
    overflowY: "auto",
    padding: 7,
    border:
      "1px solid rgba(88, 200, 62, .35)",
    borderRadius: 14,
    background: "#03100d",
    boxShadow:
      "0 25px 70px rgba(0,0,0,.68)",
  },

  resultButton: {
    width: "100%",
    display: "flex",
    alignItems: "center",
    gap: 12,
    padding: 11,
    border: "none",
    borderRadius: 10,
    background: "transparent",
    color: "#f8faf8",
    cursor: "pointer",
    textAlign: "left",
  },

  resultLogo: {
    width: 38,
    height: 38,
    borderRadius: "50%",
  },

  resultText: {
    minWidth: 0,
    display: "flex",
    flexDirection: "column",
    gap: 3,
    flex: 1,
  },

  resultName: {
    overflow: "hidden",
    textOverflow: "ellipsis",
    whiteSpace: "nowrap",
    fontSize: 15,
  },

  resultSymbol: {
    color: "#6fcf58",
    fontSize: 12,
    fontWeight: 800,
  },

  rank: {
    color: "#778079",
    fontSize: 12,
    whiteSpace: "nowrap",
  },

  selectedToken: {
    display: "flex",
    alignItems: "center",
    gap: 12,
    marginTop: 14,
    padding: 13,
    border:
      "1px solid rgba(86, 198, 63, .45)",
    borderRadius: 13,
    background:
      "rgba(29, 112, 56, .13)",
  },

  selectedLogo: {
    width: 42,
    height: 42,
    borderRadius: "50%",
  },

  selectedName: {
    display: "block",
    fontSize: 16,
  },

  selectedSymbol: {
    display: "block",
    marginTop: 3,
    color: "#75cf63",
    fontSize: 12,
  },

  formGrid: {
    display: "grid",
    gridTemplateColumns:
      "repeat(2, minmax(0, 1fr))",
    gap: 16,
    marginTop: 17,
  },

  addButton: {
    width: "100%",
    marginTop: 18,
    padding: "16px 20px",
    border:
      "1px solid rgba(104, 234, 68, .55)",
    borderRadius: 12,
    background:
      "linear-gradient(180deg, #51d53c 0%, #21aa24 52%, #178d1f 100%)",
    color: "#031006",
    fontSize: 17,
    fontWeight: 950,
    boxShadow:
      "inset 0 1px 0 rgba(255,255,255,.22), 0 13px 32px rgba(35, 175, 39, .17)",
    cursor: "pointer",
  },

  message: {
    marginBottom: 18,
    padding: "13px 16px",
    border:
      "1px solid rgba(84, 199, 61, .36)",
    borderRadius: 13,
    background:
      "rgba(28, 104, 51, .19)",
    color: "#bdecb3",
    fontSize: 14,
    fontWeight: 700,
  },

  portfolioSection: {
    marginTop: 24,
  },

  cardGrid: {
    display: "grid",
    gridTemplateColumns:
      "repeat(auto-fit, minmax(300px, 1fr))",
    gap: 16,
  },

  cryptoCard: {
    padding: 14,
    border:
      "1px solid rgba(76, 89, 81, .55)",
    borderRadius: 18,
    background:
      "linear-gradient(145deg, rgba(4,18,14,.97), rgba(2,10,8,.97))",
    boxShadow:
      "0 18px 45px rgba(0,0,0,.25)",
  },

  cardHeader: {
    display: "flex",
    alignItems: "flex-start",
    justifyContent: "space-between",
    gap: 12,
  },

  tokenIdentity: {
    display: "flex",
    alignItems: "center",
    gap: 12,
    minWidth: 0,
  },

  tokenLogo: {
    width: 48,
    height: 48,
    borderRadius: "50%",
    border:
      "1px solid rgba(214,166,68,.25)",
  },

  logoPlaceholder: {
    width: 48,
    height: 48,
    display: "grid",
    placeItems: "center",
    borderRadius: "50%",
    background: "#10271d",
    color: "#e5bd61",
    fontSize: 20,
    fontWeight: 900,
  },

  cardTitle: {
    margin: 0,
    overflow: "hidden",
    textOverflow: "ellipsis",
    fontSize: 20,
    whiteSpace: "nowrap",
    color: "#f1d18a",
  },

  cardSymbol: {
    display: "block",
    marginTop: 4,
    color: "#77827b",
    fontSize: 12,
    fontWeight: 900,
    textTransform: "uppercase",
  },

  changeBadge: {
    flexShrink: 0,
    padding: "7px 9px",
    borderRadius: 9,
    fontSize: 12,
    fontWeight: 900,
  },

  priceBlock: {
    display: "flex",
    flexDirection: "column",
    gap: 5,
    margin: "20px 0",
  },

  priceLabel: {
    color: "#8e9891",
    fontSize: 12,
    fontWeight: 700,
  },

  currentPrice: {
    fontSize: 26,
    color: "#f5f6f4",
  },

  dataRows: {
    display: "flex",
    flexDirection: "column",
    gap: 10,
  },

  line: {
    display: "flex",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 12,
  },

  lineLabel: {
    color: "#929a95",
    fontSize: 14,
  },

  lineValue: {
    color: "#e0e5e1",
    fontSize: 14,
    textAlign: "right",
  },

  profitBox: {
    display: "flex",
    alignItems: "flex-end",
    justifyContent: "space-between",
    gap: 14,
    marginTop: 17,
    paddingTop: 16,
    borderTop:
      "1px solid rgba(78,91,83,.5)",
  },

  profitLabel: {
    display: "block",
    marginBottom: 5,
    color: "#8e9891",
    fontSize: 12,
  },

  profitValue: {
    display: "block",
    fontSize: 20,
  },

  performance: {
    fontSize: 17,
  },
    strategyBox: {
    marginTop: 10,
  },

  strategyTopRow: {
  display: "grid",
  gridTemplateColumns: "minmax(0, 1fr) auto",
  alignItems: "center",
  gap: 8,
},

strategyLabel: {
  display: "flex",
  alignItems: "center",
  gap: 5,
  minWidth: 0,
  whiteSpace: "nowrap",
  color: "#aeb7b0",
  fontSize: 11,
  fontWeight: 700,
},

strategyInfo: {
  width: 16,
  height: 16,
  display: "inline-grid",
  placeItems: "center",
  flexShrink: 0,
  borderRadius: "50%",
  background: "#52758a",
  color: "#dcecf5",
  fontSize: 10,
  fontWeight: 900,
  lineHeight: 1,
},

strategyControls: {
  display: "flex",
  alignItems: "center",
  justifyContent: "flex-end",
  gap: 5,
  flexShrink: 0,
},

strategyChoice: {
  display: "flex",
  alignItems: "center",
  justifyContent: "center",
  gap: 5,
  flexShrink: 0,
  padding: "6px 7px",
  boxSizing: "border-box",
  border:
    "1px solid rgba(76,89,81,.62)",
  borderRadius: 8,
  background:
    "rgba(2,12,9,.76)",
  color: "#d7ddd8",
  cursor: "pointer",
  fontSize: 13,
  lineHeight: 1,
},

strategyChoiceActive: {
  border:
    "1px solid rgba(42,220,82,.85)",
  background:
    "rgba(18,83,42,.22)",
  boxShadow:
    "0 0 10px rgba(42,220,82,.12)",
},

strategyCheckbox: {
  width: 16,
  height: 16,
  display: "grid",
  placeItems: "center",
  flexShrink: 0,
  border:
    "1px solid rgba(108,123,114,.78)",
  borderRadius: 3,
  background:
    "rgba(2,12,9,.88)",
  color: "#031006",
  fontSize: 11,
  fontWeight: 950,
  lineHeight: 1,
},

strategyCheckboxActive: {
  border:
    "1px solid rgba(43,235,91,.95)",
  background: "#25df62",
  color: "#022b10",
  boxShadow:
    "0 0 9px rgba(37,223,98,.28)",
},

strategyChoiceText: {
  display: "flex",
  alignItems: "center",
  minWidth: 0,
  whiteSpace: "nowrap",
  lineHeight: 1,
},

  strategyEyeButton: {
    width: 38,
    minWidth: 38,
    display: "grid",
    placeItems: "center",
    padding: 0,
    border:
      "1px solid rgba(89,112,99,.68)",
    borderRadius: 8,
    background:
      "rgba(3,16,12,.92)",
    color: "#e8efea",
    fontSize: 17,
    opacity: 1,
    cursor: "default",
  },

  strategyLevelsBox: {
    marginTop: 8,
    padding: "6px 8px",
    border:
      "1px solid rgba(36,133,64,.52)",
    borderLeft:
      "4px solid #23df62",
    borderRadius: 8,
    background:
      "rgba(3,24,15,.72)",
  },

  strategyLevelsTitle: {
    display: "flex",
    alignItems: "center",
    gap: 6,
    marginBottom: 8,
    color: "#bfc7c1",
    fontSize: 11,
    fontWeight: 750,
  },

  strategyHoldLevels: {
    display: "grid",
    gridTemplateColumns:
      "repeat(3, minmax(0, 1fr))",
    gap: 7,
  },

  strategyHoldLevel: {
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    gap: 7,
    minWidth: 0,
    padding: "8px 7px",
    border:
      "1px solid rgba(35,118,61,.45)",
    borderRadius: 7,
    background:
      "rgba(2,15,10,.82)",
    color: "#e2e8e3",
    fontSize: 11,
  },

  strategyDot: {
    width: 18,
    height: 18,
    flexShrink: 0,
    borderRadius: "50%",
    boxShadow:
      "0 0 8px rgba(255,255,255,.08)",
  },

  strategyTradeLevels: {
    display: "grid",
    gridTemplateColumns:
      "repeat(4, minmax(0, 1fr))",
    gap: 6,
  },

  compactHeader: {
    display: "flex",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 10,
    padding: "4px 0 14px",
  },

  compactLogo: {
    width: 40,
    height: 40,
    flexShrink: 0,
    borderRadius: "50%",
    objectFit: "cover",
  },

  compactTitle: {
    margin: 0,
    overflow: "hidden",
    textOverflow: "ellipsis",
    whiteSpace: "nowrap",
    fontSize: 16,
    color: "#f1d18a",
  },

  compactName: {
    display: "block",
    marginTop: 1,
    overflow: "hidden",
    textOverflow: "ellipsis",
    whiteSpace: "nowrap",
    color: "#77827b",
    fontSize: 11,
    fontWeight: 700,
  },

  compactPriceBlock: {
    textAlign: "right",
    flexShrink: 0,
  },

  compactPrice: {
    display: "block",
    fontSize: 21,
    lineHeight: 1.15,
    color: "#f5f6f4",
    whiteSpace: "nowrap",
  },

  compactSubline: {
    marginTop: 2,
    fontSize: 11,
    fontWeight: 700,
    whiteSpace: "nowrap",
  },

  compactStats: {
    display: "grid",
    gridTemplateColumns: "repeat(2, minmax(0, 1fr))",
    columnGap: 16,
    rowGap: 4,
    paddingTop: 12,
    paddingInline: 11,
    borderTop: "1px solid rgba(78,91,83,.45)",
  },

  compactStat: {
    display: "flex",
    justifyContent: "space-between",
    alignItems: "baseline",
    gap: 6,
    padding: "3px 0",
    minWidth: 0,
  },

  compactStatLabel: {
    color: "#8e9891",
    fontSize: 12,
    whiteSpace: "nowrap",
  },

  compactStatValue: {
    color: "#eef3ef",
    fontSize: 13,
    textAlign: "right",
    whiteSpace: "nowrap",
  },

  compactResultRow: {
    display: "grid",
    gridTemplateColumns: "minmax(0, 1fr) auto",
    gap: 8,
    marginTop: 7,
  },

  compactResultBox: {
    padding: "9px 10px",
    borderRadius: 8,
    border: "1px solid",
    textAlign: "left",
  },

  compactResultUp: {
    background: "rgba(74,222,128,.08)",
    borderColor: "rgba(74,222,128,.25)",
  },

  compactResultDown: {
    background: "rgba(251,113,133,.08)",
    borderColor: "rgba(251,113,133,.25)",
  },

  compactResultPercent: {
    display: "grid",
    placeItems: "center",
    minWidth: 92,
  },

  compactResultLabel: {
    color: "#8e9891",
    fontSize: 12,
  },

  compactResultValue: {
    display: "block",
    fontSize: 15,
    whiteSpace: "nowrap",
  },

  compactBadges: {
    display: "flex",
    flexWrap: "wrap",
    justifyContent: "flex-end",
    gap: 4,
  },

  liquidityLine: {
    marginTop: 7,
    padding: "6px 8px",
    borderRadius: 6,
    border: "1px solid rgba(110,150,230,.45)",
    background: "rgba(20,32,60,.55)",
    color: "#c9d6f5",
    fontSize: 12,
    lineHeight: 1.45,
    textAlign: "left",
  },

  liquidityLineNear: {
    border: "1px solid rgba(255,213,42,.9)",
  },

  majorBox: {
    marginTop: 8,
    padding: "7px 9px",
    border: "1px solid rgba(78,91,83,.55)",
    borderRadius: 8,
    background: "rgba(3,15,11,.65)",
    textAlign: "left",
  },

  majorTitle: {
    marginBottom: 4,
    color: "#9aa69f",
    fontSize: 11,
    fontWeight: 700,
  },

  majorRow: {
    display: "grid",
    gridTemplateColumns: "62px minmax(0, 1fr)",
    gap: 6,
    padding: "3px 0",
    alignItems: "start",
  },

  majorSide: {
    fontSize: 12,
    fontWeight: 700,
    whiteSpace: "nowrap",
  },

  majorValues: {
    display: "flex",
    flexWrap: "wrap",
    columnGap: 10,
    rowGap: 2,
    fontSize: 12,
    color: "#e6ece8",
  },

  majorValue: {
    fontWeight: 700,
    whiteSpace: "nowrap",
  },

  majorPercent: {
    color: "#7f8c85",
    fontWeight: 600,
    fontSize: 11,
  },

  priceTrust: {
    marginTop: 2,
    fontSize: 10,
    fontWeight: 700,
  },

  autoTrendBadge: {
    padding: "3px 8px",
    border: "1px solid",
    borderRadius: 6,
    fontSize: 10,
    fontWeight: 850,
    whiteSpace: "nowrap",
  },

  autoLevelsGrid: {
    display: "grid",
    gridTemplateColumns:
      "76px minmax(0, 1fr) minmax(0, 1fr)",
    alignItems: "center",
    gap: 4,
  },

  autoLevelsHead: {
    textAlign: "center",
    fontSize: 11,
    fontWeight: 850,
  },

  autoRowLabel: {
    display: "flex",
    alignItems: "center",
    gap: 6,
    minWidth: 0,
    color: "#bfc7c1",
    fontSize: 11,
    fontWeight: 700,
    whiteSpace: "nowrap",
  },

  autoDot: {
    width: 10,
    height: 10,
    flexShrink: 0,
    borderRadius: "50%",
  },

  autoLevelCell: {
    display: "block",
    padding: "5px 3px",
    border:
      "1px solid rgba(35,118,61,.45)",
    borderRadius: 7,
    background:
      "rgba(2,15,10,.82)",
    color: "#e2e8e3",
    fontSize: 13,
    fontWeight: 600,
    textAlign: "center",
    whiteSpace: "nowrap",
    overflow: "hidden",
    textOverflow: "ellipsis",
  },

  autoLiquidityCell: {
    border:
      "1px solid rgba(110,150,230,.55)",
    background:
      "rgba(20,32,60,.55)",
  },

  autoLevelCellReached: {
    border:
      "1px solid rgba(255,213,42,.95)",
    boxShadow:
      "0 0 10px rgba(255,213,42,.25)",
  },

  autoLevelsNote: {
    marginTop: 8,
    color: "#7f8c85",
    fontSize: 10,
    fontWeight: 600,
  },
  cardActions: {
    display: "grid",
    gridTemplateColumns:
      "repeat(auto-fit, minmax(70px, 1fr))",
    gap: 5,
    marginTop: 10,
  },

  editButton: {
    padding: "8px 4px",
    fontSize: 12,
    border:
      "1px solid rgba(87,199,63,.58)",
    borderRadius: 10,
    background:
      "rgba(38,117,53,.15)",
    color: "#81dc6d",
    fontWeight: 800,
    cursor: "pointer",
  },

  sellButton: {
    padding: "8px 4px",
    fontSize: 12,
    border:
      "1px solid rgba(251,113,133,.48)",
    borderRadius: 10,
    background:
      "rgba(190,24,93,.10)",
    color: "#fda4af",
    fontWeight: 800,
    cursor: "pointer",
  },

  historyButton: {
    padding: "8px 4px",
    fontSize: 12,
    border:
      "1px solid rgba(213,167,75,.45)",
    borderRadius: 10,
    background:
      "rgba(146,102,24,.10)",
    color: "#efd08a",
    fontWeight: 800,
    cursor: "pointer",
  },

  deleteButton: {
    padding: "8px 4px",
    fontSize: 12,
    border:
      "1px solid rgba(239,68,68,.4)",
    borderRadius: 10,
    background:
      "rgba(239,68,68,.09)",
    color: "#fda4af",
    fontWeight: 800,
    cursor: "pointer",
  },

  emptyState: {
    padding: "50px 20px",
    border:
      "1px dashed rgba(87,104,94,.62)",
    borderRadius: 18,
    background:
      "rgba(4,18,14,.55)",
    textAlign: "center",
  },

  emptyIcon: {
    width: 58,
    height: 58,
    display: "grid",
    placeItems: "center",
    margin: "0 auto 14px",
    borderRadius: "50%",
    background: "#10271d",
    color: "#dba93e",
    fontSize: 28,
    fontWeight: 900,
  },

  emptyTitle: {
    margin: 0,
    fontSize: 20,
    color: "#f1d18a",
  },

  emptyText: {
    maxWidth: 430,
    margin: "9px auto 0",
    color: "#929a95",
    fontSize: 14,
    lineHeight: 1.6,
  },

  bottomSummarySection: {
    marginTop: 28,
    padding: 22,
    border:
      "1px solid rgba(79,92,84,.55)",
    borderRadius: 20,
    background:
      "linear-gradient(145deg, rgba(4,18,14,.98), rgba(2,10,8,.98))",
    boxShadow:
      "0 22px 60px rgba(0,0,0,.24)",
  },

  bottomSummaryHeader: {
    display: "flex",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 16,
    marginBottom: 18,
  },

  visibilityButton: {
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    flexShrink: 0,
    padding: "10px 14px",
    border:
      "1px solid rgba(88,200,62,.36)",
    borderRadius: 999,
    background: "#0b2117",
    color: "#b9e9b0",
    fontSize: 13,
    fontWeight: 800,
    cursor: "pointer",
  },

  visibilityIcon: {
    fontSize: 16,
    lineHeight: 1,
  },

  summaryGrid: {
    display: "grid",
    gridTemplateColumns:
      "repeat(2, minmax(0, 1fr))",
    gap: 12,
  },

  summaryCard: {
    display: "flex",
    flexDirection: "column",
    gap: 6,
    padding: "14px 16px",
    minHeight: 105,
    justifyContent: "center",
    border:
      "1px solid rgba(76,89,81,.54)",
    borderRadius: 16,
    background:
      "rgba(3,15,11,.88)",
    boxShadow:
      "0 18px 45px rgba(0,0,0,.18)",
  },

  summaryLabel: {
    color: "#8e9891",
    fontSize: 13,
    fontWeight: 700,
    textTransform: "uppercase",
    letterSpacing: 0.7,
  },

  summaryValue: {
    color: "#f3d58e",
    fontSize: 26,
  },

  summarySecondary: {
    color: "#728078",
    fontSize: 14,
    fontWeight: 700,
  },

  euroSection: {
    display: "flex",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 20,
    marginTop: 22,
    padding: 22,
    border:
      "1px solid rgba(76,89,81,.5)",
    borderRadius: 18,
    background:
      "rgba(2,12,9,.8)",
  },

  euroLabel: {
    color: "#929a95",
    fontSize: 13,
    fontWeight: 700,
  },

  euroValue: {
    margin: "7px 0 0",
    fontSize: 27,
  },

  exchangeRate: {
    margin: "6px 0 0",
    color: "#6f7c74",
    fontSize: 12,
  },

  euroProfit: {
    textAlign: "right",
  },

  euroProfitValue: {
    display: "block",
    marginTop: 7,
    fontSize: 22,
  },

  modalOverlay: {
    position: "fixed",
    inset: 0,
    zIndex: 100,
    display: "grid",
    placeItems: "center",
    padding: 16,
    background:
      "rgba(0,6,4,.86)",
    backdropFilter: "blur(9px)",
  },

  modal: {
    width: "100%",
    maxWidth: 500,
    maxHeight: "90vh",
    overflowY: "auto",
    padding: 22,
    border:
      "1px solid rgba(197,148,54,.48)",
    borderRadius: 20,
    background: "#04100d",
    boxShadow:
      "0 30px 90px rgba(0,0,0,.72)",
  },

  modalHeader: {
    display: "flex",
    alignItems: "flex-start",
    justifyContent: "space-between",
    gap: 16,
    marginBottom: 18,
  },

  modalEyebrow: {
    margin: "0 0 4px",
    color: "#59c941",
    fontSize: 11,
    fontWeight: 900,
    letterSpacing: 1.2,
    textTransform: "uppercase",
  },

  modalTitle: {
    margin: 0,
    fontSize: 25,
    color: "#efd08a",
  },

  closeButton: {
    width: 38,
    height: 38,
    border:
      "1px solid rgba(82,99,89,.58)",
    borderRadius: 10,
    background: "#0c2218",
    color: "#f8faf8",
    fontSize: 25,
    lineHeight: 1,
    cursor: "pointer",
  },

  transactionTabs: {
    display: "grid",
    gridTemplateColumns:
      "1fr 1fr",
    gap: 8,
    marginBottom: 16,
  },

  transactionTab: {
    padding: "11px 14px",
    border:
      "1px solid rgba(78,91,83,.55)",
    borderRadius: 10,
    background: "#071813",
    color: "#9aa49d",
    fontWeight: 900,
    cursor: "pointer",
  },

  transactionTabActive: {
    borderColor:
      "rgba(74,222,128,.60)",
    background:
      "rgba(34,197,94,.13)",
    color: "#86efac",
  },

  transactionTabSaleActive: {
    borderColor:
      "rgba(251,113,133,.60)",
    background:
      "rgba(244,63,94,.12)",
    color: "#fda4af",
  },

  currentPositionBox: {
    display: "flex",
    flexDirection: "column",
    gap: 10,
    padding: 14,
    border:
      "1px solid rgba(77,91,82,.5)",
    borderRadius: 12,
    background: "#061712",
  },

  saleInformationBox: {
    marginTop: 17,
    padding: "12px 14px",
    border:
      "1px solid rgba(251,113,133,.32)",
    borderRadius: 12,
    background:
      "rgba(190,24,93,.07)",
    color: "#fecdd3",
    fontSize: 13,
    fontWeight: 700,
    lineHeight: 1.5,
  },

  modalFields: {
    display: "grid",
    gap: 14,
    marginTop: 17,
  },

  previewBox: {
    display: "flex",
    flexDirection: "column",
    gap: 5,
    marginTop: 17,
    padding: 14,
    border:
      "1px solid rgba(74,222,128,.4)",
    borderRadius: 12,
    background:
      "rgba(34,197,94,.08)",
  },

  previewLabel: {
    color: "#86efac",
    fontSize: 12,
    fontWeight: 700,
  },

  previewValue: {
    color: "#4ade80",
    fontSize: 22,
  },

  previewHint: {
    color: "#9aa49d",
    fontSize: 12,
    lineHeight: 1.45,
  },

  purchaseMessage: {
    marginTop: 16,
    padding: "12px 14px",
    border:
      "1px solid rgba(251,113,133,.45)",
    borderRadius: 11,
    background:
      "rgba(190,24,93,.10)",
    color: "#fecdd3",
    fontSize: 13,
    fontWeight: 700,
    lineHeight: 1.45,
  },

  modalActions: {
    display: "grid",
    gridTemplateColumns:
      "1fr 1fr",
    gap: 10,
    marginTop: 20,
  },

  cancelButton: {
    padding: "14px 16px",
    border:
      "1px solid rgba(80,97,87,.58)",
    borderRadius: 11,
    background: "#0c2218",
    color: "#dce4de",
    fontWeight: 800,
    cursor: "pointer",
  },

  confirmButton: {
    padding: "14px 16px",
    border: "none",
    borderRadius: 11,
    background:
      "linear-gradient(180deg,#51d53c,#1d9d23)",
    color: "#031006",
    fontWeight: 900,
    cursor: "pointer",
  },

  confirmSaleButton: {
    background:
      "linear-gradient(180deg,#fb7185,#be123c)",
    color: "#fff1f2",
  },

  historyList: {
    display: "flex",
    flexDirection: "column",
    gap: 12,
  },

  historyItem: {
    padding: 15,
    border:
      "1px solid rgba(77,91,82,.52)",
    borderRadius: 13,
    background: "#061712",
  },

  historyTopRow: {
    display: "flex",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 12,
    marginBottom: 12,
  },

  historyType: {
    padding: "6px 9px",
    borderRadius: 999,
    fontSize: 12,
    fontWeight: 900,
  },

  historyDate: {
    color: "#89938c",
    fontSize: 12,
    textAlign: "right",
  },

  historyDetails: {
    display: "grid",
    gridTemplateColumns:
      "repeat(2, minmax(0, 1fr))",
    gap: 8,
    color: "#aeb6b0",
    fontSize: 13,
    lineHeight: 1.45,
  },

  historyEmpty: {
    padding: "28px 18px",
    border:
      "1px dashed rgba(77,91,82,.62)",
    borderRadius: 13,
    color: "#9aa49d",
    textAlign: "center",
    lineHeight: 1.6,
  },

  undoButton: {
    width: "100%",
    marginTop: 13,
    padding: "10px 12px",
    border:
      "1px solid rgba(251,191,36,.42)",
    borderRadius: 9,
    background:
      "rgba(180,113,10,.10)",
    color: "#f5d58d",
    fontWeight: 800,
  },
};