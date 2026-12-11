import test from "node:test"; import assert from "node:assert";
import { buildManagementPlan, manualSlots } from "./managementEngine.js";
test("Conserver manuel : prix gardés, 10/20/30 % des tokens", () => {
  const p = buildManagementPlan({ mode:"hold", quantity:10, averagePrice:37.73, currentPrice:39.26, levels:{},
    manualPrices:{ sells:[60,80,100], reloads:[35,32,29] } });
  assert.deepEqual(p.sells.map(s=>[s.price,s.sharePercent,s.tokens]), [[60,10,1],[80,20,2],[100,30,3]]);
  assert.deepEqual(p.reloads.map(r=>[r.price,r.sharePercent]), [[35,10],[32,15],[29,20]]);
});
test("Trader manuel : 3 ventes 40/30/30, 1 rechargement 15 %", () => {
  const p = buildManagementPlan({ mode:"trade", quantity:10, averagePrice:10, currentPrice:11, levels:{},
    manualPrices:{ sells:[12.5,13.5,15], reloads:[9] } });
  assert.deepEqual(p.sells.map(s=>s.sharePercent), [40,30,30]);
  assert.equal(p.reloads.length, 1); assert.equal(p.reloads[0].sharePercent, 15);
});
test("Case vide ignorée", () => {
  const p = buildManagementPlan({ mode:"hold", quantity:10, averagePrice:10, currentPrice:11, levels:{},
    manualPrices:{ sells:[20,null,""], reloads:[] } });
  assert.deepEqual(p.sells.map(s=>s.price), [20,null,null]);
  assert.equal(p.sells[1].tokens, 2); assert.equal(p.reloads.length, 3);
});
test("Sans manuel : calcul auto inchangé", () => {
  const p = buildManagementPlan({ mode:"hold", quantity:10, averagePrice:37.73, currentPrice:39.26, levels:{} });
  assert.equal(p.sells.length, 3); assert.ok(Math.abs(p.sells[0].price-113.19)<0.01);
  assert.deepEqual(manualSlots("trade"), {sells:3, reloads:1});
});
