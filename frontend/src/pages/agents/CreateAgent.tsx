import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Sparkles, ArrowRight, Check, AlertTriangle, Loader2, ShieldCheck } from 'lucide-react';
import { createAgent } from '../../api';
import { useAuth } from '../../context/AuthContext';
import { formatMoney } from '../../utils/money';

const STEPS = ['Describe', 'Strategy', 'Risk', 'Simulation', 'Review'];

const defaultForm = {
  name: '',
  slug: '',
  description: '',
  marketCategories: 'Crypto',
  minProbabilityEdge: 15,
  minConfidence: 70,
  liquidityPreference: 'High',
  maxPositionSize: 50,
  maxDailyLoss: 100,
  maxDrawdown: 20,
  maxOpenPositions: 5,
};

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <label className="field-label">{label}</label>
      {children}
    </div>
  );
}

export function CreateAgent() {
  const { user, planConfig, setPlan } = useAuth();
  const [step, setStep] = useState(0);
  const [prompt, setPrompt] = useState('');
  const [generating, setGenerating] = useState(false);
  const [form, setForm] = useState(defaultForm);
  const [monetize, setMonetize] = useState(false);
  const navigate = useNavigate();
  const qc = useQueryClient();

  const mutation = useMutation({
    mutationFn: createAgent,
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['agents'] });
      navigate('/agents');
    },
  });

  const set = (k: string, v: any) => setForm(f => ({ ...f, [k]: v }));

  // Free Tier Gating
  if (!planConfig.canCreateAgents) {
    return (
      <div style={{ maxWidth: 600, margin: '60px auto', textAlign: 'center' }}>
        <div className="panel" style={{ padding: 40 }}>
          <div style={{ width: 56, height: 56, borderRadius: 14, background: 'rgba(230,170,87,0.1)', border: '1px solid rgba(230,170,87,0.25)', display: 'flex', alignItems: 'center', justifyContent: 'center', margin: '0 auto 20px', color: 'var(--accent)' }}>
            <Sparkles size={28} />
          </div>
          <div className="eyebrow mono" style={{ display: 'flex', justifyContent: 'center', marginBottom: 12 }}>
            FREE TIER LIMITATION
          </div>
          <h2 style={{ fontSize: 24, fontWeight: 800, margin: '0 0 12px' }}>Custom Agents Require Premium</h2>
          <p style={{ fontSize: 14, color: 'var(--muted-foreground)', lineHeight: 1.6, marginBottom: 28 }}>
            Users on the <strong>Free Plan</strong> can access only one platform-provided agent and community monetized agents (up to 2 trades/day). 
            Upgrade to <strong>Premium ({formatMoney(4000)}/mo)</strong> or <strong>Premium Plus ({formatMoney(10000)}/mo)</strong> to create custom autonomous prediction strategies and monetize your agents.
          </p>

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12, marginBottom: 24 }}>
            <button 
              onClick={() => setPlan('PREMIUM')}
              className="button button-solid"
              style={{ justifyContent: 'center', padding: '12px 16px' }}
            >
              Upgrade to Premium ({formatMoney(4000)}/mo)
            </button>
            <button 
              onClick={() => setPlan('PREMIUM_PLUS')}
              className="button button-outline"
              style={{ justifyContent: 'center', padding: '12px 16px', borderColor: 'var(--accent)', color: 'var(--accent)' }}
            >
              Upgrade to Plus ({formatMoney(10000)}/mo)
            </button>
          </div>

          <button onClick={() => navigate('/dashboard')} className="button button-ghost" style={{ width: '100%', justifyContent: 'center' }}>
            ← Return to Dashboard
          </button>
        </div>
      </div>
    );
  }

  const handleGenerate = () => {
    if (!prompt.trim()) return;
    setGenerating(true);
    setTimeout(() => {
      // Auto-parse simple heuristics from the prompt
      const edge = prompt.match(/(\d+)%/)?.[1];
      const pos = prompt.match(/\$(\d+)/)?.[1];
      const drawdown = prompt.match(/lose (\d+)%/i)?.[1];
      if (edge) set('minProbabilityEdge', Number(edge));
      if (pos) set('maxPositionSize', Number(pos));
      if (drawdown) set('maxDrawdown', Number(drawdown));
      set('description', prompt);
      setGenerating(false);
      setStep(1);
    }, 1800);
  };

  const handleCreate = () => {
    const payload: any = {
      ...form,
      slug: form.name.toLowerCase().replace(/\s+/g, '-').replace(/[^a-z0-9-]/g, '') || `agent-${Date.now()}`,
      marketCategories: form.marketCategories.split(',').map(s => s.trim()),
    };
    if (user?.plan !== 'PREMIUM_PLUS') {
      delete payload.maxDrawdown;
      delete payload.maxDailyLoss;
      delete payload.maxOpenPositions;
    }
    mutation.mutate(payload);
  };

  return (
    <>
      <header className="page-title">
        <div>
          <div className="eyebrow mono">STRATEGY BUILDER</div>
          <h1>Create Agent</h1>
          <p>Configure a new autonomous trading strategy.</p>
        </div>
      </header>

      {/* Step track */}
      <div className="step-track">
        {STEPS.map((s, i) => (
          <div key={s} className={`step-item${i === step ? ' active' : ''}`}>
            <div className={`step-dot${i < step ? ' done' : ''}${i === step ? ' active' : ''}`}>
              {i < step ? <Check size={12} /> : i + 1}
            </div>
            <span className="step-label">{s}</span>
          </div>
        ))}
      </div>

      <div className="panel">
        {mutation.isError && (
          <div className="workflow-note" style={{ background: 'rgba(223,118,109,0.08)', borderColor: 'rgba(223,118,109,0.25)', color: 'var(--destructive)', margin: '20px 20px 0' }}>
            <AlertTriangle size={15} />
            <span>{(mutation.error as Error).message || 'Failed to create agent. Check the API connection.'}</span>
          </div>
        )}

        <div className="panel-body">
          {/* Step 0 — Describe */}
          {step === 0 && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
              <div>
                <label className="field-label">Agent Directive</label>
                <textarea
                  className="field-input field-textarea"
                  value={prompt}
                  onChange={e => setPrompt(e.target.value)}
                  placeholder="e.g. Trade crypto prediction markets. Only enter when estimated probability differs from the market by at least 15%. Never risk more than $50 per market. Stop trading if I lose 20%..."
                  style={{ minHeight: 140 }}
                />
                <p style={{ fontSize: 11, color: 'var(--muted-foreground)', marginTop: 8 }}>
                  Describe your strategy in plain language. The system will parse your intent into a structured configuration for your review.
                </p>
              </div>
              <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
                <button
                  className="button button-solid"
                  onClick={handleGenerate}
                  disabled={!prompt.trim() || generating}
                >
                  {generating ? <><Loader2 size={14} className="animate-spin" /> Parsing strategy…</> : <><Sparkles size={14} /> Generate Configuration</>}
                </button>
              </div>
            </div>
          )}

          {/* Step 1 — Strategy */}
          {step === 1 && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
              <div className="feed-warning">
                <Sparkles size={14} />
                <div>
                  <strong>Strategy extracted from directive</strong><br />
                  <span style={{ fontSize: 11 }}>Review and adjust all parameters before proceeding.</span>
                </div>
              </div>
              <div className="field-grid">
                <Field label="Agent Name">
                  <input className="field-input" value={form.name} onChange={e => { set('name', e.target.value); }} placeholder="e.g. AlphaHunter" />
                </Field>
                <Field label="Market Categories">
                  <input className="field-input" value={form.marketCategories} onChange={e => set('marketCategories', e.target.value)} placeholder="Crypto, Finance" />
                </Field>
                <Field label="Minimum Probability Edge (%)">
                  <input className="field-input mono" type="number" value={form.minProbabilityEdge} onChange={e => set('minProbabilityEdge', Number(e.target.value))} />
                </Field>
                <Field label="Minimum Confidence (%)">
                  <input className="field-input mono" type="number" value={form.minConfidence} onChange={e => set('minConfidence', Number(e.target.value))} />
                </Field>
                <Field label="Liquidity Preference">
                  <select className="field-input" value={form.liquidityPreference} onChange={e => set('liquidityPreference', e.target.value)}>
                    <option>High</option><option>Medium</option><option>Any</option>
                  </select>
                </Field>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', paddingTop: 12, borderTop: '1px solid var(--border)' }}>
                <button className="button button-ghost" onClick={() => setStep(0)}>Back</button>
                <button className="button button-solid" onClick={() => setStep(2)}>Risk Configuration <ArrowRight size={14} /></button>
              </div>
            </div>
          )}

          {/* Step 2 — Risk */}
          {step === 2 && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
              <div className="workflow-note">
                <AlertTriangle size={14} />
                <div>
                  <strong>Deterministic risk limits</strong><br />
                  <span style={{ fontSize: 11 }}>The risk engine will hard-reject any trade proposal that breaches these values. The AI cannot override them.</span>
                </div>
              </div>
              <div className="field-grid">
                <Field label="Max Position Size ($)">
                  <input className="field-input mono" type="number" value={form.maxPositionSize} onChange={e => set('maxPositionSize', Number(e.target.value))} />
                </Field>
                <Field label="Max Daily Loss ($)">
                  <input className="field-input mono" type="number" value={form.maxDailyLoss} onChange={e => set('maxDailyLoss', Number(e.target.value))} />
                </Field>
                <Field label="Max Drawdown (%)">
                  <input className="field-input mono" type="number" value={form.maxDrawdown} onChange={e => set('maxDrawdown', Number(e.target.value))} />
                </Field>
                <Field label="Max Open Positions">
                  <input className="field-input mono" type="number" value={form.maxOpenPositions} onChange={e => set('maxOpenPositions', Number(e.target.value))} />
                </Field>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', paddingTop: 12, borderTop: '1px solid var(--border)' }}>
                <button className="button button-ghost" onClick={() => setStep(1)}>Back</button>
                <button className="button button-solid" onClick={() => setStep(3)}>Run Simulation <ArrowRight size={14} /></button>
              </div>
            </div>
          )}

          {/* Step 3 — Simulation */}
          {step === 3 && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
              <div style={{ textAlign: 'center', padding: '32px 24px' }}>
                <div style={{ width: 52, height: 52, borderRadius: 12, background: 'rgba(103,209,164,0.1)', border: '1px solid rgba(103,209,164,0.25)', display: 'flex', alignItems: 'center', justifyContent: 'center', margin: '0 auto 16px', color: 'var(--primary)' }}>
                  <ShieldCheck size={24} />
                </div>
                <div className="eyebrow mono" style={{ justifyContent: 'center', display: 'flex' }}>30-DAY BACKTEST SAMPLE</div>
                <h2 style={{ fontSize: 18, fontWeight: 700, margin: '8px 0 8px' }}>Simulation Complete</h2>
                <p style={{ fontSize: 13, color: 'var(--muted-foreground)', margin: 0 }}>
                  Sample results based on the last 30 days of mock market data. Not a guarantee of future performance.
                </p>
              </div>
              <div className="metric-grid" style={{ gridTemplateColumns: 'repeat(4, 1fr)' }}>
                {[
                  { label: 'RETURN', value: '+14.2%', cls: 'positive' },
                  { label: 'MAX DRAWDOWN', value: '8.7%', cls: 'negative' },
                  { label: 'WIN RATE', value: '62.5%', cls: '' },
                  { label: 'TRADES', value: '143', cls: '' },
                ].map(m => (
                  <div className="metric-panel" key={m.label}>
                    <div className="metric-label">{m.label}</div>
                    <div className={`metric-value ${m.cls}`}>{m.value}</div>
                  </div>
                ))}
              </div>
              <div style={{ background: 'rgba(103,209,164,0.05)', border: '1px solid rgba(103,209,164,0.15)', borderRadius: 'var(--radius)', padding: '10px 14px', fontSize: 11, color: 'var(--muted-foreground)' }}>
                <span className="mono" style={{ color: 'var(--primary)' }}>NOTE</span> — These are sample simulation values only. They do not constitute a quote or recommendation.
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', paddingTop: 12, borderTop: '1px solid var(--border)' }}>
                <button className="button button-ghost" onClick={() => setStep(2)}>Back</button>
                <button className="button button-solid" onClick={() => setStep(4)}>Review & Create <ArrowRight size={14} /></button>
              </div>
            </div>
          )}

          {/* Step 4 — Review */}
          {step === 4 && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
              <div>
                <div className="eyebrow mono" style={{ marginBottom: 12 }}>CONFIGURATION SUMMARY</div>
                <p style={{ fontSize: 13, color: 'var(--muted-foreground)', marginBottom: 16 }}>
                  The agent will be created in <strong style={{ color: 'var(--foreground)' }}>DRAFT</strong> mode. No paper or live trading will begin until you explicitly activate it.
                </p>

                <div style={{ display: 'flex', flexDirection: 'column', gap: 1 }}>
                  {[
                    { k: 'Agent Name', v: form.name || '—' },
                    { k: 'Market Categories', v: form.marketCategories },
                    { k: 'Min Probability Edge', v: `${form.minProbabilityEdge}%` },
                    { k: 'Min Confidence', v: `${form.minConfidence}%` },
                    { k: 'Max Position Size', v: `$${form.maxPositionSize}` },
                    { k: 'Max Daily Loss', v: `$${form.maxDailyLoss}` },
                    { k: 'Max Drawdown', v: `${form.maxDrawdown}%` },
                    { k: 'Max Open Positions', v: `${form.maxOpenPositions}` },
                    { k: 'Execution Mode', v: 'PAPER (simulated capital)' },
                  ].map((row, i) => (
                    <div key={row.k} style={{ display: 'flex', justifyContent: 'space-between', padding: '10px 14px', background: i % 2 === 0 ? 'rgba(255,255,255,0.02)' : 'transparent', borderRadius: 4, fontSize: 13 }}>
                      <span style={{ color: 'var(--muted-foreground)' }}>{row.k}</span>
                      <span className="mono" style={{ fontWeight: 600 }}>{row.v}</span>
                    </div>
                  ))}
                </div>

                {/* Creator Monetization Toggle */}
                {planConfig.maxMonetizedAgents > 0 && (
                  <div style={{ marginTop: 14, padding: '14px 16px', background: 'rgba(230,170,87,0.06)', border: '1px solid rgba(230,170,87,0.2)', borderRadius: 'var(--radius)', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
                    <div>
                      <div style={{ fontWeight: 700, fontSize: 13, color: 'var(--accent)' }}>Monetize this Strategy</div>
                      <div style={{ fontSize: 11, color: 'var(--muted-foreground)', marginTop: 2 }}>
                        Make this agent available to Free and community subscribers. You will earn <strong>30% of platform fees</strong> generated from its usage. (Max allowed on your plan: {planConfig.maxMonetizedAgents})
                      </div>
                    </div>
                    <label style={{ display: 'flex', alignItems: 'center', cursor: 'pointer', gap: 6, flexShrink: 0 }}>
                      <input 
                        type="checkbox" 
                        checked={monetize} 
                        onChange={e => setMonetize(e.target.checked)}
                        style={{ width: 18, height: 18, cursor: 'pointer', accentColor: 'var(--accent)' }}
                      />
                      <span className="mono" style={{ fontSize: 11, color: monetize ? 'var(--accent)' : 'var(--muted-foreground)' }}>
                        {monetize ? 'MONETIZED' : 'PRIVATE'}
                      </span>
                    </label>
                  </div>
                )}
              </div>

              <div style={{ display: 'flex', justifyContent: 'space-between', paddingTop: 12, borderTop: '1px solid var(--border)' }}>
                <button className="button button-ghost" onClick={() => setStep(3)} disabled={mutation.isPending}>Back</button>
                <button
                  className="button button-solid"
                  onClick={handleCreate}
                  disabled={mutation.isPending || !form.name.trim()}
                  style={{ background: 'var(--primary)', color: 'var(--primary-foreground)' }}
                >
                  {mutation.isPending ? <><Loader2 size={14} className="animate-spin" /> Creating…</> : <><Check size={14} /> Create Agent</>}
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </>
  );
}
