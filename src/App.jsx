import React, { useState, useCallback, useRef } from 'react';
import {
  fetchStockData, fetchCurrentQuote, fetchDailyReturns, fetchAllFredData,
  fetchFamaFrenchFactors, fetchQFactors, fetchDamodaranERP,
  computeMonthlyReturns, CREDIT_RATING_SPREADS, SYNTHETIC_RATING_TABLE,
} from './dataFetcher.js';
import {
  runFactorRegressions, bootstrapBetas, betasToKe, computeBMA,
  runICCFilters, computeICC, aggregateICC,
  computeConditionalBeta, computeConditionedERP, computeKd, computeKeBond,
  detectStressRegime, determineBlendWeights, blendKe, termStructureSplit,
  computeWACC, runMonteCarlo, applyOverlay,
} from './computeEngine.js';
import InputPanel from './components/InputPanel.jsx';
import Dashboard from './components/Dashboard.jsx';
import DiagnosticsPanel from './components/DiagnosticsPanel.jsx';
import OverlayPanel from './components/OverlayPanel.jsx';

const SECTORS = [
  'Technology', 'Healthcare', 'Financials', 'Consumer Discretionary',
  'Consumer Staples', 'Industrials', 'Energy', 'Materials',
  'Real Estate', 'Utilities', 'Communication Services',
];

const DEFAULT_INPUTS = {
  ticker: '',
  sector: 'Technology',
  creditRating: 'Not Rated',
  epsFY1: '', epsFY2: '', epsFY3: '', epsFY4: '', epsFY5: '',
  dpsFY1: '',
  ltg: '',
  analystCount: '',
  epsDispersion: '',
  revisionsUp: '', revisionsDown: '',
  bvps: '',
  totalDebt: '',
  interestExpense: '',
  ebit: '',
  effectiveTaxRate: '',
  bondYTM: '', cdsSpread: '',
  targetDV: '', customERP: '', shrinkage: '0.5',
  industryMedianROE: '',
};

export default function App() {
  const [inputs, setInputs] = useState(DEFAULT_INPUTS);
  const [fredKey, setFredKey] = useState('');
  const [showFredKey, setShowFredKey] = useState(false);
  const [status, setStatus] = useState({ stage: 'idle', message: '', progress: 0 });
  const [results, setResults] = useState(null);
  const [error, setError] = useState(null);
  const [activeTab, setActiveTab] = useState('dashboard');
  const [overlayScores, setOverlayScores] = useState({
    keyPerson: 0, regulatory: 0, concentration: 0,
    governance: 0, opacity: 0, esg: 0,
  });
  const abortRef = useRef(false);

  const updateInput = useCallback((field, value) => {
    setInputs(prev => ({ ...prev, [field]: value }));
  }, []);

  const runEngine = useCallback(async () => {
    if (!inputs.ticker) { setError('Please enter a ticker symbol'); return; }
    setError(null);
    setResults(null);
    abortRef.current = false;

    const log = (stage, message, progress) => {
      if (abortRef.current) throw new Error('Aborted');
      setStatus({ stage, message, progress });
    };

    try {
      // ═══════════════════════════════════════════════════════════════════
      // STEP 0: FETCH ALL DATA
      // ═══════════════════════════════════════════════════════════════════
      log('fetch', 'Fetching stock data from Yahoo Finance...', 5);
      const [monthlyPrices, quote, dailyReturns] = await Promise.all([
        fetchStockData(inputs.ticker, '10y', '1mo'),
        fetchCurrentQuote(inputs.ticker),
        fetchDailyReturns(inputs.ticker, 3),
      ]);

      const stockMonthlyReturns = computeMonthlyReturns(monthlyPrices);
      const currentPrice = quote.price;
      const marketCap = quote.marketCap || (currentPrice * (quote.sharesOutstanding || 1e9));

      log('fetch', 'Fetching FRED macro data...', 15);
      const fredData = await fetchAllFredData(fredKey || null);

      log('fetch', 'Fetching Fama-French factors...', 25);
      let ffData = null;
      let qData = null;
      try {
        [ffData, qData] = await Promise.all([
          fetchFamaFrenchFactors(),
          fetchQFactors(),
        ]);
      } catch (e) {
        console.warn('Factor fetch failed:', e);
      }

      log('fetch', 'Fetching Damodaran ERP...', 35);
      let damodaranERP = null;
      try {
        damodaranERP = await fetchDamodaranERP();
      } catch { /* use default */ }

      // Extract current macro data from FRED
      const rfCurrent = fredData?.DGS10?.[0]?.value / 100 || 0.042;
      const rf30y = fredData?.DGS30?.[0]?.value / 100 || 0.044;
      const baaYield = fredData?.BAA?.[0]?.value / 100 || 0.058;
      const aaaYield = fredData?.AAA?.[0]?.value / 100 || 0.048;
      const vix = fredData?.VIXCLS?.[0]?.value || 18;
      const tipsBreakeven = fredData?.T10YIE?.[0]?.value / 100 || 0.02;
      const baaAaaSpread = baaYield - aaaYield;

      // 20-year average of 10Y UST
      const dgs10History = fredData?.DGS10 || [];
      const last20yDGS10 = dgs10History.filter(d => {
        const y = parseInt(d.date);
        return y >= new Date().getFullYear() - 20;
      }).map(d => d.value / 100);
      const rfAvg20y = last20yDGS10.length > 0
        ? last20yDGS10.reduce((a, b) => a + b, 0) / last20yDGS10.length
        : 0.035;
      const rfNormalized = Math.max(rfAvg20y, rf30y);

      // Baa-Aaa spread history for percentile
      const baaHistory = fredData?.BAA?.map(d => d.value / 100) || [];
      const aaaHistory = fredData?.AAA?.map(d => d.value / 100) || [];
      const spreadHistory = baaHistory.map((b, i) => i < aaaHistory.length ? b - aaaHistory[i] : null).filter(v => v != null);

      const erp = parseFloat(inputs.customERP) / 100 || damodaranERP || 0.045;
      const shrinkage = parseFloat(inputs.shrinkage) || 0.5;

      const dataTimestamp = new Date().toISOString();
      const warnings = [];

      if (!fredData?.DGS10?.[0]) warnings.push({ field: 'Rf (10Y UST)', msg: 'Using default 4.2%' });
      if (!damodaranERP && !inputs.customERP) warnings.push({ field: 'ERP', msg: 'Using default 4.5%' });
      if (!ffData) warnings.push({ field: 'FF5 Factors', msg: 'Failed to fetch, BMA limited' });
      if (stockMonthlyReturns.length < 60) warnings.push({ field: 'Stock history', msg: `Only ${stockMonthlyReturns.length} months (60 preferred)` });

      // ═══════════════════════════════════════════════════════════════════
      // STEP 1: FACTOR BMA LAYER
      // ═══════════════════════════════════════════════════════════════════
      log('compute', 'Running factor regressions (Step 1/10)...', 40);
      let bmaResult = null;
      let regressions = null;

      if (ffData) {
        regressions = runFactorRegressions(stockMonthlyReturns, ffData, qData);
        if (regressions && !regressions.error) {
          log('compute', 'Bootstrapping betas (1000 draws × 4 models)...', 45);
          const bootstraps = bootstrapBetas(regressions);
          const { keDraws, ffPremia, qPremia } = betasToKe(bootstraps, ffData, qData, rfCurrent, erp, shrinkage);

          const bvps = parseFloat(inputs.bvps) || 0;
          const bookToMarket = bvps > 0 && currentPrice > 0 ? bvps / currentPrice : 0.5;
          const roe = parseFloat(inputs.epsFY1) && bvps > 0 ? parseFloat(inputs.epsFY1) / bvps : 0.12;
          const olsBeta = regressions.capm?.betas[0] || 1.0;

          bmaResult = computeBMA(keDraws, marketCap, bookToMarket, roe, olsBeta, inputs.sector);
          bmaResult.regressions = regressions;
          bmaResult.ffPremia = ffPremia;
          bmaResult.qPremia = qPremia;
        }
      }

      if (!bmaResult) {
        // Fallback: simple CAPM
        const fallbackBeta = 1.0;
        const fallbackKe = rfCurrent + fallbackBeta * erp;
        bmaResult = {
          mean: fallbackKe, std: 0.02, p5: fallbackKe - 0.03, p95: fallbackKe + 0.03,
          draws: Array(1000).fill(0).map(() => fallbackKe + (Math.random() - 0.5) * 0.04),
          bucket: { name: 'Default (fallback)', weights: [1, 0, 0, 0] },
          perModelKe: { capm: fallbackKe, ff5: null, qfactor: null, dcapm: null },
          regressions: null,
        };
        warnings.push({ field: 'BMA', msg: 'Factor data unavailable, using CAPM fallback' });
      }

      const keBMA = bmaResult.mean;

      // ═══════════════════════════════════════════════════════════════════
      // STEP 2: ICC LAYER
      // ═══════════════════════════════════════════════════════════════════
      log('compute', 'Computing Implied Cost of Capital (Step 2/10)...', 55);
      const parsedInputs = {
        epsFY1: parseFloat(inputs.epsFY1) || 0,
        epsFY2: parseFloat(inputs.epsFY2) || null,
        epsFY3: parseFloat(inputs.epsFY3) || null,
        epsFY4: parseFloat(inputs.epsFY4) || null,
        epsFY5: parseFloat(inputs.epsFY5) || null,
        dpsFY1: parseFloat(inputs.dpsFY1) || 0,
        ltg: parseFloat(inputs.ltg) || null,
        analystCount: inputs.analystCount ? parseInt(inputs.analystCount) : null,
        epsDispersion: parseFloat(inputs.epsDispersion) || null,
        revisionsUp: inputs.revisionsUp ? parseInt(inputs.revisionsUp) : null,
        revisionsDown: inputs.revisionsDown ? parseInt(inputs.revisionsDown) : null,
        bvps: parseFloat(inputs.bvps) || 0,
        totalDebt: parseFloat(inputs.totalDebt) || 0,
        interestExpense: parseFloat(inputs.interestExpense) || 0,
        ebit: parseFloat(inputs.ebit) || 0,
        effectiveTaxRate: parseFloat(inputs.effectiveTaxRate) / 100 || 0.21,
        bondYTM: parseFloat(inputs.bondYTM) || null,
        cdsSpread: parseFloat(inputs.cdsSpread) || null,
        creditRating: inputs.creditRating,
        industryMedianROE: parseFloat(inputs.industryMedianROE) / 100 || 0.12,
      };

      // Get 90-day price data for F3 filter
      const last90dPrices = monthlyPrices.slice(-4).map(p => p.price);

      const iccFilters = runICCFilters(parsedInputs, last90dPrices);
      let iccResult = { ke: null, spread: null, nSurviving: 0, methods: [], excluded: iccFilters.failures };

      if (!iccFilters.stockLevelKill && parsedInputs.epsFY1 > 0) {
        const iccMethods = computeICC(parsedInputs, currentPrice, rfCurrent, tipsBreakeven);
        iccResult = aggregateICC(iccMethods, iccFilters);
      } else if (parsedInputs.epsFY1 <= 0) {
        warnings.push({ field: 'ICC', msg: 'No EPS data provided, ICC layer skipped' });
      }

      const keICC = iccResult.ke;

      // ═══════════════════════════════════════════════════════════════════
      // STEP 3: CIRCUIT BREAKER
      // ═══════════════════════════════════════════════════════════════════
      log('compute', 'Circuit breaker check (Step 3/10)...', 60);
      let circuitBreakerTriggered = false;
      if (keBMA != null && keICC != null) {
        const divergence = Math.abs(keBMA - keICC);
        if (divergence > 0.03) {
          circuitBreakerTriggered = true;
          warnings.push({
            field: 'Circuit Breaker',
            msg: `|BMA − ICC| = ${(divergence * 10000).toFixed(0)} bps > 300 bps threshold`,
          });
        }
      }

      // ═══════════════════════════════════════════════════════════════════
      // STEPS 4-5: CONDITIONAL LAYER & BOND ANCHOR
      // ═══════════════════════════════════════════════════════════════════
      log('compute', 'Computing conditional beta & bond anchor (Steps 4-5/10)...', 65);

      // Fetch S&P 500 daily returns for conditional beta
      let condResult = { beta: 1.0, avg12m: 1.0, betaSeries: [] };
      try {
        const spyDaily = await fetchDailyReturns('^GSPC', 3);
        const stockDaily = dailyReturns.map(r => r.ret);
        const mktDaily = spyDaily.map(r => r.ret);
        const minLen = Math.min(stockDaily.length, mktDaily.length);
        condResult = computeConditionalBeta(
          stockDaily.slice(-minLen),
          mktDaily.slice(-minLen)
        );
      } catch (e) {
        warnings.push({ field: 'Conditional Beta', msg: 'Failed to compute, using OLS beta' });
      }

      const erpConditioned = computeConditionedERP(erp, baaAaaSpread, spreadHistory);
      const keCond = rfCurrent + condResult.beta * erpConditioned.erp;

      // Kd and bond anchor
      const kdResult = computeKd(parsedInputs, rfCurrent);
      const keBond = computeKeBond(kdResult.kd);

      // ═══════════════════════════════════════════════════════════════════
      // STEP 6: STRESS REGIME DETECTION
      // ═══════════════════════════════════════════════════════════════════
      log('compute', 'Detecting stress regime (Step 6/10)...', 70);
      const stressRegime = detectStressRegime(
        baaAaaSpread, erpConditioned.percentile, vix,
        condResult.beta, condResult.avg12m
      );

      // ═══════════════════════════════════════════════════════════════════
      // STEP 7: BLEND Ke
      // ═══════════════════════════════════════════════════════════════════
      log('compute', 'Blending Ke channels (Step 7/10)...', 75);
      const blendConfig = determineBlendWeights(
        stressRegime, iccResult.nSurviving,
        parsedInputs.analystCount, parsedInputs.epsFY1 > 0,
        parsedInputs.epsDispersion
      );

      let keBlended;
      if (circuitBreakerTriggered) {
        // Diagnostic only — don't blend
        keBlended = keBMA; // Use BMA as primary
      } else {
        keBlended = blendKe(keBMA, keICC, keCond, keBond, blendConfig.weights);
      }

      // ═══════════════════════════════════════════════════════════════════
      // STEP 8: TERM STRUCTURE SPLIT
      // ═══════════════════════════════════════════════════════════════════
      log('compute', 'Term structure split (Step 8/10)...', 80);
      const { keNear, keTerminal } = termStructureSplit(keBlended, rfCurrent, rfNormalized);

      // ═══════════════════════════════════════════════════════════════════
      // STEP 9: WACC
      // ═══════════════════════════════════════════════════════════════════
      log('compute', 'Computing WACC (Step 9/10)...', 85);
      const totalDebt = parsedInputs.totalDebt * 1e6 || 0;
      const equityMV = marketCap;
      const totalValue = equityMV + totalDebt;
      const equityWeight = totalValue > 0 ? equityMV / totalValue : 1;
      const debtWeight = totalValue > 0 ? totalDebt / totalValue : 0;

      // Override with user target if provided
      const targetDV = parseFloat(inputs.targetDV) / 100;
      const finalDebtWeight = !isNaN(targetDV) && targetDV > 0 ? targetDV : debtWeight;
      const finalEquityWeight = 1 - finalDebtWeight;

      const statutory = 0.25;
      const effectiveTax = parsedInputs.effectiveTaxRate || 0.21;

      const waccNear = computeWACC(keNear, kdResult.kd, effectiveTax, finalEquityWeight, finalDebtWeight, statutory);
      const waccTerminal = computeWACC(keTerminal, kdResult.kd, effectiveTax, finalEquityWeight, finalDebtWeight, statutory);

      // ═══════════════════════════════════════════════════════════════════
      // STEP 10: MONTE CARLO
      // ═══════════════════════════════════════════════════════════════════
      log('compute', 'Running Monte Carlo simulation (10,000 draws, Step 10/10)...', 90);
      const mcResult = runMonteCarlo({
        bmaDraws: bmaResult.draws,
        keICC,
        iccSpread: iccResult.spread,
        condBeta: condResult.beta,
        condBetaStd: condResult.beta * 0.15,
        erp,
        erpStd: 0.015,
        rfCurrent,
        kd: kdResult.kd,
        kdSpreadStd: 0.003,
        equityPremiumAddon: 0.04,
        taxRate: effectiveTax,
        statutory,
        equityWeight: finalEquityWeight,
        debtWeight: finalDebtWeight,
        leverageMin: Math.min(finalDebtWeight, debtWeight),
        leverageMax: Math.max(finalDebtWeight, debtWeight),
        weights: blendConfig.weights,
        rfNormalized,
      });

      // Apply overlay
      const overlayResult = applyOverlay(keBlended, overlayScores);

      log('done', 'Analysis complete', 100);

      setResults({
        // Core outputs
        keNear, keTerminal, waccNear, waccTerminal,
        keBlended,
        // Channel details
        keBMA, keICC, keCond, keBond,
        bmaResult,
        iccResult,
        condResult: { ...condResult, keCond, erpConditioned },
        kdResult,
        // Regime
        stressRegime,
        blendConfig,
        circuitBreakerTriggered,
        // Structure
        rfCurrent, rfNormalized, rf30y, rfAvg20y,
        erp, vix, baaAaaSpread,
        equityWeight: finalEquityWeight,
        debtWeight: finalDebtWeight,
        effectiveTax,
        // Monte Carlo
        mcResult,
        // Overlay
        overlayResult,
        // Meta
        dataTimestamp,
        warnings,
        ticker: inputs.ticker.toUpperCase(),
        currentPrice,
        marketCap,
        quote,
      });

    } catch (e) {
      if (e.message === 'Aborted') return;
      console.error('Engine error:', e);
      setError(e.message || 'An error occurred');
      setStatus({ stage: 'error', message: e.message, progress: 0 });
    }
  }, [inputs, fredKey, overlayScores]);

  const handleOverlayChange = useCallback((factor, score) => {
    setOverlayScores(prev => ({ ...prev, [factor]: score }));
  }, []);

  // Recompute overlay when scores change and we have results
  const overlayAdjustedResults = results ? (() => {
    const ov = applyOverlay(results.keBlended, overlayScores);
    const keNearAdj = results.keNear + ov.adjustment;
    const keTermAdj = results.keTerminal + ov.adjustment;
    const waccNearAdj = computeWACC(keNearAdj, results.kdResult.kd, results.effectiveTax, results.equityWeight, results.debtWeight);
    const waccTermAdj = computeWACC(keTermAdj, results.kdResult.kd, results.effectiveTax, results.equityWeight, results.debtWeight);
    return { ...results, keNear: keNearAdj, keTerminal: keTermAdj, waccNear: waccNearAdj, waccTerminal: waccTermAdj, overlayResult: ov };
  })() : null;

  const loadExample = useCallback(() => {
    setInputs({
      ...DEFAULT_INPUTS,
      ticker: 'AAPL',
      sector: 'Technology',
      creditRating: 'AA+',
      epsFY1: '6.70', epsFY2: '7.35', epsFY3: '7.90', epsFY4: '8.40', epsFY5: '8.95',
      dpsFY1: '1.00',
      ltg: '8',
      analystCount: '38',
      epsDispersion: '0.12',
      revisionsUp: '20', revisionsDown: '5',
      bvps: '4.25',
      totalDebt: '108000',
      interestExpense: '3900',
      ebit: '123000',
      effectiveTaxRate: '16',
      shrinkage: '0.5',
      industryMedianROE: '25',
    });
  }, []);

  const copyToClipboard = useCallback(() => {
    if (!overlayAdjustedResults) return;
    const r = overlayAdjustedResults;
    const mc = r.mcResult?.stats;
    const text = [
      `═══ DISCOUNT RATE ENGINE v3 ═══`,
      `Ticker: ${r.ticker}  |  Price: $${r.currentPrice?.toFixed(2)}  |  Mkt Cap: $${(r.marketCap / 1e9).toFixed(1)}B`,
      `Date: ${new Date(r.dataTimestamp).toLocaleDateString()}`,
      ``,
      `── COST OF EQUITY ──`,
      `Ke (Near-term):   ${(r.keNear * 100).toFixed(2)}%  [90% CI: ${(mc?.keNear?.p5 * 100).toFixed(2)}% – ${(mc?.keNear?.p95 * 100).toFixed(2)}%]`,
      `Ke (Terminal):    ${(r.keTerminal * 100).toFixed(2)}%  [90% CI: ${(mc?.keTerminal?.p5 * 100).toFixed(2)}% – ${(mc?.keTerminal?.p95 * 100).toFixed(2)}%]`,
      ``,
      `── WACC ──`,
      `WACC (Near-term): ${(r.waccNear * 100).toFixed(2)}%  [90% CI: ${(mc?.waccNear?.p5 * 100).toFixed(2)}% – ${(mc?.waccNear?.p95 * 100).toFixed(2)}%]`,
      `WACC (Terminal):  ${(r.waccTerminal * 100).toFixed(2)}%  [90% CI: ${(mc?.waccTerminal?.p5 * 100).toFixed(2)}% – ${(mc?.waccTerminal?.p95 * 100).toFixed(2)}%]`,
      ``,
      `── CHANNEL BREAKDOWN ──`,
      `BMA:         ${r.keBMA != null ? (r.keBMA * 100).toFixed(2) + '%' : 'N/A'}  (weight: ${(r.blendConfig.weights.bma * 100).toFixed(0)}%)`,
      `ICC:         ${r.keICC != null ? (r.keICC * 100).toFixed(2) + '%' : 'N/A'}  (weight: ${(r.blendConfig.weights.icc * 100).toFixed(0)}%)`,
      `Conditional: ${(r.keCond * 100).toFixed(2)}%  (weight: ${(r.blendConfig.weights.cond * 100).toFixed(0)}%)`,
      `Bond Anchor: ${(r.keBond * 100).toFixed(2)}%  (weight: ${(r.blendConfig.weights.bond * 100).toFixed(0)}%)`,
      ``,
      `── REGIME ──`,
      `Blending: ${r.blendConfig.regime}  |  Stress: ${r.stressRegime.isStress ? 'YES' : 'No'}`,
      `Overlay: +${(r.overlayResult.adjustment * 10000).toFixed(0)} bps`,
      ``,
      `── INPUTS ──`,
      `Rf (10Y): ${(r.rfCurrent * 100).toFixed(2)}%  |  ERP: ${(r.erp * 100).toFixed(2)}%  |  Kd: ${(r.kdResult.kd * 100).toFixed(2)}%`,
      `E/V: ${(r.equityWeight * 100).toFixed(1)}%  |  D/V: ${(r.debtWeight * 100).toFixed(1)}%  |  Tax: ${(r.effectiveTax * 100).toFixed(1)}%`,
    ].join('\n');
    navigator.clipboard.writeText(text);
  }, [overlayAdjustedResults]);

  return (
    <div className="min-h-screen" style={{ background: 'var(--bg-primary)' }}>
      {/* Header */}
      <header className="border-b px-6 py-3 flex items-center justify-between" style={{ borderColor: 'var(--border)', background: 'var(--bg-secondary)' }}>
        <div className="flex items-center gap-4">
          <h1 className="text-xl font-bold" style={{ color: 'var(--accent)' }}>
            Discount Rate Engine <span className="text-sm font-normal" style={{ color: 'var(--text-muted)' }}>v3</span>
          </h1>
          <div className="flex items-center gap-2">
            <input
              type="text"
              value={inputs.ticker}
              onChange={e => updateInput('ticker', e.target.value.toUpperCase())}
              placeholder="TICKER"
              className="font-mono w-28 px-3 py-1.5 rounded text-sm font-bold uppercase"
              style={{ background: 'var(--bg-card)', border: '1px solid var(--border)', color: 'var(--accent)' }}
            />
            <button
              onClick={runEngine}
              disabled={status.stage === 'fetch' || status.stage === 'compute'}
              className="px-4 py-1.5 rounded text-sm font-semibold transition-colors disabled:opacity-50"
              style={{ background: 'var(--accent)', color: '#000' }}
            >
              {status.stage === 'fetch' || status.stage === 'compute' ? 'Running...' : 'Run'}
            </button>
            <button
              onClick={loadExample}
              className="px-3 py-1.5 rounded text-sm transition-colors"
              style={{ background: 'var(--bg-card)', border: '1px solid var(--border)', color: 'var(--text-secondary)' }}
            >
              Load AAPL
            </button>
          </div>
        </div>
        <div className="flex items-center gap-4">
          <div className="flex items-center gap-2">
            <label className="text-xs" style={{ color: 'var(--text-muted)' }}>FRED Key:</label>
            <input
              type={showFredKey ? 'text' : 'password'}
              value={fredKey}
              onChange={e => setFredKey(e.target.value)}
              placeholder="Optional"
              className="w-36 px-2 py-1 rounded text-xs font-mono"
              style={{ background: 'var(--bg-card)', border: '1px solid var(--border)', color: 'var(--text-primary)' }}
            />
            <button
              onClick={() => setShowFredKey(!showFredKey)}
              className="text-xs px-1"
              style={{ color: 'var(--text-muted)' }}
            >
              {showFredKey ? 'Hide' : 'Show'}
            </button>
          </div>
          {results && (
            <div className="flex items-center gap-2">
              <span
                className="px-2 py-0.5 rounded text-xs font-semibold"
                style={{
                  background: results.stressRegime.isStress ? 'rgba(239,68,68,0.2)' : 'rgba(16,185,129,0.2)',
                  color: results.stressRegime.isStress ? 'var(--danger)' : 'var(--success)',
                }}
              >
                {results.stressRegime.isStress ? 'STRESS' : 'NORMAL'}
              </span>
              <span className="text-xs" style={{ color: 'var(--text-muted)' }}>
                {new Date(results.dataTimestamp).toLocaleTimeString()}
              </span>
            </div>
          )}
        </div>
      </header>

      {/* Progress Bar */}
      {(status.stage === 'fetch' || status.stage === 'compute') && (
        <div className="px-6 py-2" style={{ background: 'var(--bg-secondary)' }}>
          <div className="flex items-center gap-3">
            <div className="flex-1 h-1.5 rounded-full overflow-hidden" style={{ background: 'var(--bg-card)' }}>
              <div
                className="h-full rounded-full transition-all duration-300"
                style={{ width: `${status.progress}%`, background: 'var(--accent)' }}
              />
            </div>
            <span className="text-xs font-mono" style={{ color: 'var(--text-secondary)' }}>
              {status.message}
            </span>
          </div>
        </div>
      )}

      {/* Error */}
      {error && (
        <div className="mx-6 mt-4 px-4 py-3 rounded" style={{ background: 'rgba(239,68,68,0.1)', border: '1px solid rgba(239,68,68,0.3)' }}>
          <span className="text-sm" style={{ color: 'var(--danger)' }}>{error}</span>
        </div>
      )}

      {/* Main Content */}
      <div className="flex" style={{ height: 'calc(100vh - 60px)' }}>
        {/* Left: Input Panel */}
        <div className="w-80 overflow-y-auto border-r flex-shrink-0" style={{ borderColor: 'var(--border)', background: 'var(--bg-secondary)' }}>
          <InputPanel inputs={inputs} updateInput={updateInput} sectors={SECTORS} />
        </div>

        {/* Center: Main Area */}
        <div className="flex-1 overflow-y-auto">
          {/* Tabs */}
          <div className="flex border-b px-4" style={{ borderColor: 'var(--border)', background: 'var(--bg-secondary)' }}>
            {['dashboard', 'factorBMA', 'icc', 'monteCarlo', 'dataAudit'].map(tab => (
              <button
                key={tab}
                onClick={() => setActiveTab(tab)}
                className="px-4 py-2.5 text-sm font-medium transition-colors border-b-2"
                style={{
                  borderColor: activeTab === tab ? 'var(--accent)' : 'transparent',
                  color: activeTab === tab ? 'var(--accent)' : 'var(--text-muted)',
                }}
              >
                {tab === 'factorBMA' ? 'Factor BMA' : tab === 'icc' ? 'ICC' : tab === 'monteCarlo' ? 'Monte Carlo' : tab === 'dataAudit' ? 'Data Audit' : 'Dashboard'}
              </button>
            ))}
            {overlayAdjustedResults && (
              <button onClick={copyToClipboard} className="ml-auto px-3 py-1 text-xs rounded" style={{ background: 'var(--bg-card)', color: 'var(--text-secondary)', border: '1px solid var(--border)' }}>
                Copy to Clipboard
              </button>
            )}
          </div>

          <div className="p-4">
            {!overlayAdjustedResults && status.stage === 'idle' && (
              <div className="flex items-center justify-center h-96">
                <div className="text-center">
                  <p className="text-lg" style={{ color: 'var(--text-muted)' }}>Enter a ticker and click Run to begin</p>
                  <p className="text-sm mt-2" style={{ color: 'var(--text-muted)' }}>Or click "Load AAPL" for a demo</p>
                </div>
              </div>
            )}
            {activeTab === 'dashboard' && overlayAdjustedResults && (
              <Dashboard results={overlayAdjustedResults} />
            )}
            {activeTab !== 'dashboard' && overlayAdjustedResults && (
              <DiagnosticsPanel results={overlayAdjustedResults} activeTab={activeTab} />
            )}
          </div>
        </div>

        {/* Right: Overlay Panel */}
        {overlayAdjustedResults && (
          <div className="w-72 overflow-y-auto border-l flex-shrink-0" style={{ borderColor: 'var(--border)', background: 'var(--bg-secondary)' }}>
            <OverlayPanel scores={overlayScores} onChange={handleOverlayChange} adjustment={overlayAdjustedResults.overlayResult} />
          </div>
        )}
      </div>
    </div>
  );
}
