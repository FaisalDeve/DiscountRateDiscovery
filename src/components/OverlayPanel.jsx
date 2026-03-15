import React from 'react';

const RISK_FACTORS = [
  {
    key: 'keyPerson',
    label: 'Key-Person / Succession',
    levels: ['Deep bench', 'CEO critical, plan exists', 'Single leader, no plan'],
  },
  {
    key: 'regulatory',
    label: 'Regulatory / Policy Overhang',
    levels: ['No exposure', 'Pending regulation', 'Active enforcement'],
  },
  {
    key: 'concentration',
    label: 'Customer / Supplier Concentration',
    levels: ['Top < 10%', 'Top 10–25%', 'Top > 25% or single supplier'],
  },
  {
    key: 'governance',
    label: 'Governance / Related-Party',
    levels: ['Clean', 'Minor concerns', 'Major red flags'],
  },
  {
    key: 'opacity',
    label: 'Business Model Opacity',
    levels: ['Simple, transparent', 'Complex but auditable', 'Black-box'],
  },
  {
    key: 'esg',
    label: 'ESG / Liability Tail Risk',
    levels: ['No exposure', 'Industry-level', 'Company-specific liability'],
  },
];

export default function OverlayPanel({ scores, onChange, adjustment }) {
  const totalScore = Object.values(scores).reduce((a, b) => a + b, 0);
  const totalBps = Math.min(totalScore * 25, 200);

  return (
    <div>
      <div className="px-4 py-2 border-b" style={{ borderColor: 'var(--border)' }}>
        <h2 className="text-xs font-semibold uppercase tracking-wider" style={{ color: 'var(--accent)' }}>
          Qualitative Overlay
        </h2>
      </div>

      <div className="px-4 py-3">
        {/* Summary */}
        <div className="rounded-lg p-3 mb-3" style={{ background: 'var(--bg-card)', border: '1px solid var(--border)' }}>
          <div className="flex items-center justify-between">
            <span className="text-xs" style={{ color: 'var(--text-muted)' }}>Adjustment</span>
            <span className="font-mono text-lg font-bold" style={{ color: totalBps > 0 ? 'var(--warning)' : 'var(--success)' }}>
              +{totalBps} bps
            </span>
          </div>
          <div className="text-xs mt-1" style={{ color: 'var(--text-muted)' }}>
            Score: {totalScore}/12 (cap: 200 bps)
          </div>
          {totalScore * 25 > 200 && (
            <div className="text-xs mt-1" style={{ color: 'var(--warning)' }}>
              ⚠️ Raw: {totalScore * 25} bps, capped at 200
            </div>
          )}
        </div>

        {/* Risk factors */}
        <div className="space-y-3">
          {RISK_FACTORS.map(factor => (
            <div key={factor.key}>
              <label className="block text-xs font-medium mb-1" style={{ color: 'var(--text-secondary)' }}>
                {factor.label}
              </label>
              <div className="flex gap-1">
                {[0, 1, 2].map(level => (
                  <button
                    key={level}
                    onClick={() => onChange(factor.key, level)}
                    className="flex-1 px-1 py-1.5 rounded text-center transition-colors"
                    style={{
                      background: scores[factor.key] === level
                        ? level === 0 ? 'rgba(16,185,129,0.2)' : level === 1 ? 'rgba(245,158,11,0.2)' : 'rgba(239,68,68,0.2)'
                        : 'var(--bg-card)',
                      border: `1px solid ${scores[factor.key] === level
                        ? level === 0 ? 'rgba(16,185,129,0.4)' : level === 1 ? 'rgba(245,158,11,0.4)' : 'rgba(239,68,68,0.4)'
                        : 'var(--border)'}`,
                      color: scores[factor.key] === level
                        ? level === 0 ? 'var(--success)' : level === 1 ? 'var(--warning)' : 'var(--danger)'
                        : 'var(--text-muted)',
                      fontSize: '9px',
                    }}
                    title={factor.levels[level]}
                  >
                    {level}
                  </button>
                ))}
              </div>
              <div className="text-xs mt-0.5" style={{ color: 'var(--text-muted)', fontSize: '9px' }}>
                {factor.levels[scores[factor.key]]}
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
