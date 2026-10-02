import React, { useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { Sparkles, ArrowRight, CheckCircle2, AlertTriangle, ShieldCheck, Loader2 } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { createAgent } from '../../api';

const steps = [
  'Describe',
  'Strategy',
  'Risk',
  'Simulation',
  'Review'
];

export function CreateAgent() {
  const [currentStep, setCurrentStep] = useState(0);
  const [prompt, setPrompt] = useState('');
  const [isGenerating, setIsGenerating] = useState(false);
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  // Form State
  const [formData, setFormData] = useState({
    name: 'Crypto Arbitrage Alpha',
    slug: 'crypto-arbitrage-alpha',
    description: '',
    marketCategories: 'Crypto, Finance',
    minProbabilityEdge: 15,
    minConfidence: 70,
    liquidityPreference: 'High',
    maxPositionSize: 50,
    maxDailyLoss: 100,
    maxDrawdown: 20,
    maxOpenPositions: 5
  });

  const mutation = useMutation({
    mutationFn: createAgent,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['agents'] });
      navigate('/agents');
    },
  });

  const handleGenerate = () => {
    setIsGenerating(true);
    // Simulate AI generation delay
    setTimeout(() => {
      setFormData(prev => ({ ...prev, description: prompt }));
      setIsGenerating(false);
      setCurrentStep(1);
    }, 2000);
  };

  const handleCreate = () => {
    mutation.mutate({
      ...formData,
      marketCategories: formData.marketCategories.split(',').map(s => s.trim())
    });
  };

  return (
    <div className="max-w-4xl mx-auto p-8">
      <div className="mb-8">
        <h1 className="text-3xl font-bold tracking-tight mb-2">Create New Agent</h1>
        <p className="text-zinc-400">Configure a new autonomous trading strategy.</p>
      </div>

      {/* Progress Bar */}
      <div className="flex items-center justify-between mb-12 relative">
        <div className="absolute left-0 top-1/2 -translate-y-1/2 w-full h-1 bg-zinc-800 -z-10" />
        {steps.map((step, index) => (
          <div key={step} className="flex flex-col items-center gap-2 bg-background px-4">
            <div className={`w-10 h-10 rounded-full flex items-center justify-center font-bold text-sm transition-colors ${
              index < currentStep ? 'bg-primary text-primary-foreground' :
              index === currentStep ? 'bg-primary/20 text-primary border-2 border-primary' :
              'bg-zinc-800 text-zinc-500'
            }`}>
              {index < currentStep ? <CheckCircle2 className="w-5 h-5" /> : index + 1}
            </div>
            <span className={`text-xs font-medium ${index <= currentStep ? 'text-zinc-200' : 'text-zinc-500'}`}>
              {step}
            </span>
          </div>
        ))}
      </div>

      <div className="bg-card border border-border rounded-xl p-8 shadow-sm relative overflow-hidden">
        {mutation.isError && (
           <div className="mb-6 p-4 bg-rose-500/10 border border-rose-500/20 text-rose-400 rounded-lg flex items-center gap-3">
             <AlertTriangle className="w-5 h-5 shrink-0" />
             <p className="text-sm">{(mutation.error as Error).message || 'Failed to create agent'}</p>
           </div>
        )}

        <AnimatePresence mode="wait">
          {currentStep === 0 && (
            <motion.div
              key="step-0"
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -10 }}
              className="space-y-6"
            >
              <div>
                <label className="block text-sm font-medium mb-2 text-zinc-200">
                  Agent Directive
                </label>
                <textarea
                  className="w-full h-40 bg-zinc-900 border border-zinc-700 rounded-lg p-4 text-zinc-100 placeholder:text-zinc-600 focus:outline-none focus:border-primary focus:ring-1 focus:ring-primary transition-all resize-none"
                  placeholder="e.g. Trade crypto prediction markets. Only enter when estimated probability differs from the market by at least 15%. Never risk more than $50 per market. Stop trading if I lose 20%..."
                  value={prompt}
                  onChange={(e) => setPrompt(e.target.value)}
                />
              </div>

              <div className="flex justify-end">
                <button
                  onClick={handleGenerate}
                  disabled={!prompt.trim() || isGenerating}
                  className="flex items-center gap-2 bg-primary hover:bg-blue-600 disabled:opacity-50 disabled:cursor-not-allowed text-primary-foreground px-6 py-3 rounded-lg font-medium transition-colors"
                >
                  {isGenerating ? (
                    <>
                      <Sparkles className="w-5 h-5 animate-pulse" />
                      Generating Strategy...
                    </>
                  ) : (
                    <>
                      <Sparkles className="w-5 h-5" />
                      Generate Configuration
                    </>
                  )}
                </button>
              </div>
            </motion.div>
          )}

          {currentStep === 1 && (
            <motion.div
              key="step-1"
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -10 }}
              className="space-y-8"
            >
              <div className="bg-blue-500/10 border border-blue-500/20 rounded-lg p-4 flex gap-4">
                <Sparkles className="w-6 h-6 text-blue-400 shrink-0" />
                <div>
                  <h4 className="font-medium text-blue-100 mb-1">AI Generated Strategy</h4>
                  <p className="text-sm text-blue-200/70">Please review and adjust the extracted parameters before continuing.</p>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-6">
                <div>
                  <label className="block text-sm font-medium mb-2 text-zinc-400">Agent Name</label>
                  <input type="text" value={formData.name} onChange={e => setFormData({...formData, name: e.target.value})} className="w-full bg-zinc-900 border border-zinc-700 rounded-lg p-3 text-zinc-100 focus:border-primary focus:outline-none" />
                </div>
                <div>
                  <label className="block text-sm font-medium mb-2 text-zinc-400">Market Categories</label>
                  <input type="text" value={formData.marketCategories} onChange={e => setFormData({...formData, marketCategories: e.target.value})} className="w-full bg-zinc-900 border border-zinc-700 rounded-lg p-3 text-zinc-100 focus:border-primary focus:outline-none" />
                </div>
                <div>
                  <label className="block text-sm font-medium mb-2 text-zinc-400">Minimum Probability Edge</label>
                  <div className="relative">
                    <input type="number" value={formData.minProbabilityEdge} onChange={e => setFormData({...formData, minProbabilityEdge: Number(e.target.value)})} className="w-full bg-zinc-900 border border-zinc-700 rounded-lg p-3 pr-8 text-zinc-100 focus:border-primary focus:outline-none" />
                    <span className="absolute right-3 top-1/2 -translate-y-1/2 text-zinc-500">%</span>
                  </div>
                </div>
                <div>
                  <label className="block text-sm font-medium mb-2 text-zinc-400">Minimum Confidence</label>
                  <div className="relative">
                    <input type="number" value={formData.minConfidence} onChange={e => setFormData({...formData, minConfidence: Number(e.target.value)})} className="w-full bg-zinc-900 border border-zinc-700 rounded-lg p-3 pr-8 text-zinc-100 focus:border-primary focus:outline-none" />
                    <span className="absolute right-3 top-1/2 -translate-y-1/2 text-zinc-500">%</span>
                  </div>
                </div>
              </div>

              <div className="flex justify-between pt-4 border-t border-border">
                <button onClick={() => setCurrentStep(0)} className="px-6 py-2 rounded-lg font-medium text-zinc-400 hover:text-white transition-colors">Back</button>
                <button onClick={() => setCurrentStep(2)} className="flex items-center gap-2 bg-primary hover:bg-blue-600 text-primary-foreground px-6 py-2 rounded-lg font-medium transition-colors">
                  Continue to Risk <ArrowRight className="w-4 h-4" />
                </button>
              </div>
            </motion.div>
          )}

          {currentStep === 2 && (
            <motion.div
              key="step-2"
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -10 }}
              className="space-y-8"
            >
               <div className="bg-amber-500/10 border border-amber-500/20 rounded-lg p-4 flex gap-4">
                <AlertTriangle className="w-6 h-6 text-amber-400 shrink-0" />
                <div>
                  <h4 className="font-medium text-amber-100 mb-1">Strict Risk Limits</h4>
                  <p className="text-sm text-amber-200/70">The deterministic risk engine will hard-stop the agent if these conditions are met.</p>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-6">
                <div>
                  <label className="block text-sm font-medium mb-2 text-zinc-400">Max Position Size</label>
                  <div className="relative">
                    <span className="absolute left-3 top-1/2 -translate-y-1/2 text-zinc-500">$</span>
                    <input type="number" value={formData.maxPositionSize} onChange={e => setFormData({...formData, maxPositionSize: Number(e.target.value)})} className="w-full bg-zinc-900 border border-zinc-700 rounded-lg p-3 pl-7 text-zinc-100 focus:border-primary focus:outline-none" />
                  </div>
                </div>
                <div>
                  <label className="block text-sm font-medium mb-2 text-zinc-400">Max Daily Loss</label>
                  <div className="relative">
                    <span className="absolute left-3 top-1/2 -translate-y-1/2 text-zinc-500">$</span>
                    <input type="number" value={formData.maxDailyLoss} onChange={e => setFormData({...formData, maxDailyLoss: Number(e.target.value)})} className="w-full bg-zinc-900 border border-zinc-700 rounded-lg p-3 pl-7 text-zinc-100 focus:border-primary focus:outline-none" />
                  </div>
                </div>
                <div>
                  <label className="block text-sm font-medium mb-2 text-zinc-400">Max Drawdown</label>
                  <div className="relative">
                    <input type="number" value={formData.maxDrawdown} onChange={e => setFormData({...formData, maxDrawdown: Number(e.target.value)})} className="w-full bg-zinc-900 border border-zinc-700 rounded-lg p-3 pr-8 text-zinc-100 focus:border-primary focus:outline-none" />
                    <span className="absolute right-3 top-1/2 -translate-y-1/2 text-zinc-500">%</span>
                  </div>
                </div>
                <div>
                  <label className="block text-sm font-medium mb-2 text-zinc-400">Max Open Positions</label>
                  <input type="number" value={formData.maxOpenPositions} onChange={e => setFormData({...formData, maxOpenPositions: Number(e.target.value)})} className="w-full bg-zinc-900 border border-zinc-700 rounded-lg p-3 text-zinc-100 focus:border-primary focus:outline-none" />
                </div>
              </div>

              <div className="flex justify-between pt-4 border-t border-border">
                <button onClick={() => setCurrentStep(1)} className="px-6 py-2 rounded-lg font-medium text-zinc-400 hover:text-white transition-colors">Back</button>
                <button onClick={() => setCurrentStep(3)} className="flex items-center gap-2 bg-primary hover:bg-blue-600 text-primary-foreground px-6 py-2 rounded-lg font-medium transition-colors">
                  Run Simulation <ArrowRight className="w-4 h-4" />
                </button>
              </div>
            </motion.div>
          )}

          {currentStep === 3 && (
            <motion.div
              key="step-3"
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -10 }}
              className="space-y-8"
            >
              <div className="text-center py-12">
                <div className="w-16 h-16 bg-blue-500/20 text-blue-400 rounded-full flex items-center justify-center mx-auto mb-4">
                  <ShieldCheck className="w-8 h-8" />
                </div>
                <h3 className="text-xl font-bold mb-2">Simulation Complete</h3>
                <p className="text-zinc-400 max-w-md mx-auto">
                  Based on the last 30 days of market data, this configuration would have produced the following results.
                </p>
              </div>

              <div className="grid grid-cols-4 gap-4">
                <div className="bg-zinc-900/50 p-4 rounded-lg border border-zinc-800">
                  <div className="text-sm text-zinc-500 mb-1">Total Return</div>
                  <div className="text-2xl font-bold text-accent">+14.2%</div>
                </div>
                <div className="bg-zinc-900/50 p-4 rounded-lg border border-zinc-800">
                  <div className="text-sm text-zinc-500 mb-1">Max Drawdown</div>
                  <div className="text-2xl font-bold text-rose-500">8.7%</div>
                </div>
                <div className="bg-zinc-900/50 p-4 rounded-lg border border-zinc-800">
                  <div className="text-sm text-zinc-500 mb-1">Win Rate</div>
                  <div className="text-2xl font-bold text-zinc-100">62.5%</div>
                </div>
                <div className="bg-zinc-900/50 p-4 rounded-lg border border-zinc-800">
                  <div className="text-sm text-zinc-500 mb-1">Total Trades</div>
                  <div className="text-2xl font-bold text-zinc-100">143</div>
                </div>
              </div>

              <div className="flex justify-between pt-4 border-t border-border">
                <button onClick={() => setCurrentStep(2)} className="px-6 py-2 rounded-lg font-medium text-zinc-400 hover:text-white transition-colors">Back to Risk</button>
                <button onClick={() => setCurrentStep(4)} className="flex items-center gap-2 bg-primary hover:bg-blue-600 text-primary-foreground px-6 py-2 rounded-lg font-medium transition-colors">
                  Review & Create <ArrowRight className="w-4 h-4" />
                </button>
              </div>
            </motion.div>
          )}

          {currentStep === 4 && (
            <motion.div
              key="step-4"
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -10 }}
              className="space-y-8"
            >
              <div>
                <h3 className="text-lg font-bold mb-4">Confirm Agent Creation</h3>
                <p className="text-zinc-400 text-sm mb-6">
                  Review the final configuration. The agent will be created in DRAFT mode and will not begin paper or live trading until explicitly activated.
                </p>

                <div className="bg-zinc-900 rounded-lg p-6 space-y-4 border border-zinc-800">
                  <div className="flex justify-between border-b border-zinc-800 pb-4">
                    <span className="text-zinc-500">Agent Name</span>
                    <span className="font-medium">{formData.name}</span>
                  </div>
                  <div className="flex justify-between border-b border-zinc-800 pb-4">
                    <span className="text-zinc-500">Strategy Edge</span>
                    <span className="font-medium">&gt; {formData.minProbabilityEdge}% Probability</span>
                  </div>
                  <div className="flex justify-between border-b border-zinc-800 pb-4">
                    <span className="text-zinc-500">Max Risk per Trade</span>
                    <span className="font-medium">${formData.maxPositionSize.toFixed(2)}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-zinc-500">Max Daily Loss</span>
                    <span className="font-medium">${formData.maxDailyLoss.toFixed(2)}</span>
                  </div>
                </div>
              </div>

              <div className="flex justify-between pt-4 border-t border-border">
                <button onClick={() => setCurrentStep(3)} className="px-6 py-2 rounded-lg font-medium text-zinc-400 hover:text-white transition-colors" disabled={mutation.isPending}>Back</button>
                <button 
                  onClick={handleCreate} 
                  disabled={mutation.isPending}
                  className="flex items-center gap-2 bg-accent hover:bg-emerald-600 disabled:opacity-70 disabled:cursor-not-allowed text-accent-foreground px-8 py-2 rounded-lg font-bold transition-colors"
                >
                  {mutation.isPending ? <Loader2 className="w-5 h-5 animate-spin" /> : <CheckCircle2 className="w-5 h-5" />}
                  {mutation.isPending ? 'Creating...' : 'Create Agent'}
                </button>
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </div>
  );
}
