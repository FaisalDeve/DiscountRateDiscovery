import React, { useState } from 'react';

const CREDIT_RATINGS = [
  'Not Rated', 'AAA', 'AA+', 'AA', 'AA-', 'A+', 'A', 'A-',
  'BBB+', 'BBB', 'BBB-', 'BB+', 'BB', 'BB-', 'B+', 'B', 'B-',
  'CCC', 'CC', 'C', 'D',
];

function Section({ title, defaultOpen = false, children }) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <div className="border-b" style={{ borderColor: 'var(--border)' }}>
      <button
        onClick={() => setOpen(!open)}
        className="w-full flex items-center justify-between px-4 py-2.5 text-xs font-semibold uppercase tracking-wider"
        style={{ color: 'var(--text-secondary)' }}
      >
        {title}
        <span style={{ color: 'var(--text-muted)' }}>{open ? '▾' : '▸'}</span>
      </button>
      {open && <div className="px-4 pb-3 space-y-2">{children}</div>}
    </div>
  );
}

function Field({ label, value, onChange, type = 'text', placeholder = '', suffix = '', required = false }) {
  return (
    <div>
      <label className="block text-xs mb-0.5" style={{ color: 'var(--text-muted)' }}>
        {label} {required && <span style={{ color: 'var(--danger)' }}>*</span>}
      </label>
      <div className="flex items-center gap-1">
        <input
          type={type}
          value={value}
          onChange={e => onChange(e.target.value)}
          placeholder={placeholder}
          className="w-full px-2 py-1 rounded text-xs font-mono"
          style={{
            background: 'var(--bg-card)',
            border: `1px solid ${required && !value ? 'rgba(239,68,68,0.4)' : 'var(--border)'}`,
            color: 'var(--text-primary)',
          }}
        />
        {suffix && <span className="text-xs flex-shrink-0" style={{ color: 'var(--text-muted)' }}>{suffix}</span>}
      </div>
    </div>
  );
}

function Select({ label, value, onChange, options }) {
  return (
    <div>
      <label className="block text-xs mb-0.5" style={{ color: 'var(--text-muted)' }}>{label}</label>
      <select
        value={value}
        onChange={e => onChange(e.target.value)}
        className="w-full px-2 py-1 rounded text-xs font-mono"
        style={{ background: 'var(--bg-card)', border: '1px solid var(--border)', color: 'var(--text-primary)' }}
      >
        {options.map(o => <option key={o} value={o}>{o}</option>)}
      </select>
    </div>
  );
}

export default function InputPanel({ inputs, updateInput, sectors }) {
  return (
    <div>
      <div className="px-4 py-2 border-b" style={{ borderColor: 'var(--border)' }}>
        <h2 className="text-xs font-semibold uppercase tracking-wider" style={{ color: 'var(--accent)' }}>
          Input Data
        </h2>
      </div>

      <Section title="1. Company Basics" defaultOpen={true}>
        <Select label="Industry Sector" value={inputs.sector} onChange={v => updateInput('sector', v)} options={sectors} />
        <Select label="Credit Rating" value={inputs.creditRating} onChange={v => updateInput('creditRating', v)} options={CREDIT_RATINGS} />
      </Section>

      <Section title="2. Analyst Consensus" defaultOpen={true}>
        <div className="grid grid-cols-2 gap-2">
          <Field label="EPS FY1" value={inputs.epsFY1} onChange={v => updateInput('epsFY1', v)} type="number" placeholder="6.70" required />
          <Field label="EPS FY2" value={inputs.epsFY2} onChange={v => updateInput('epsFY2', v)} type="number" placeholder="7.35" />
          <Field label="EPS FY3" value={inputs.epsFY3} onChange={v => updateInput('epsFY3', v)} type="number" placeholder="7.90" />
          <Field label="EPS FY4" value={inputs.epsFY4} onChange={v => updateInput('epsFY4', v)} type="number" placeholder="8.40" />
          <Field label="EPS FY5" value={inputs.epsFY5} onChange={v => updateInput('epsFY5', v)} type="number" placeholder="8.95" />
          <Field label="DPS FY1" value={inputs.dpsFY1} onChange={v => updateInput('dpsFY1', v)} type="number" placeholder="1.00" />
        </div>
        <Field label="Long-Term Growth (LTG)" value={inputs.ltg} onChange={v => updateInput('ltg', v)} type="number" placeholder="8" suffix="%" />
        <Field label="Analyst Count" value={inputs.analystCount} onChange={v => updateInput('analystCount', v)} type="number" placeholder="38" />
        <Field label="EPS Dispersion (σ)" value={inputs.epsDispersion} onChange={v => updateInput('epsDispersion', v)} type="number" placeholder="0.12" />
        <div className="grid grid-cols-2 gap-2">
          <Field label="Revisions Up (90d)" value={inputs.revisionsUp} onChange={v => updateInput('revisionsUp', v)} type="number" placeholder="20" />
          <Field label="Revisions Down (90d)" value={inputs.revisionsDown} onChange={v => updateInput('revisionsDown', v)} type="number" placeholder="5" />
        </div>
      </Section>

      <Section title="3. Balance Sheet">
        <Field label="Book Value/Share" value={inputs.bvps} onChange={v => updateInput('bvps', v)} type="number" placeholder="4.25" suffix="$" />
        <Field label="Total Debt (book)" value={inputs.totalDebt} onChange={v => updateInput('totalDebt', v)} type="number" placeholder="108000" suffix="$M" />
        <Field label="Interest Expense" value={inputs.interestExpense} onChange={v => updateInput('interestExpense', v)} type="number" placeholder="3900" suffix="$M" />
        <Field label="EBIT" value={inputs.ebit} onChange={v => updateInput('ebit', v)} type="number" placeholder="123000" suffix="$M" />
        <Field label="Effective Tax Rate" value={inputs.effectiveTaxRate} onChange={v => updateInput('effectiveTaxRate', v)} type="number" placeholder="16" suffix="%" />
        <Field label="Industry Median ROE" value={inputs.industryMedianROE} onChange={v => updateInput('industryMedianROE', v)} type="number" placeholder="25" suffix="%" />
      </Section>

      <Section title="4. Debt Market (Optional)">
        <Field label="Bond YTM" value={inputs.bondYTM} onChange={v => updateInput('bondYTM', v)} type="number" placeholder="4.5" suffix="%" />
        <Field label="CDS 5Y Spread" value={inputs.cdsSpread} onChange={v => updateInput('cdsSpread', v)} type="number" placeholder="50" suffix="bps" />
      </Section>

      <Section title="5. Overrides">
        <Field label="Target D/V Ratio" value={inputs.targetDV} onChange={v => updateInput('targetDV', v)} type="number" placeholder="Auto" suffix="%" />
        <Field label="Custom ERP" value={inputs.customERP} onChange={v => updateInput('customERP', v)} type="number" placeholder="Auto" suffix="%" />
        <div>
          <label className="block text-xs mb-0.5" style={{ color: 'var(--text-muted)' }}>
            Factor Premium Shrinkage: {inputs.shrinkage}
          </label>
          <input
            type="range" min="0" max="1" step="0.05"
            value={inputs.shrinkage}
            onChange={e => updateInput('shrinkage', e.target.value)}
            className="w-full"
          />
          <div className="flex justify-between text-xs" style={{ color: 'var(--text-muted)' }}>
            <span>0 (none)</span><span>1 (full)</span>
          </div>
        </div>
      </Section>
    </div>
  );
}
