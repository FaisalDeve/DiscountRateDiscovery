import React from 'react';
import { BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer, PieChart, Pie, Cell } from 'recharts';

const COLORS = ['#d4a017', '#10b981', '#3b82f6', '#f59e0b', '#ef4444', '#8b5cf6'];

export default function DiagnosticsPanel({ results, activeTab }) {
  if (activeTab === 'factorBMA') return <FactorBMATab results={results} />;
  if (activeTab === 'icc') return <ICCTab results={results} />;
  if (activeTab === 'monteCarlo') return <MonteCarloTab results={results} />;
  if (activeTab === 'dataAudit') return <DataAuditTab results={results} />;
  return null;
}

function FactorBMATab({ results }) {
  const bma = results.bmaResult;
  const reg = bma?.regressions;

  const modelData = [
    { name: 'CAPM', ke: bma?.perModelKe?.capm, beta: reg?.capm?.betas?.[0], r2: reg?.capm?.rSquared },
    { name: 'FF5', ke: bma?.perModelKe?.ff5, beta: reg?.ff5?.betas?.[0], r2: reg?.ff5?.rSquared },
    { name: 'q-Factor', ke: bma?.perModelKe?.qfactor, beta: reg?.qfactor?.betas?.[0], r2: reg?.qfactor?.rSquared },
    { name: 'D-CAPM', ke: bma?.perModelKe?.dcapm, beta: reg?.dcapm?.beta, r2: null },
  ];

  const chartData = modelData.filter(m => m.ke != null).map(m => ({
    name: m.name,
    Ke: +(m.ke * 100).toFixed(2),
  }));

  return (
    <div className="space-y-4">
      <h3 className="text-sm font-semibold" style={{ color: 'var(--accent)' }}>Factor BMA Diagnostics</h3>

      {/* Bucket assignment */}
      <div className="rounded-lg p-3" style={{ background: 'var(--bg-card)', border: '1px solid var(--border)' }}>
        <div className="text-xs" style={{ color: 'var(--text-muted)' }}>
          Bucket: <span className="font-semibold" style={{ color: 'var(--text-primary)' }}>{bma?.bucket?.name}</span>
          {' | '}Weights: [{bma?.bucket?.weights?.map(w => (w * 100).toFixed(0) + '%').join(', ')}]
          {' | '}Obs: {reg?.n || 'N/A'}
          {reg?.shortWindow && <span style={{ color: 'var(--warning)' }}> ⚠️ Short window ({'<'}60 months)</span>}
        </div>
      </div>

      {/* Per-model table */}
      <div className="rounded-lg overflow-hidden" style={{ border: '1px solid var(--border)' }}>
        <table className="w-full text-xs">
          <thead>
            <tr style={{ background: 'var(--bg-card)' }}>
              <th className="px-3 py-2 text-left" style={{ color: 'var(--text-muted)' }}>Model</th>
              <th className="px-3 py-2 text-right" style={{ color: 'var(--text-muted)' }}>Ke</th>
              <th className="px-3 py-2 text-right" style={{ color: 'var(--text-muted)' }}>β (mkt)</th>
              <th className="px-3 py-2 text-right" style={{ color: 'var(--text-muted)' }}>R²</th>
            </tr>
          </thead>
          <tbody>
            {modelData.map((m, i) => (
              <tr key={i} style={{ borderTop: '1px solid var(--border)' }}>
                <td className="px-3 py-2 font-medium" style={{ color: 'var(--text-primary)' }}>{m.name}</td>
                <td className="px-3 py-2 text-right font-mono" style={{ color: m.ke != null ? 'var(--accent)' : 'var(--text-muted)' }}>
                  {m.ke != null ? `${(m.ke * 100).toFixed(2)}%` : 'N/A'}
                </td>
                <td className="px-3 py-2 text-right font-mono" style={{ color: 'var(--text-secondary)' }}>
                  {m.beta != null ? m.beta.toFixed(3) : 'N/A'}
                </td>
                <td className="px-3 py-2 text-right font-mono" style={{ color: 'var(--text-secondary)' }}>
                  {m.r2 != null ? (m.r2 * 100).toFixed(1) + '%' : '—'}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* FF5 betas detail */}
      {reg?.ff5 && (
        <div className="rounded-lg p-3" style={{ background: 'var(--bg-card)', border: '1px solid var(--border)' }}>
          <div className="text-xs font-semibold mb-2" style={{ color: 'var(--text-secondary)' }}>FF5 Factor Betas</div>
          <div className="grid grid-cols-5 gap-2">
            {['MktRF', 'SMB', 'HML', 'RMW', 'CMA'].map((f, i) => (
              <div key={f} className="text-center">
                <div className="text-xs" style={{ color: 'var(--text-muted)' }}>{f}</div>
                <div className="font-mono text-sm" style={{ color: 'var(--text-primary)' }}>
                  {reg.ff5.betas[i]?.toFixed(3) || 'N/A'}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Factor premia */}
      {bma?.ffPremia && (
        <div className="rounded-lg p-3" style={{ background: 'var(--bg-card)', border: '1px solid var(--border)' }}>
          <div className="text-xs font-semibold mb-2" style={{ color: 'var(--text-secondary)' }}>
            Factor Premia (annualized, before shrinkage)
          </div>
          <div className="grid grid-cols-5 gap-2">
            {Object.entries(bma.ffPremia).map(([f, v]) => (
              <div key={f} className="text-center">
                <div className="text-xs" style={{ color: 'var(--text-muted)' }}>{f}</div>
                <div className="font-mono text-sm" style={{ color: 'var(--text-primary)' }}>
                  {(v * 1200).toFixed(2)}%
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Bar chart */}
      {chartData.length > 0 && (
        <div className="rounded-lg p-3" style={{ background: 'var(--bg-card)', border: '1px solid var(--border)' }}>
          <div className="text-xs font-semibold mb-2" style={{ color: 'var(--text-secondary)' }}>Ke by Model (%)</div>
          <ResponsiveContainer width="100%" height={200}>
            <BarChart data={chartData}>
              <XAxis dataKey="name" tick={{ fill: '#9ca3af', fontSize: 11 }} />
              <YAxis tick={{ fill: '#9ca3af', fontSize: 11 }} />
              <Tooltip contentStyle={{ background: '#1a2236', border: '1px solid #2a3654', fontSize: 11 }} />
              <Bar dataKey="Ke" fill="#d4a017" radius={[4, 4, 0, 0]} />
            </BarChart>
          </ResponsiveContainer>
        </div>
      )}

      {/* BMA distribution stats */}
      <div className="rounded-lg p-3" style={{ background: 'var(--bg-card)', border: '1px solid var(--border)' }}>
        <div className="text-xs font-semibold mb-2" style={{ color: 'var(--text-secondary)' }}>BMA Posterior Distribution</div>
        <div className="grid grid-cols-4 gap-3">
          <Stat label="Mean" value={`${(bma?.mean * 100).toFixed(2)}%`} />
          <Stat label="Std Dev" value={`${(bma?.std * 100).toFixed(2)}%`} />
          <Stat label="P5" value={`${(bma?.p5 * 100).toFixed(2)}%`} />
          <Stat label="P95" value={`${(bma?.p95 * 100).toFixed(2)}%`} />
        </div>
      </div>
    </div>
  );
}

function ICCTab({ results }) {
  const icc = results.iccResult;

  return (
    <div className="space-y-4">
      <h3 className="text-sm font-semibold" style={{ color: 'var(--accent)' }}>Implied Cost of Capital Diagnostics</h3>

      {/* Summary */}
      <div className="rounded-lg p-3" style={{ background: 'var(--bg-card)', border: '1px solid var(--border)' }}>
        <div className="grid grid-cols-3 gap-3">
          <Stat label="Ke_ICC (median)" value={icc?.ke != null ? `${(icc.ke * 100).toFixed(2)}%` : 'N/A'} />
          <Stat label="ICC Spread" value={icc?.spread != null ? `${icc.spread.toFixed(0)} bps` : 'N/A'} />
          <Stat label="Methods Surviving" value={`${icc?.nSurviving || 0} / 5`} />
        </div>
      </div>

      {/* Surviving methods */}
      {icc?.methods?.length > 0 && (
        <div className="rounded-lg overflow-hidden" style={{ border: '1px solid var(--border)' }}>
          <table className="w-full text-xs">
            <thead>
              <tr style={{ background: 'var(--bg-card)' }}>
                <th className="px-3 py-2 text-left" style={{ color: 'var(--text-muted)' }}>Method</th>
                <th className="px-3 py-2 text-right" style={{ color: 'var(--text-muted)' }}>Ke</th>
              </tr>
            </thead>
            <tbody>
              {icc.methods.map((m, i) => (
                <tr key={i} style={{ borderTop: '1px solid var(--border)' }}>
                  <td className="px-3 py-2" style={{ color: 'var(--text-primary)' }}>{m.method}</td>
                  <td className="px-3 py-2 text-right font-mono" style={{ color: 'var(--accent)' }}>
                    {(m.ke * 100).toFixed(2)}%
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* Excluded methods / filters */}
      {icc?.excluded?.length > 0 && (
        <div className="rounded-lg p-3" style={{ background: 'rgba(239,68,68,0.05)', border: '1px solid rgba(239,68,68,0.2)' }}>
          <div className="text-xs font-semibold mb-2" style={{ color: 'var(--danger)' }}>Excluded by Filters</div>
          {icc.excluded.map((e, i) => (
            <div key={i} className="text-xs py-0.5" style={{ color: 'var(--text-secondary)' }}>
              <span className="font-mono" style={{ color: 'var(--danger)' }}>[{e.filter}]</span> {e.reason}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function MonteCarloTab({ results }) {
  const mc = results.mcResult;
  if (!mc) return <div className="text-sm" style={{ color: 'var(--text-muted)' }}>Monte Carlo not available</div>;

  // Build histogram data for WACC
  const waccDraws = Array.from(mc.distributions.waccNear);
  const bins = buildHistogram(waccDraws, 40);

  // Variance decomposition
  const varData = Object.entries(mc.distributions.varianceSources).map(([key, val]) => ({
    name: key.charAt(0).toUpperCase() + key.slice(1),
    value: +(val * 100).toFixed(1),
  }));

  return (
    <div className="space-y-4">
      <h3 className="text-sm font-semibold" style={{ color: 'var(--accent)' }}>Monte Carlo Diagnostics (10,000 draws)</h3>

      {/* Stats table */}
      <div className="rounded-lg overflow-hidden" style={{ border: '1px solid var(--border)' }}>
        <table className="w-full text-xs">
          <thead>
            <tr style={{ background: 'var(--bg-card)' }}>
              <th className="px-3 py-2 text-left" style={{ color: 'var(--text-muted)' }}>Metric</th>
              <th className="px-3 py-2 text-right" style={{ color: 'var(--text-muted)' }}>Mean</th>
              <th className="px-3 py-2 text-right" style={{ color: 'var(--text-muted)' }}>Median</th>
              <th className="px-3 py-2 text-right" style={{ color: 'var(--text-muted)' }}>P5</th>
              <th className="px-3 py-2 text-right" style={{ color: 'var(--text-muted)' }}>P95</th>
              <th className="px-3 py-2 text-right" style={{ color: 'var(--text-muted)' }}>Std</th>
            </tr>
          </thead>
          <tbody>
            {['keNear', 'keTerminal', 'waccNear', 'waccTerminal'].map(key => {
              const s = mc.stats[key];
              const label = key === 'keNear' ? 'Ke (Near)' : key === 'keTerminal' ? 'Ke (Terminal)' : key === 'waccNear' ? 'WACC (Near)' : 'WACC (Terminal)';
              return (
                <tr key={key} style={{ borderTop: '1px solid var(--border)' }}>
                  <td className="px-3 py-2 font-medium" style={{ color: 'var(--text-primary)' }}>{label}</td>
                  <td className="px-3 py-2 text-right font-mono" style={{ color: 'var(--accent)' }}>{(s.mean * 100).toFixed(2)}%</td>
                  <td className="px-3 py-2 text-right font-mono" style={{ color: 'var(--text-secondary)' }}>{(s.median * 100).toFixed(2)}%</td>
                  <td className="px-3 py-2 text-right font-mono" style={{ color: 'var(--text-secondary)' }}>{(s.p5 * 100).toFixed(2)}%</td>
                  <td className="px-3 py-2 text-right font-mono" style={{ color: 'var(--text-secondary)' }}>{(s.p95 * 100).toFixed(2)}%</td>
                  <td className="px-3 py-2 text-right font-mono" style={{ color: 'var(--text-secondary)' }}>{(s.std * 100).toFixed(2)}%</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {/* WACC Distribution Histogram */}
      <div className="rounded-lg p-3" style={{ background: 'var(--bg-card)', border: '1px solid var(--border)' }}>
        <div className="text-xs font-semibold mb-2" style={{ color: 'var(--text-secondary)' }}>WACC Near-Term Distribution</div>
        <ResponsiveContainer width="100%" height={250}>
          <BarChart data={bins}>
            <XAxis dataKey="bin" tick={{ fill: '#9ca3af', fontSize: 9 }} interval={4} />
            <YAxis tick={{ fill: '#9ca3af', fontSize: 10 }} />
            <Tooltip contentStyle={{ background: '#1a2236', border: '1px solid #2a3654', fontSize: 11 }} />
            <Bar dataKey="count" fill="#d4a017" radius={[2, 2, 0, 0]} />
          </BarChart>
        </ResponsiveContainer>
      </div>

      {/* Variance Decomposition */}
      <div className="rounded-lg p-3" style={{ background: 'var(--bg-card)', border: '1px solid var(--border)' }}>
        <div className="text-xs font-semibold mb-2" style={{ color: 'var(--text-secondary)' }}>Variance Decomposition (Ke)</div>
        <div className="flex gap-6">
          <div style={{ width: 200, height: 200 }}>
            <ResponsiveContainer>
              <PieChart>
                <Pie data={varData} dataKey="value" nameKey="name" cx="50%" cy="50%" outerRadius={80} label={false}>
                  {varData.map((_, i) => <Cell key={i} fill={COLORS[i % COLORS.length]} />)}
                </Pie>
                <Tooltip contentStyle={{ background: '#1a2236', border: '1px solid #2a3654', fontSize: 11 }} />
              </PieChart>
            </ResponsiveContainer>
          </div>
          <div className="flex-1 space-y-1.5 pt-2">
            {varData.map((d, i) => (
              <div key={d.name} className="flex items-center gap-2 text-xs">
                <div className="w-3 h-3 rounded" style={{ background: COLORS[i % COLORS.length] }} />
                <span style={{ color: 'var(--text-secondary)' }}>{d.name}</span>
                <span className="ml-auto font-mono" style={{ color: 'var(--text-primary)' }}>{d.value}%</span>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

function DataAuditTab({ results }) {
  const r = results;
  const items = [
    { field: 'Stock Price', value: r.currentPrice ? `$${r.currentPrice.toFixed(2)}` : 'N/A', source: 'Yahoo Finance', ok: !!r.currentPrice },
    { field: 'Market Cap', value: r.marketCap ? `$${(r.marketCap / 1e9).toFixed(1)}B` : 'N/A', source: 'Yahoo Finance', ok: !!r.marketCap },
    { field: 'Rf (10Y UST)', value: `${(r.rfCurrent * 100).toFixed(2)}%`, source: 'FRED DGS10', ok: r.rfCurrent > 0 },
    { field: 'Rf (30Y UST)', value: `${(r.rf30y * 100).toFixed(2)}%`, source: 'FRED DGS30', ok: r.rf30y > 0 },
    { field: 'Rf (normalized)', value: `${(r.rfNormalized * 100).toFixed(2)}%`, source: 'max(20Y avg, 30Y)', ok: true },
    { field: 'ERP', value: `${(r.erp * 100).toFixed(2)}%`, source: 'Damodaran / Custom', ok: r.erp > 0 },
    { field: 'VIX', value: r.vix?.toFixed(1), source: 'FRED VIXCLS', ok: r.vix > 0 },
    { field: 'Baa-Aaa Spread', value: `${(r.baaAaaSpread * 10000).toFixed(0)} bps`, source: 'FRED BAA/AAA', ok: r.baaAaaSpread > 0 },
    { field: 'Kd', value: `${(r.kdResult.kd * 100).toFixed(2)}%`, source: r.kdResult.source, ok: r.kdResult.confidence !== 'low' },
    { field: 'FF5 Factors', value: r.bmaResult?.regressions ? `${r.bmaResult.regressions.n} obs` : 'N/A', source: 'Ken French', ok: !!r.bmaResult?.regressions },
    { field: 'Cond Beta', value: r.condResult?.beta?.toFixed(3), source: 'EWMA (λ=0.94)', ok: !!r.condResult?.beta },
    { field: 'ICC Methods', value: `${r.iccResult?.nSurviving || 0} / 5`, source: 'User inputs', ok: (r.iccResult?.nSurviving || 0) >= 2 },
  ];

  const completeness = items.filter(i => i.ok).length / items.length;

  return (
    <div className="space-y-4">
      <h3 className="text-sm font-semibold" style={{ color: 'var(--accent)' }}>Data Audit</h3>

      <div className="rounded-lg p-3" style={{ background: 'var(--bg-card)', border: '1px solid var(--border)' }}>
        <div className="flex items-center gap-2 mb-2">
          <span className="text-xs" style={{ color: 'var(--text-muted)' }}>Data Completeness:</span>
          <span className="font-mono text-sm font-semibold" style={{ color: completeness >= 0.8 ? 'var(--success)' : 'var(--warning)' }}>
            {(completeness * 100).toFixed(0)}%
          </span>
        </div>
        <div className="w-full h-2 rounded-full overflow-hidden" style={{ background: 'var(--bg-secondary)' }}>
          <div className="h-full rounded-full" style={{ width: `${completeness * 100}%`, background: completeness >= 0.8 ? 'var(--success)' : 'var(--warning)' }} />
        </div>
      </div>

      <div className="rounded-lg overflow-hidden" style={{ border: '1px solid var(--border)' }}>
        <table className="w-full text-xs">
          <thead>
            <tr style={{ background: 'var(--bg-card)' }}>
              <th className="px-3 py-2 text-left" style={{ color: 'var(--text-muted)' }}>Field</th>
              <th className="px-3 py-2 text-right" style={{ color: 'var(--text-muted)' }}>Value</th>
              <th className="px-3 py-2 text-left" style={{ color: 'var(--text-muted)' }}>Source</th>
              <th className="px-3 py-2 text-center" style={{ color: 'var(--text-muted)' }}>Status</th>
            </tr>
          </thead>
          <tbody>
            {items.map((item, i) => (
              <tr key={i} style={{ borderTop: '1px solid var(--border)' }}>
                <td className="px-3 py-2" style={{ color: 'var(--text-primary)' }}>{item.field}</td>
                <td className="px-3 py-2 text-right font-mono" style={{ color: 'var(--text-secondary)' }}>{item.value}</td>
                <td className="px-3 py-2" style={{ color: 'var(--text-muted)' }}>{item.source}</td>
                <td className="px-3 py-2 text-center">
                  <span style={{ color: item.ok ? 'var(--success)' : 'var(--warning)' }}>
                    {item.ok ? '●' : '⚠️'}
                  </span>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="text-xs" style={{ color: 'var(--text-muted)' }}>
        Timestamp: {new Date(r.dataTimestamp).toLocaleString()}
      </div>
    </div>
  );
}

function Stat({ label, value }) {
  return (
    <div>
      <div className="text-xs" style={{ color: 'var(--text-muted)' }}>{label}</div>
      <div className="font-mono text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>{value}</div>
    </div>
  );
}

function buildHistogram(data, nBins) {
  const min = Math.min(...data);
  const max = Math.max(...data);
  const binWidth = (max - min) / nBins;
  const bins = Array(nBins).fill(0).map((_, i) => ({
    bin: ((min + (i + 0.5) * binWidth) * 100).toFixed(1) + '%',
    count: 0,
    rangeMin: min + i * binWidth,
    rangeMax: min + (i + 1) * binWidth,
  }));

  for (const val of data) {
    const idx = Math.min(Math.floor((val - min) / binWidth), nBins - 1);
    if (idx >= 0 && idx < nBins) bins[idx].count++;
  }
  return bins;
}
