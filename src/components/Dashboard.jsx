import React from 'react';

function HeroCard({ label, value, ci, sublabel }) {
  return (
    <div className="rounded-lg p-4" style={{ background: 'var(--bg-card)', border: '1px solid var(--border)' }}>
      <div className="text-xs uppercase tracking-wider mb-1" style={{ color: 'var(--text-muted)' }}>{label}</div>
      <div className="font-mono text-2xl font-bold" style={{ color: 'var(--accent)' }}>
        {(value * 100).toFixed(2)}%
      </div>
      {ci && (
        <div className="font-mono text-xs mt-1" style={{ color: 'var(--text-secondary)' }}>
          90% CI: {(ci.p5 * 100).toFixed(2)}% – {(ci.p95 * 100).toFixed(2)}%
        </div>
      )}
      {sublabel && <div className="text-xs mt-1" style={{ color: 'var(--text-muted)' }}>{sublabel}</div>}
    </div>
  );
}

function ChannelCard({ label, value, weight, details }) {
  return (
    <div className="rounded-lg p-3" style={{ background: 'var(--bg-card)', border: '1px solid var(--border)' }}>
      <div className="flex items-center justify-between mb-1">
        <span className="text-xs font-semibold" style={{ color: 'var(--text-secondary)' }}>{label}</span>
        <span className="text-xs font-mono px-1.5 py-0.5 rounded" style={{ background: 'var(--bg-secondary)', color: 'var(--text-muted)' }}>
          {(weight * 100).toFixed(0)}%
        </span>
      </div>
      <div className="font-mono text-lg font-bold" style={{ color: value != null ? 'var(--text-primary)' : 'var(--text-muted)' }}>
        {value != null ? `${(value * 100).toFixed(2)}%` : 'N/A'}
      </div>
      {details && <div className="text-xs mt-1" style={{ color: 'var(--text-muted)' }}>{details}</div>}
    </div>
  );
}

export default function Dashboard({ results }) {
  const r = results;
  const mc = r.mcResult?.stats;

  return (
    <div className="space-y-4">
      {/* Circuit Breaker Alert */}
      {r.circuitBreakerTriggered && (
        <div className="rounded-lg px-4 py-3" style={{ background: 'rgba(239,68,68,0.1)', border: '1px solid rgba(239,68,68,0.3)' }}>
          <div className="flex items-center gap-2">
            <span className="text-lg">⚠️</span>
            <div>
              <div className="text-sm font-semibold" style={{ color: 'var(--danger)' }}>CIRCUIT BREAKER TRIGGERED — DIAGNOSTIC ONLY</div>
              <div className="text-xs" style={{ color: 'var(--text-secondary)' }}>
                |Ke_BMA − Ke_ICC| {'>'} 300 bps. Results shown for diagnostic purposes only — NOT for DCF use.
                Likely causes: stale consensus, structural break, regime-spanning beta window, post-shock contamination.
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Warnings */}
      {r.warnings?.length > 0 && (
        <div className="rounded-lg px-4 py-2" style={{ background: 'rgba(245,158,11,0.1)', border: '1px solid rgba(245,158,11,0.2)' }}>
          {r.warnings.map((w, i) => (
            <div key={i} className="flex items-center gap-2 py-0.5">
              <span className="text-xs">⚠️</span>
              <span className="text-xs" style={{ color: 'var(--warning)' }}>
                <strong>{w.field}:</strong> {w.msg}
              </span>
            </div>
          ))}
        </div>
      )}

      {/* Hero Numbers */}
      <div className="grid grid-cols-4 gap-3">
        <HeroCard label="WACC Near-Term" value={r.waccNear} ci={mc?.waccNear} sublabel="Current cycle" />
        <HeroCard label="WACC Terminal" value={r.waccTerminal} ci={mc?.waccTerminal} sublabel="Steady state" />
        <HeroCard label="Ke Near-Term" value={r.keNear} ci={mc?.keNear} sublabel="Cost of equity" />
        <HeroCard label="Ke Terminal" value={r.keTerminal} ci={mc?.keTerminal} sublabel="Long-run Ke" />
      </div>

      {/* Regime Badge & Key Inputs */}
      <div className="grid grid-cols-3 gap-3">
        <div className="rounded-lg p-3" style={{ background: 'var(--bg-card)', border: '1px solid var(--border)' }}>
          <div className="text-xs uppercase tracking-wider mb-2" style={{ color: 'var(--text-muted)' }}>Blending Regime</div>
          <span
            className="px-2 py-1 rounded text-xs font-semibold"
            style={{
              background: r.blendConfig.regime === 'STRESS' ? 'rgba(239,68,68,0.2)' :
                r.blendConfig.regime === 'High-Quality' ? 'rgba(16,185,129,0.2)' : 'rgba(245,158,11,0.2)',
              color: r.blendConfig.regime === 'STRESS' ? 'var(--danger)' :
                r.blendConfig.regime === 'High-Quality' ? 'var(--success)' : 'var(--warning)',
            }}
          >
            {r.blendConfig.regime}
          </span>
          <div className="mt-2 space-y-1">
            <div className="flex justify-between text-xs">
              <span style={{ color: 'var(--text-muted)' }}>ICC</span>
              <span className="font-mono" style={{ color: 'var(--text-secondary)' }}>{(r.blendConfig.weights.icc * 100).toFixed(0)}%</span>
            </div>
            <div className="flex justify-between text-xs">
              <span style={{ color: 'var(--text-muted)' }}>BMA</span>
              <span className="font-mono" style={{ color: 'var(--text-secondary)' }}>{(r.blendConfig.weights.bma * 100).toFixed(0)}%</span>
            </div>
            <div className="flex justify-between text-xs">
              <span style={{ color: 'var(--text-muted)' }}>Conditional</span>
              <span className="font-mono" style={{ color: 'var(--text-secondary)' }}>{(r.blendConfig.weights.cond * 100).toFixed(0)}%</span>
            </div>
            <div className="flex justify-between text-xs">
              <span style={{ color: 'var(--text-muted)' }}>Bond</span>
              <span className="font-mono" style={{ color: 'var(--text-secondary)' }}>{(r.blendConfig.weights.bond * 100).toFixed(0)}%</span>
            </div>
          </div>
        </div>

        <div className="rounded-lg p-3" style={{ background: 'var(--bg-card)', border: '1px solid var(--border)' }}>
          <div className="text-xs uppercase tracking-wider mb-2" style={{ color: 'var(--text-muted)' }}>Key Inputs</div>
          <div className="space-y-1.5">
            <Row label="Rf (10Y UST)" value={`${(r.rfCurrent * 100).toFixed(2)}%`} />
            <Row label="Rf (normalized)" value={`${(r.rfNormalized * 100).toFixed(2)}%`} />
            <Row label="ERP" value={`${(r.erp * 100).toFixed(2)}%`} />
            <Row label="Kd" value={`${(r.kdResult.kd * 100).toFixed(2)}%`} />
            <Row label="VIX" value={r.vix?.toFixed(1)} />
            <Row label="Baa-Aaa" value={`${(r.baaAaaSpread * 10000).toFixed(0)} bps`} />
          </div>
        </div>

        <div className="rounded-lg p-3" style={{ background: 'var(--bg-card)', border: '1px solid var(--border)' }}>
          <div className="text-xs uppercase tracking-wider mb-2" style={{ color: 'var(--text-muted)' }}>Capital Structure</div>
          <div className="space-y-1.5">
            <Row label="Price" value={`$${r.currentPrice?.toFixed(2)}`} />
            <Row label="Market Cap" value={`$${(r.marketCap / 1e9).toFixed(1)}B`} />
            <Row label="E/V" value={`${(r.equityWeight * 100).toFixed(1)}%`} />
            <Row label="D/V" value={`${(r.debtWeight * 100).toFixed(1)}%`} />
            <Row label="Tax Rate" value={`${(r.effectiveTax * 100).toFixed(1)}%`} />
            <Row label="Kd (after-tax)" value={`${(r.kdResult.kd * (1 - r.effectiveTax) * 100).toFixed(2)}%`} />
          </div>
        </div>
      </div>

      {/* Channel Breakdown */}
      <div>
        <h3 className="text-xs uppercase tracking-wider mb-2" style={{ color: 'var(--text-muted)' }}>Channel Breakdown</h3>
        <div className="grid grid-cols-4 gap-3">
          <ChannelCard
            label="Factor BMA"
            value={r.keBMA}
            weight={r.blendConfig.weights.bma}
            details={r.bmaResult?.bucket?.name}
          />
          <ChannelCard
            label="Implied (ICC)"
            value={r.keICC}
            weight={r.blendConfig.weights.icc}
            details={r.iccResult ? `${r.iccResult.nSurviving} methods survived` : 'Skipped'}
          />
          <ChannelCard
            label="Conditional"
            value={r.keCond}
            weight={r.blendConfig.weights.cond}
            details={`β_cond = ${r.condResult?.beta?.toFixed(2)}`}
          />
          <ChannelCard
            label="Bond Anchor"
            value={r.keBond}
            weight={r.blendConfig.weights.bond}
            details={r.kdResult?.source}
          />
        </div>
      </div>

      {/* Overlay Summary */}
      <div className="rounded-lg p-3" style={{ background: 'var(--bg-card)', border: '1px solid var(--border)' }}>
        <div className="flex items-center justify-between">
          <span className="text-xs uppercase tracking-wider" style={{ color: 'var(--text-muted)' }}>Company-Specific Overlay</span>
          <span className="font-mono text-sm" style={{ color: r.overlayResult.adjustment > 0 ? 'var(--warning)' : 'var(--text-secondary)' }}>
            +{(r.overlayResult.adjustment * 10000).toFixed(0)} bps
          </span>
        </div>
      </div>
    </div>
  );
}

function Row({ label, value }) {
  return (
    <div className="flex justify-between text-xs">
      <span style={{ color: 'var(--text-muted)' }}>{label}</span>
      <span className="font-mono" style={{ color: 'var(--text-primary)' }}>{value}</span>
    </div>
  );
}
