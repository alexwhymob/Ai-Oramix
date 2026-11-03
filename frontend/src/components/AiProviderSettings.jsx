import { useEffect, useMemo, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Bot, KeyRound, Loader2, RefreshCw, Save } from 'lucide-react';
import { base44 } from '@/api/base44Client';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { toast } from 'sonner';

const EMPTY_FORM = {
  provider: 'openai',
  model: '',
  apiKey: ''
};

export default function AiProviderSettings() {
  const qc = useQueryClient();
  const [form, setForm] = useState(EMPTY_FORM);
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState(null);
  const [testError, setTestError] = useState('');
  const testId = useRef(0);
  const [models, setModels] = useState([]);
  const [loadingModels, setLoadingModels] = useState(false);
  const [modelError, setModelError] = useState('');
  const requestId = useRef(0);

  const { data: config, isLoading: loadingConfig } = useQuery({
    queryKey: ['ai-provider-config'],
    queryFn: () => base44.users.getAiProviderConfig()
  });

  useEffect(() => {
    if (!config) return;
    setForm({ provider: config.provider || 'openai', model: config.model || '', apiKey: '' });
  }, [config]);

  const loadModels = async (provider, apiKey = '') => {
    const id = ++requestId.current;
    setLoadingModels(true);
    setModelError('');
    setModels([]);
    try {
      const result = await base44.users.listAiProviderModels(provider, apiKey);
      if (id === requestId.current) setModels(result.models || []);
    } catch (error) {
      if (id === requestId.current) setModelError(error.message || 'Could not load models.');
    } finally {
      if (id === requestId.current) setLoadingModels(false);
    }
  };

  useEffect(() => {
    if (!config) return undefined;
    if (config.providers?.find((item) => item.value === form.provider)?.has_api_key) {
      loadModels(form.provider);
    } else {
      requestId.current += 1;
      setModels([]);
      setLoadingModels(false);
      setModelError('Enter an API key and load the available models.');
    }
    return () => { requestId.current += 1; };
  }, [config, form.provider]);

  const selectedProviderMeta = useMemo(() => {
    return config?.providers?.find((provider) => provider.value === form.provider) || null;
  }, [config?.providers, form.provider]);

  useEffect(() => {
    testId.current += 1;
    setTestResult(null);
    setTestError('');
    setTesting(false);
  }, [form.provider, form.model, form.apiKey]);

  const handleTest = async () => {
    const id = ++testId.current;
    setTesting(true);
    setTestResult(null);
    setTestError('');
    try {
      const result = await base44.users.testAiProviderModel(form);
      if (id === testId.current) setTestResult(result);
    } catch (error) {
      if (id === testId.current) setTestError(error.message || 'Could not test the model.');
    } finally {
      if (id === testId.current) setTesting(false);
    }
  };

  const handleSave = async () => {
    setSaving(true);
    try {
      await base44.users.updateAiProviderConfig(form);
      toast.success('AI provider configuration saved');
      setForm((prev) => ({ ...prev, apiKey: '' }));
      qc.invalidateQueries({ queryKey: ['ai-provider-config'] });

    } catch (error) {
      toast.error(error.message || 'Could not save configuration');
    } finally {
      setSaving(false);
    }
  };

  if (loadingConfig) {
    return (
      <div className="bg-[#152233] border border-white/10 rounded-xl p-8 flex justify-center">
        <Loader2 className="w-6 h-6 animate-spin text-blue-500" />
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {(config?.providers || []).map((provider) => {
          const selected = provider.value === form.provider;
          return (
            <div
              key={provider.value}
              className={`rounded-xl border p-4 transition-colors ${
                selected
                  ? 'border-blue-500/40 bg-blue-500/10'
                  : 'border-white/10 bg-[#152233]'
              }`}
            >
              <div className="flex items-center justify-between gap-3">
                <div>
                  <div className="text-sm font-semibold text-white">{provider.label}</div>
                  <div className="text-xs text-white/40 mt-1">
                    {provider.has_api_key ? `API key stored: ${provider.api_key_masked}` : 'No API key stored'}
                  </div>
                </div>
                <div className={`text-xs px-2 py-1 rounded-full ${selected ? 'bg-blue-500/20 text-blue-300' : 'bg-white/10 text-white/50'}`}>
                  {selected ? 'Selected' : 'Available'}
                </div>
              </div>
            </div>
          );
        })}
      </div>

      <div className="bg-[#152233] border border-white/10 rounded-xl p-5 space-y-4">
        <div className="flex items-center gap-2">
          <Bot className="w-4 h-4 text-blue-400" />
          <h2 className="text-sm font-semibold text-white">Provider AI</h2>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div>
            <Label className="text-white/70">Provider</Label>
            <Select value={form.provider} onValueChange={(value) => setForm((prev) => ({ ...prev, provider: value, model: '', apiKey: '' }))}>
              <SelectTrigger className="mt-1 bg-[#0D1B2A] border-white/10 text-white">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {(config?.providers || []).map((provider) => (
                  <SelectItem key={provider.value} value={provider.value}>{provider.label}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div>
            <Label className="text-white/70">Model</Label>
            <Select value={form.model} onValueChange={(value) => setForm((prev) => ({ ...prev, model: value }))} disabled={loadingModels}>
              <SelectTrigger className="mt-1 bg-[#0D1B2A] border-white/10 text-white">
                <SelectValue placeholder={loadingModels ? 'Loading models...' : 'Select a model'} />
              </SelectTrigger>
              <SelectContent>
                {form.model && !models.some((model) => model.id === form.model) && (
                  <SelectItem value={form.model}>{form.model} (current selection)</SelectItem>
                )}
                {models.map((model) => (
                  <SelectItem key={model.id} value={model.id}>{model.label}</SelectItem>
                ))}
              </SelectContent>
            </Select>
            {modelError && <p className="mt-2 text-xs text-amber-300">{modelError}</p>}
            {!loadingModels && !modelError && models.length === 0 && <p className="mt-2 text-xs text-white/50">No models returned by the provider.</p>}
          </div>
        </div>

        <div>
          <Label className="text-white/70">API key</Label>
          <Input
            type="password"
            value={form.apiKey}
            onChange={(event) => { requestId.current += 1; setLoadingModels(false); setModels([]); setModelError('Load models using this key before selecting one.'); setForm((prev) => ({ ...prev, apiKey: event.target.value })); }}
            placeholder={selectedProviderMeta?.has_api_key ? `Stored key: ${selectedProviderMeta.api_key_masked}` : 'Paste the API key for this provider'}
            className="mt-1 bg-[#0D1B2A] border-white/10 text-white placeholder:text-white/30"
          />
          <div className="mt-2 text-xs text-white/40 flex items-center gap-2">
            <KeyRound className="w-3.5 h-3.5" />
            Leave this blank to keep the currently stored key.
          </div>
          <Button type="button" variant="outline" size="sm" className="mt-3 gap-2" disabled={loadingModels} onClick={() => loadModels(form.provider, form.apiKey)}>
            {loadingModels ? <Loader2 className="w-4 h-4 animate-spin" /> : <RefreshCw className="w-4 h-4" />}
            Load models
          </Button>
        </div>

        <div className="rounded-lg border border-white/10 bg-[#0D1B2A] px-3 py-3 text-xs text-white/50">
          Models are loaded from the provider for the selected API key. Availability does not guarantee compatibility with every AI feature. Stored keys are masked after save.
        </div>

        <div className="rounded-lg border border-white/10 bg-[#0D1B2A] px-3 py-3 text-xs text-white/60 space-y-2" aria-live="polite">
          <div>Test the selected model with a short text request and a report-style JSON request. Provider usage charges may apply.</div>
          <Button type="button" variant="outline" size="sm" onClick={handleTest} disabled={testing || saving || !form.provider || !form.model} className="gap-2">
            {testing && <Loader2 className="w-4 h-4 animate-spin" />}
            {testing ? 'Testing model...' : 'Test model'}
          </Button>
          {testError && <p className="text-red-300">{testError}</p>}
          {testResult && (
            <div className="space-y-1">
              <p>Text: <span className={testResult.text.success ? 'text-green-300' : 'text-red-300'}>{testResult.text.success ? 'Passed' : `Failed - ${testResult.text.message}`}</span></p>
              <p>Report JSON: <span className={testResult.structured.success ? 'text-green-300' : 'text-red-300'}>{testResult.structured.success ? 'Passed' : `Failed - ${testResult.structured.message}`}</span></p>
              <p className="text-white/40">This checks basic compatibility; it does not guarantee the quality of a complete report.</p>
            </div>
          )}
        </div>

        <div className="flex justify-end">
          <Button
            onClick={handleSave}
            disabled={saving || testing || !form.provider || !form.model}
            className="bg-blue-500 hover:bg-blue-600 text-white gap-2"
          >
            {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
            Save Configuration
          </Button>
        </div>
      </div>
    </div>
  );
}
