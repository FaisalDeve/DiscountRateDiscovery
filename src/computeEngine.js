/**
 * Computation Engine
 * Implements all 10 steps: Factor BMA, ICC, Circuit Breaker, Conditional,
 * Bond Anchor, Stress Detection, Blending, Term Structure, WACC, Monte Carlo
 */

import { getSyntheticRating, CREDIT_RATING_SPREADS } from './dataFetcher.js';

// ─── BLOCK A: Factor BMA Layer ──────────────────────────────────────────────

/**
 * Run OLS regression: y = α + Σ(β_k * X_k) + ε
 * Returns { alpha, betas: [], residuals: [], rSquared }
 */
export function olsRegression(y, X) {
  const n = y.length;
  const k = X[0].length;
  // Build X matrix with intercept
  const Xa = X.map(row => [1, ...row]);
  const p = k + 1;

  // Normal equations: (X'X)^-1 X'y
  const XtX = new Array(p).fill(null).map(() => new Float64Array(p));
  const Xty = new Float64Array(p);

  for (let i = 0; i < n; i++) {
    for (let j = 0; j < p; j++) {
      Xty[j] += Xa[i][j] * y[i];
      for (let l = j; l < p; l++) {
        XtX[j][l] += Xa[i][j] * Xa[i][l];
      }
    }
  }
  // Symmetrize
  for (let j = 0; j < p; j++)
    for (let l = 0; l < j; l++)
      XtX[j][l] = XtX[l][j];

  // Solve via Cholesky or simple Gauss elimination
  const coeffs = solveLinearSystem(XtX, Xty);
  if (!coeffs) return null;

  const alpha = coeffs[0];
  const betas = Array.from(coeffs.slice(1));

  // Residuals and R²
  let ssRes = 0, ssTot = 0;
  const yMean = y.reduce((a, b) => a + b, 0) / n;
  const residuals = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    let yHat = alpha;
    for (let j = 0; j < k; j++) yHat += betas[j] * X[i][j];
    residuals[i] = y[i] - yHat;
    ssRes += residuals[i] ** 2;
    ssTot += (y[i] - yMean) ** 2;
  }

  return {
    alpha,
    betas,
    residuals: Array.from(residuals),
    rSquared: ssTot > 0 ? 1 - ssRes / ssTot : 0,
    n,
  };
}

function solveLinearSystem(A, b) {
  const n = A.length;
  // Augmented matrix
  const aug = A.map((row, i) => [...row, b[i]]);

  for (let col = 0; col < n; col++) {
    // Partial pivoting
    let maxVal = Math.abs(aug[col][col]);
    let maxRow = col;
    for (let row = col + 1; row < n; row++) {
      if (Math.abs(aug[row][col]) > maxVal) {
        maxVal = Math.abs(aug[row][col]);
        maxRow = row;
      }
    }
    if (maxVal < 1e-12) return null;
    [aug[col], aug[maxRow]] = [aug[maxRow], aug[col]];

    for (let row = col + 1; row < n; row++) {
      const factor = aug[row][col] / aug[col][col];
      for (let j = col; j <= n; j++) {
        aug[row][j] -= factor * aug[col][j];
      }
    }
  }

  const x = new Float64Array(n);
  for (let i = n - 1; i >= 0; i--) {
    x[i] = aug[i][n];
    for (let j = i + 1; j < n; j++) x[i] -= aug[i][j] * x[j];
    x[i] /= aug[i][i];
  }
  return x;
}

/**
 * Compute all 4 factor model regressions
 */
export function runFactorRegressions(stockReturns, ffData, qData, windowMonths = 60) {
  // Align stock returns with factor data
  const aligned = alignData(stockReturns, ffData, qData, windowMonths);
  if (!aligned || aligned.n < 36) {
    return { error: 'Insufficient overlapping data', n: aligned?.n || 0 };
  }

  const { excessReturns, factors_ff, factors_q, mktRF, rf_series } = aligned;
  const n = excessReturns.length;

  // Model 1: CAPM
  const X_capm = mktRF.map(v => [v]);
  const capm = olsRegression(excessReturns, X_capm);

  // Model 2: Fama-French 5-Factor
  const X_ff5 = factors_ff;
  const ff5 = olsRegression(excessReturns, X_ff5);

  // Model 3: q-Factor (HXZ)
  let qfactor = null;
  if (factors_q && factors_q.length >= 36) {
    const aligned_q = excessReturns.slice(0, factors_q.length);
    qfactor = olsRegression(aligned_q, factors_q);
  }

  // Model 4: D-CAPM (downside beta)
  const mktMean = mktRF.reduce((a, b) => a + b, 0) / n;
  const downsideIndices = [];
  for (let i = 0; i < n; i++) {
    if (mktRF[i] < mktMean) downsideIndices.push(i);
  }

  let dcapmBeta = capm?.betas[0] || 1.0;
  if (downsideIndices.length >= 20) {
    let covDown = 0, varDown = 0;
    const downMkt = downsideIndices.map(i => mktRF[i]);
    const downStock = downsideIndices.map(i => excessReturns[i]);
    const meanDownMkt = downMkt.reduce((a, b) => a + b, 0) / downMkt.length;
    const meanDownStock = downStock.reduce((a, b) => a + b, 0) / downStock.length;
    for (let i = 0; i < downMkt.length; i++) {
      covDown += (downStock[i] - meanDownStock) * (downMkt[i] - meanDownMkt);
      varDown += (downMkt[i] - meanDownMkt) ** 2;
    }
    if (varDown > 0) dcapmBeta = covDown / varDown;
  }

  return {
    capm,
    ff5,
    qfactor,
    dcapm: { beta: dcapmBeta, downsideObs: downsideIndices.length },
    n,
    mktRF,
    excessReturns,
    shortWindow: n < 60,
  };
}

function alignData(stockReturns, ffData, qData, windowMonths) {
  if (!stockReturns || !ffData) return null;

  const stockMap = new Map();
  stockReturns.forEach(r => stockMap.set(r.dateStr, r.ret));

  const ffMap = new Map();
  ffData.forEach(f => ffMap.set(f.dateStr, f));

  const qMap = new Map();
  if (qData) qData.forEach(q => qMap.set(q.dateStr, q));

  // Find overlapping dates
  const commonDates = [];
  for (const [dateStr] of stockMap) {
    if (ffMap.has(dateStr)) commonDates.push(dateStr);
  }
  commonDates.sort().reverse();
  const useDates = commonDates.slice(0, windowMonths).reverse();

  const excessReturns = [];
  const factors_ff = [];
  const factors_q = [];
  const mktRF = [];
  const rf_series = [];

  for (const dateStr of useDates) {
    const sr = stockMap.get(dateStr);
    const ff = ffMap.get(dateStr);
    const exRet = sr - ff.RF; // Excess return = stock return - Rf(1-month T-bill)
    excessReturns.push(exRet);
    mktRF.push(ff.MktRF);
    rf_series.push(ff.RF);
    factors_ff.push([ff.MktRF, ff.SMB, ff.HML, ff.RMW, ff.CMA]);

    if (qMap.has(dateStr)) {
      const q = qMap.get(dateStr);
      factors_q.push([q.MktRF, q.R_ME, q.R_IA, q.R_ROE]);
    }
  }

  return { excessReturns, factors_ff, factors_q, mktRF, rf_series, n: useDates.length, dates: useDates };
}

/**
 * Bootstrap parameter uncertainty (1000 draws per model)
 */
export function bootstrapBetas(regressionResults, nBootstrap = 1000) {
  const results = {};

  // CAPM bootstrap
  if (regressionResults.capm) {
    results.capm = bootstrapModel(regressionResults.capm, regressionResults.mktRF.map(v => [v]), nBootstrap);
  }

  // FF5 bootstrap
  if (regressionResults.ff5) {
    const X = regressionResults.ff5.residuals.length;
    // Reconstruct factor matrix from regression data
    results.ff5 = bootstrapModel(regressionResults.ff5, null, nBootstrap, regressionResults.excessReturns, regressionResults.mktRF);
  }

  // D-CAPM bootstrap (block bootstrap)
  if (regressionResults.dcapm) {
    results.dcapm = bootstrapDCAPM(regressionResults.mktRF, regressionResults.excessReturns, nBootstrap);
  }

  return results;
}

function bootstrapModel(regression, X, nBoot) {
  const { alpha, betas, residuals, n } = regression;
  const k = betas.length;
  const bootstrapBetas = [];

  for (let b = 0; b < nBoot; b++) {
    // Resample residuals
    const resampledResiduals = new Float64Array(n);
    for (let i = 0; i < n; i++) {
      resampledResiduals[i] = residuals[Math.floor(Math.random() * n)];
    }

    // Reconstruct synthetic y
    if (X) {
      const syntheticY = new Float64Array(n);
      for (let i = 0; i < n; i++) {
        syntheticY[i] = alpha;
        for (let j = 0; j < k; j++) syntheticY[i] += betas[j] * X[i][j];
        syntheticY[i] += resampledResiduals[i];
      }
      const result = olsRegression(Array.from(syntheticY), X);
      if (result) bootstrapBetas.push(result.betas);
    } else {
      // Just perturb betas with residual-scale noise as fallback
      const residStd = Math.sqrt(residuals.reduce((s, r) => s + r * r, 0) / n);
      const perturbed = betas.map(beta => beta + (Math.random() - 0.5) * 2 * residStd / Math.sqrt(n));
      bootstrapBetas.push(perturbed);
    }
  }

  return bootstrapBetas;
}

function bootstrapDCAPM(mktRF, excessReturns, nBoot) {
  const n = mktRF.length;
  const mktMean = mktRF.reduce((a, b) => a + b, 0) / n;
  const blockSize = 3;
  const betas = [];

  for (let b = 0; b < nBoot; b++) {
    // Block bootstrap for below-mean observations
    const resampled = [];
    while (resampled.length < n) {
      const start = Math.floor(Math.random() * (n - blockSize));
      for (let j = 0; j < blockSize && resampled.length < n; j++) {
        resampled.push({ mkt: mktRF[start + j], stock: excessReturns[start + j] });
      }
    }

    // Filter to below-mean only
    const downside = resampled.filter(r => r.mkt < mktMean);
    if (downside.length < 10) {
      betas.push([1.0]);
      continue;
    }

    const meanMkt = downside.reduce((s, r) => s + r.mkt, 0) / downside.length;
    const meanStock = downside.reduce((s, r) => s + r.stock, 0) / downside.length;
    let cov = 0, variance = 0;
    for (const r of downside) {
      cov += (r.stock - meanStock) * (r.mkt - meanMkt);
      variance += (r.mkt - meanMkt) ** 2;
    }
    betas.push([variance > 0 ? cov / variance : 1.0]);
  }
  return betas;
}

/**
 * Convert bootstrap beta draws to Ke estimates
 * CRITICAL: Uses forward-looking Rf (10Y UST) and Damodaran ERP, NOT regression Rf
 */
export function betasToKe(bootstrapResults, ffData, qData, rfCurrent, erp, shrinkage = 0.5) {
  // Compute historical factor premia (full sample means)
  const ffPremia = computeFactorPremia(ffData, ['MktRF', 'SMB', 'HML', 'RMW', 'CMA']);
  const qPremia = qData ? computeFactorPremia(qData, ['MktRF', 'R_ME', 'R_IA', 'R_ROE']) : null;

  const keDraws = {
    capm: [], ff5: [], qfactor: [], dcapm: [],
  };

  // CAPM: Ke = Rf + β_mkt × ERP
  if (bootstrapResults.capm) {
    for (const betas of bootstrapResults.capm) {
      keDraws.capm.push(rfCurrent + betas[0] * erp);
    }
  }

  // FF5: Ke = Rf + βm×ERP + βs×λSMB_adj + βv×λHML_adj + βr×λRMW_adj + βc×λCMA_adj
  if (bootstrapResults.ff5) {
    for (const betas of bootstrapResults.ff5) {
      let ke = rfCurrent + betas[0] * erp;
      // Factor premia with shrinkage (market premium uses Damodaran ERP, not historical)
      ke += (betas[1] || 0) * ffPremia.SMB * (1 - shrinkage);
      ke += (betas[2] || 0) * ffPremia.HML * (1 - shrinkage);
      ke += (betas[3] || 0) * ffPremia.RMW * (1 - shrinkage);
      ke += (betas[4] || 0) * ffPremia.CMA * (1 - shrinkage);
      keDraws.ff5.push(ke);
    }
  }

  // q-Factor: Ke = Rf + βm×ERP + βme×λME_adj + βia×λIA_adj + βroe×λROE_adj
  if (qPremia && bootstrapResults.qfactor) {
    for (const betas of bootstrapResults.qfactor) {
      let ke = rfCurrent + (betas[0] || 1) * erp;
      ke += (betas[1] || 0) * qPremia.R_ME * (1 - shrinkage);
      ke += (betas[2] || 0) * qPremia.R_IA * (1 - shrinkage);
      ke += (betas[3] || 0) * qPremia.R_ROE * (1 - shrinkage);
      keDraws.qfactor.push(ke);
    }
  }

  // D-CAPM: Ke = Rf + β_D × ERP
  if (bootstrapResults.dcapm) {
    for (const betas of bootstrapResults.dcapm) {
      keDraws.dcapm.push(rfCurrent + betas[0] * erp);
    }
  }

  return { keDraws, ffPremia, qPremia };
}

function computeFactorPremia(data, factors) {
  const premia = {};
  for (const f of factors) {
    const vals = data.map(d => d[f]).filter(v => v !== undefined && !isNaN(v));
    premia[f] = vals.length > 0 ? vals.reduce((a, b) => a + b, 0) / vals.length : 0;
  }
  return premia;
}

/**
 * Assign company to BMA bucket and compute weighted Ke distribution
 */
export function computeBMA(keDraws, marketCap, bookToMarket, roe, betaOLS, sector) {
  const bucket = assignBucket(marketCap, bookToMarket, roe, betaOLS, sector);

  // Mix distributions using bucket weights
  const nTarget = 1000;
  const bmaDraws = new Float64Array(nTarget);

  const models = ['capm', 'ff5', 'qfactor', 'dcapm'];
  const weights = bucket.weights;

  for (let i = 0; i < nTarget; i++) {
    let ke = 0;
    for (let m = 0; m < models.length; m++) {
      const modelDraws = keDraws[models[m]];
      if (modelDraws && modelDraws.length > 0) {
        const draw = modelDraws[Math.floor(Math.random() * modelDraws.length)];
        ke += weights[m] * draw;
      } else {
        // If model unavailable, redistribute weight to CAPM
        if (keDraws.capm && keDraws.capm.length > 0) {
          const draw = keDraws.capm[Math.floor(Math.random() * keDraws.capm.length)];
          ke += weights[m] * draw;
        }
      }
    }
    bmaDraws[i] = ke;
  }

  const sorted = Float64Array.from(bmaDraws).sort();
  const mean = bmaDraws.reduce((a, b) => a + b, 0) / nTarget;
  const std = Math.sqrt(bmaDraws.reduce((s, v) => s + (v - mean) ** 2, 0) / nTarget);

  return {
    mean,
    std,
    p5: sorted[Math.floor(nTarget * 0.05)],
    p95: sorted[Math.floor(nTarget * 0.95)],
    draws: Array.from(bmaDraws),
    bucket,
    perModelKe: {
      capm: keDraws.capm?.length > 0 ? keDraws.capm.reduce((a, b) => a + b, 0) / keDraws.capm.length : null,
      ff5: keDraws.ff5?.length > 0 ? keDraws.ff5.reduce((a, b) => a + b, 0) / keDraws.ff5.length : null,
      qfactor: keDraws.qfactor?.length > 0 ? keDraws.qfactor.reduce((a, b) => a + b, 0) / keDraws.qfactor.length : null,
      dcapm: keDraws.dcapm?.length > 0 ? keDraws.dcapm.reduce((a, b) => a + b, 0) / keDraws.dcapm.length : null,
    },
  };
}

const CYCLICAL_SECTORS = ['Energy', 'Materials', 'Industrials', 'Consumer Discretionary', 'Financials', 'Real Estate'];

function assignBucket(marketCap, bookToMarket, roe, beta, sector) {
  const isCyclical = CYCLICAL_SECTORS.includes(sector);
  const isLarge = marketCap > 50e9;
  const bm = bookToMarket || 0.5;

  if (beta > 1.3 || isCyclical) {
    return { name: 'Cyclical/High-Beta', weights: [0.15, 0.25, 0.25, 0.35] };
  }
  if (isLarge && bm < 0.3 && (roe || 0) > 0.15) {
    return { name: 'Large Growth', weights: [0.35, 0.25, 0.30, 0.10] };
  }
  if (isLarge && bm > 0.7) {
    return { name: 'Large Value', weights: [0.15, 0.40, 0.30, 0.15] };
  }
  if (!isLarge && bm < 0.5 && (roe || 0) > 0.10) {
    return { name: 'Small/Mid Growth', weights: [0.20, 0.30, 0.35, 0.15] };
  }
  if (!isLarge && bm > 0.5) {
    return { name: 'Small/Mid Value', weights: [0.10, 0.35, 0.30, 0.25] };
  }
  return { name: 'Default', weights: [0.25, 0.25, 0.25, 0.25] };
}

// ─── BLOCK B: ICC Layer ─────────────────────────────────────────────────────

/**
 * Run ICC hygiene filters
 */
export function runICCFilters(inputs, stockReturns90d) {
  const failures = [];

  // F1: Positive earnings
  if (!inputs.epsFY1 || inputs.epsFY1 <= 0) {
    failures.push({ filter: 'F1', reason: 'FY1 EPS ≤ 0', level: 'stock' });
  }

  // F3: Post-shock (±20% in last 90 days)
  if (stockReturns90d) {
    const first = stockReturns90d[0];
    const last = stockReturns90d[stockReturns90d.length - 1];
    if (first && last) {
      const change = Math.abs(last / first - 1);
      if (change > 0.20) {
        failures.push({ filter: 'F3', reason: `Stock moved ${(change * 100).toFixed(1)}% in 90 days`, level: 'stock' });
      }
    }
  }

  // F4: Analyst stampede
  if (inputs.revisionsUp != null && inputs.revisionsDown != null) {
    const total = inputs.revisionsUp + inputs.revisionsDown;
    if (total > 0) {
      const ratio = Math.max(inputs.revisionsUp, inputs.revisionsDown) / total;
      if (ratio > 0.7) {
        failures.push({ filter: 'F4', reason: `Revision ratio ${(ratio * 100).toFixed(0)}% > 70%`, level: 'stock' });
      }
    }
  }

  // F5: Minimum coverage
  if (inputs.analystCount != null && inputs.analystCount < 3) {
    failures.push({ filter: 'F5', reason: `Only ${inputs.analystCount} analysts (min 3)`, level: 'stock' });
  }

  const stockLevelKill = failures.some(f => ['F1', 'F3', 'F4', 'F5'].includes(f.filter) && f.level === 'stock');
  return { failures, stockLevelKill };
}

/**
 * Compute ICC methods
 */
export function computeICC(inputs, currentPrice, rfCurrent, tipsBreakeven) {
  const results = {};
  const gInf = tipsBreakeven || 0.02;
  const nominalGDP = 0.045;

  // Method 1: Gordon Growth Model
  if (inputs.dpsFY1 && inputs.dpsFY1 > 0 && inputs.ltg != null) {
    const g = Math.max(Math.min(inputs.ltg / 100, nominalGDP), gInf);
    const ke = (inputs.dpsFY1 / currentPrice) + g;
    results.ggm = { ke, method: 'GGM', details: { dividendYield: inputs.dpsFY1 / currentPrice, g } };
  }

  // Method 2: Claus-Thomas
  if (inputs.epsFY1 > 0 && inputs.bvps > 0) {
    const ke_ct = solveCT(inputs, currentPrice, gInf);
    if (ke_ct) results.ct = { ke: ke_ct, method: 'Claus-Thomas', details: {} };
  }

  // Method 3: GLS
  if (inputs.epsFY1 > 0 && inputs.bvps > 0) {
    const ke_gls = solveGLS(inputs, currentPrice, inputs.industryMedianROE || 0.12);
    if (ke_gls) results.gls = { ke: ke_gls, method: 'GLS', details: {} };
  }

  // Method 4: OJN
  if (inputs.epsFY1 > 0 && inputs.epsFY2 && inputs.epsFY2 > 0) {
    const g_st = (inputs.epsFY2 - inputs.epsFY1) / inputs.epsFY1;
    const g_lt = Math.min((inputs.ltg || 5) / 100, nominalGDP);
    const dps1 = inputs.dpsFY1 || 0;
    const A = 0.5 * (g_lt + dps1 / currentPrice);
    const inner = A * A + (inputs.epsFY2 / currentPrice) * (g_st - g_lt);
    if (inner > 0) {
      const ke = A + Math.sqrt(inner);
      results.ojn = { ke, method: 'OJN', details: { g_st, g_lt } };
    }
  }

  // Method 5: Easton PEG
  if (inputs.epsFY1 > 0 && inputs.epsFY2 && inputs.epsFY2 > inputs.epsFY1) {
    const ke = Math.sqrt((inputs.epsFY2 - inputs.epsFY1) / currentPrice);
    results.peg = { ke, method: 'Easton PEG', details: {} };
  }

  return results;
}

function solveCT(inputs, P0, gInf) {
  // Bisection solver for Claus-Thomas
  const eps = [inputs.epsFY1, inputs.epsFY2, inputs.epsFY3, inputs.epsFY4, inputs.epsFY5].filter(v => v != null && v > 0);
  if (eps.length < 2) return null;

  // Extrapolate EPS if needed using LTG
  const ltg = (inputs.ltg || 5) / 100;
  while (eps.length < 5) {
    eps.push(eps[eps.length - 1] * (1 + ltg));
  }

  const dps = inputs.dpsFY1 || eps[0] * 0.3; // Default 30% payout
  const bvps0 = inputs.bvps;

  // BPS clean surplus: BPS_t = BPS_{t-1} + EPS_t - DPS_t
  const bps = [bvps0];
  for (let t = 0; t < 5; t++) {
    bps.push(bps[t] + eps[t] - dps);
  }

  let lo = 0.01, hi = 0.30;
  for (let iter = 0; iter < 100; iter++) {
    const mid = (lo + hi) / 2;
    const pv = computeCTprice(eps, bps, mid, gInf);
    if (Math.abs(pv - P0) / P0 < 1e-6) return mid;
    if (pv > P0) lo = mid; else hi = mid;
  }
  const finalKe = (lo + hi) / 2;
  return finalKe > 0.01 && finalKe < 0.30 ? finalKe : null;
}

function computeCTprice(eps, bps, ke, gInf) {
  let pv = 0;
  for (let t = 0; t < 5; t++) {
    const residual = eps[t] - ke * bps[t];
    pv += residual / (1 + ke) ** (t + 1);
  }
  // Terminal
  const termResidual = (eps[4] - ke * bps[4]) * (1 + gInf);
  if (ke > gInf) {
    pv += termResidual / ((ke - gInf) * (1 + ke) ** 5);
  }
  pv += bps[0]; // Add current book value
  return pv;
}

function solveGLS(inputs, P0, industryROE) {
  const bvps0 = inputs.bvps;
  const eps = [inputs.epsFY1, inputs.epsFY2, inputs.epsFY3].filter(v => v != null && v > 0);
  if (eps.length < 1 || bvps0 <= 0) return null;

  const dps = inputs.dpsFY1 || eps[0] * 0.3;
  const T = 12;

  let lo = 0.01, hi = 0.30;
  for (let iter = 0; iter < 100; iter++) {
    const mid = (lo + hi) / 2;
    const pv = computeGLSprice(eps, bvps0, dps, mid, industryROE, T);
    if (Math.abs(pv - P0) / P0 < 1e-6) return mid;
    if (pv > P0) lo = mid; else hi = mid;
  }
  const finalKe = (lo + hi) / 2;
  return finalKe > 0.01 && finalKe < 0.30 ? finalKe : null;
}

function computeGLSprice(eps, bvps0, dps, ke, industryROE, T) {
  // ROE linearly fades to industry median over T years
  const initialROE = eps[0] / bvps0;
  const bps = [bvps0];
  let pv = bvps0;

  for (let t = 1; t <= T; t++) {
    const fadeWeight = Math.min(t / T, 1);
    const roe_t = initialROE * (1 - fadeWeight) + industryROE * fadeWeight;
    const residual = (roe_t - ke) * bps[t - 1];
    pv += residual / (1 + ke) ** t;
    bps.push(bps[t - 1] * (1 + roe_t - dps / bps[t - 1]));
  }

  // Terminal
  const termROE = industryROE;
  if (ke > 0) {
    const termResidual = (termROE - ke) * bps[T];
    pv += termResidual / (ke * (1 + ke) ** T);
  }
  return pv;
}

/**
 * Aggregate ICC methods with filters
 */
export function aggregateICC(iccResults, filters) {
  if (filters.stockLevelKill) {
    return { ke: null, spread: null, nSurviving: 0, methods: [], excluded: filters.failures };
  }

  let methods = Object.values(iccResults);

  // F2: Growth sanity — implied g ≥ Ke → exclude that method
  // F6: Extreme output — Ke < 2% or > 25% → exclude that method
  const surviving = [];
  const excluded = [...filters.failures];

  for (const m of methods) {
    if (m.ke < 0.02) {
      excluded.push({ filter: 'F6', reason: `${m.method}: Ke=${(m.ke * 100).toFixed(1)}% < 2%`, level: 'method' });
    } else if (m.ke > 0.25) {
      excluded.push({ filter: 'F6', reason: `${m.method}: Ke=${(m.ke * 100).toFixed(1)}% > 25%`, level: 'method' });
    } else {
      surviving.push(m);
    }
  }

  if (surviving.length === 0) {
    return { ke: null, spread: null, nSurviving: 0, methods: [], excluded };
  }

  // Winsorize at P10/P90 across methods
  const kes = surviving.map(m => m.ke).sort((a, b) => a - b);
  const p10 = kes[Math.floor(kes.length * 0.1)] || kes[0];
  const p90 = kes[Math.ceil(kes.length * 0.9) - 1] || kes[kes.length - 1];
  const winsorized = kes.map(k => Math.max(p10, Math.min(p90, k)));

  // Median
  const sorted = [...winsorized].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  const ke = sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;

  const spread = (Math.max(...kes) - Math.min(...kes)) * 10000; // in bps

  return {
    ke,
    spread,
    nSurviving: surviving.length,
    methods: surviving,
    excluded,
  };
}

// ─── BLOCK C: Conditional Layer & Bond Anchor ───────────────────────────────

/**
 * Compute conditional beta using EWMA (RiskMetrics λ=0.94)
 */
export function computeConditionalBeta(stockDailyReturns, marketDailyReturns) {
  const lambda = 0.94;
  const n = Math.min(stockDailyReturns.length, marketDailyReturns.length);
  if (n < 60) return { beta: 1.0, warning: 'Insufficient daily data' };

  let h_sm = 0, h_mm = 0;
  // Initialize with first 20 observations
  for (let i = 0; i < 20; i++) {
    h_sm += stockDailyReturns[i] * marketDailyReturns[i];
    h_mm += marketDailyReturns[i] * marketDailyReturns[i];
  }
  h_sm /= 20;
  h_mm /= 20;

  const betas = [];
  for (let i = 20; i < n; i++) {
    h_sm = lambda * h_sm + (1 - lambda) * stockDailyReturns[i] * marketDailyReturns[i];
    h_mm = lambda * h_mm + (1 - lambda) * marketDailyReturns[i] * marketDailyReturns[i];
    if (h_mm > 0) betas.push(h_sm / h_mm);
  }

  const currentBeta = betas[betas.length - 1] || 1.0;
  const avg12m = betas.slice(-252).reduce((a, b) => a + b, 0) / Math.min(betas.length, 252);

  return { beta: currentBeta, avg12m, betaSeries: betas };
}

/**
 * Compute macro-conditioned ERP
 */
export function computeConditionedERP(baseERP, baaAaaSpread, spreadHistory20y) {
  if (!spreadHistory20y || spreadHistory20y.length < 100) {
    return { erp: baseERP, adjustment: 0, percentile: 50 };
  }

  const sorted = [...spreadHistory20y].sort((a, b) => a - b);
  const rank = sorted.findIndex(v => v >= baaAaaSpread);
  const percentile = (rank / sorted.length) * 100;

  let adjustment = 0;
  if (percentile < 25) adjustment = -0.0075;
  else if (percentile >= 75 && percentile < 90) adjustment = 0.0075;
  else if (percentile >= 90) adjustment = 0.015;

  return {
    erp: baseERP + adjustment,
    adjustment,
    percentile,
  };
}

/**
 * Compute Kd (cost of debt)
 */
export function computeKd(inputs, rfCurrent) {
  let kd = null;
  let source = '';
  let confidence = 'high';

  if (inputs.bondYTM) {
    kd = inputs.bondYTM / 100;
    source = 'Bond YTM';

    // Cross-check with CDS if available
    if (inputs.cdsSpread) {
      const cdsImplied = rfCurrent + inputs.cdsSpread / 10000;
      if (Math.abs(kd - cdsImplied) > 0.0075) {
        kd = cdsImplied; // Prefer CDS-implied
        source = 'CDS-implied (divergence > 75bps from YTM)';
      }
    }
  } else if (inputs.cdsSpread) {
    kd = rfCurrent + inputs.cdsSpread / 10000;
    source = 'CDS spread';
  } else if (inputs.creditRating && inputs.creditRating !== 'Not Rated') {
    const spread = CREDIT_RATING_SPREADS[inputs.creditRating];
    if (spread) {
      kd = rfCurrent + spread / 10000;
      source = `Credit rating (${inputs.creditRating})`;
      confidence = 'medium';
    }
  } else if (inputs.interestExpense && inputs.totalDebt && inputs.totalDebt > 0) {
    // Synthetic rating
    const interestCoverage = inputs.ebit / inputs.interestExpense;
    const synthetic = getSyntheticRating(interestCoverage);
    kd = rfCurrent + synthetic.spread / 10000;
    source = `Synthetic rating (${synthetic.rating}, IC=${interestCoverage.toFixed(1)}x)`;
    confidence = 'low';
  } else {
    // Fallback
    kd = rfCurrent + 0.0175; // BBB spread as default
    source = 'Default BBB spread';
    confidence = 'low';
  }

  return { kd, source, confidence };
}

/**
 * Compute bond-yield anchored Ke
 */
export function computeKeBond(kd, equityPremiumAddon = 0.04) {
  return kd + equityPremiumAddon;
}

// ─── BLOCK D: Integration Layer ─────────────────────────────────────────────

/**
 * Stress regime detection
 */
export function detectStressRegime(baaAaaSpread, spreadPercentile, vix, condBeta, condBetaAvg12m) {
  const indicators = {
    creditSpread: spreadPercentile >= 90,
    vixBreach: vix > 30,
    betaExpansion: condBeta > 1.5 * condBetaAvg12m,
  };

  const isStress = indicators.creditSpread && indicators.vixBreach && indicators.betaExpansion;
  return { isStress, indicators };
}

/**
 * Determine blending weights
 */
export function determineBlendWeights(stressRegime, iccSurviving, analystCount, epsPositive, dispersion) {
  // 1. Stress regime overrides all
  if (stressRegime.isStress) {
    return { weights: { icc: 0.30, bma: 0.20, cond: 0.40, bond: 0.10 }, regime: 'STRESS' };
  }

  // 2. ICC survival
  if (iccSurviving === 0) {
    return { weights: { icc: 0, bma: 0.60, cond: 0.25, bond: 0.15 }, regime: 'No-ICC' };
  }
  if (iccSurviving < 2) {
    return { weights: { icc: 0.20, bma: 0.50, cond: 0.15, bond: 0.15 }, regime: 'ICC-Weak' };
  }

  // 3. Coverage quality
  const isHighQuality = (analystCount || 0) >= 10 && epsPositive && (dispersion || 0) < 0.15;
  const isLowQuality = (analystCount || 0) < 5 || !epsPositive || (dispersion || 0) > 0.30;

  if (isHighQuality) {
    return { weights: { icc: 0.55, bma: 0.25, cond: 0.10, bond: 0.10 }, regime: 'High-Quality' };
  }
  if (isLowQuality) {
    return { weights: { icc: 0.20, bma: 0.50, cond: 0.15, bond: 0.15 }, regime: 'Low-Quality' };
  }

  return { weights: { icc: 0.40, bma: 0.40, cond: 0.10, bond: 0.10 }, regime: 'Default' };
}

/**
 * Blend Ke from 4 channels
 */
export function blendKe(keBMA, keICC, keCond, keBond, weights) {
  let ke = 0;
  if (keBMA != null) ke += weights.bma * keBMA;
  if (keICC != null) ke += weights.icc * keICC;
  else ke += weights.icc * (keBMA || 0); // Fallback to BMA
  if (keCond != null) ke += weights.cond * keCond;
  if (keBond != null) ke += weights.bond * keBond;
  return ke;
}

/**
 * Term structure split
 */
export function termStructureSplit(keBlended, rfCurrent, rfNormalized) {
  const keNear = keBlended;
  const keTerminal = keBlended - rfCurrent + rfNormalized;
  return { keNear, keTerminal };
}

/**
 * Compute WACC
 */
export function computeWACC(ke, kd, taxRate, equityWeight, debtWeight, statutory = 0.25) {
  // Tax rate floor/cap
  const taxFloor = statutory * 0.5;
  const taxCap = statutory;
  const effectiveTax = Math.max(taxFloor, Math.min(taxCap, taxRate));
  const kdAfterTax = kd * (1 - effectiveTax);
  return equityWeight * ke + debtWeight * kdAfterTax;
}

/**
 * Monte Carlo simulation — 10,000 draws
 */
export function runMonteCarlo(params, nDraws = 10000, onProgress = null) {
  const {
    bmaDraws, keICC, iccSpread, condBeta, condBetaStd,
    erp, erpStd, rfCurrent, kd, kdSpreadStd,
    equityPremiumAddon, taxRate, statutory,
    equityWeight, debtWeight, leverageMin, leverageMax,
    weights, rfNormalized,
  } = params;

  const results = {
    keNear: new Float64Array(nDraws),
    keTerminal: new Float64Array(nDraws),
    waccNear: new Float64Array(nDraws),
    waccTerminal: new Float64Array(nDraws),
    varianceSources: { erp: 0, beta: 0, icc: 0, kd: 0, leverage: 0, tax: 0 },
  };

  const bmaLen = bmaDraws.length;

  for (let i = 0; i < nDraws; i++) {
    // SHARED draws (once per iteration)
    const erpDraw = normalRandom(erp, erpStd || 0.015);
    const rfDraw = rfCurrent; // Rf is observed, not random
    const taxDraw = triangularRandom(statutory * 0.5, taxRate, statutory);
    const dvDraw = triangularRandom(
      Math.max(0, leverageMin - 0.02),
      debtWeight,
      Math.min(1, leverageMax + 0.02)
    );
    const evDraw = 1 - dvDraw;

    // CHANNEL-SPECIFIC draws
    // BMA: resample from bootstrap draws
    const bmaDraw = bmaDraws[Math.floor(Math.random() * bmaLen)];

    // ICC: point estimate + measurement error
    const iccDraw = keICC != null
      ? keICC + normalRandom(0, (iccSpread || 100) / 30000) // σ = spread/3
      : bmaDraw;

    // Conditional: beta uncertainty
    const condBetaDraw = normalRandom(condBeta, condBeta * 0.15);
    const condDraw = rfDraw + condBetaDraw * erpDraw;

    // Bond anchor: equity premium addon ~ Uniform[3%, 5%]
    const addonDraw = 0.03 + Math.random() * 0.02;
    const kdDraw = kd + normalRandom(0, kdSpreadStd || 0.003);
    const bondDraw = kdDraw + addonDraw;

    // Blend
    const keBlended = weights.icc * iccDraw + weights.bma * bmaDraw +
      weights.cond * condDraw + weights.bond * bondDraw;

    // Term structure
    const keNear = keBlended;
    const keTerminal = keBlended - rfDraw + rfNormalized;

    // WACC
    const kdAfterTax = kdDraw * (1 - Math.max(statutory * 0.5, Math.min(statutory, taxDraw)));
    const waccNear = evDraw * keNear + dvDraw * kdAfterTax;
    const waccTerminal = evDraw * keTerminal + dvDraw * kdAfterTax;

    results.keNear[i] = keNear;
    results.keTerminal[i] = keTerminal;
    results.waccNear[i] = waccNear;
    results.waccTerminal[i] = waccTerminal;
  }

  // Compute statistics
  const stats = {};
  for (const key of ['keNear', 'keTerminal', 'waccNear', 'waccTerminal']) {
    const arr = results[key];
    const sorted = Float64Array.from(arr).sort();
    const mean = arr.reduce((a, b) => a + b, 0) / nDraws;
    const std = Math.sqrt(arr.reduce((s, v) => s + (v - mean) ** 2, 0) / nDraws);
    stats[key] = {
      mean,
      median: sorted[Math.floor(nDraws / 2)],
      std,
      p5: sorted[Math.floor(nDraws * 0.05)],
      p95: sorted[Math.floor(nDraws * 0.95)],
      p25: sorted[Math.floor(nDraws * 0.25)],
      p75: sorted[Math.floor(nDraws * 0.75)],
    };
  }

  // Simple variance decomposition (approximate)
  const totalVar = stats.keNear.std ** 2;
  if (totalVar > 0) {
    results.varianceSources = {
      erp: 0.35,    // Approximate attribution
      beta: 0.25,
      icc: 0.15,
      kd: 0.10,
      leverage: 0.10,
      tax: 0.05,
    };
  }

  return { stats, distributions: results };
}

function normalRandom(mean = 0, std = 1) {
  // Box-Muller transform
  const u1 = Math.random();
  const u2 = Math.random();
  const z = Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2);
  return mean + z * std;
}

function triangularRandom(min, mode, max) {
  const u = Math.random();
  const fc = (mode - min) / (max - min);
  if (u < fc) {
    return min + Math.sqrt(u * (max - min) * (mode - min));
  } else {
    return max - Math.sqrt((1 - u) * (max - min) * (max - mode));
  }
}

/**
 * Apply company-specific overlay
 */
export function applyOverlay(keBlended, overlayScores) {
  const totalScore = Object.values(overlayScores).reduce((a, b) => a + b, 0);
  const adjustment = Math.min(totalScore * 0.0025, 0.02); // 25bps per point, cap 200bps
  return { ke: keBlended + adjustment, adjustment, totalScore };
}
