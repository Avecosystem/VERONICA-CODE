import React, {useMemo, useState} from 'react';
import {Box, Text, useInput} from 'ink';
import {
  API_STYLES,
  AUTH_STYLES,
  PROVIDER_DEFAULTS,
  PROVIDERS,
  detectApiStyle,
  type ApiStyle,
  type AuthStyle,
  type ProviderId,
} from '../../config.js';
import {LlmClient} from '../../llm/client.js';
import {pickDefaultModel} from '../../llm/modelPicker.js';
import {APP_NAME, theme} from '../theme.js';

export interface SetupResult {
  provider: ProviderId;
  baseUrl: string;
  model: string;
  apiKey: string;
  apiStyle: ApiStyle;
  authStyle: AuthStyle;
}

export interface SetupWizardProps {
  initialProvider: ProviderId;
  onComplete: (result: SetupResult) => void;
  onCancel: () => void;
}

type Step = 'provider' | 'apiKey' | 'baseUrl' | 'model' | 'connect';

const STEP_ORDER: Step[] = ['provider', 'apiKey', 'baseUrl', 'model', 'connect'];

/**
 * First-run wizard: pick a provider, paste a key, confirm the endpoint and the
 * model, then test the connection before anything is stored.
 *
 * The key is never printed — it is masked while it is typed and stored with
 * owner-only permissions.
 */
export function SetupWizard({initialProvider, onComplete, onCancel}: SetupWizardProps): React.ReactElement {
  const [step, setStep] = useState<Step>('provider');
  const [provider, setProvider] = useState<ProviderId>(initialProvider);
  const [providerIndex, setProviderIndex] = useState(() => Math.max(0, PROVIDERS.indexOf(initialProvider)));
  const [apiKey, setApiKey] = useState('');
  const [baseUrl, setBaseUrl] = useState(PROVIDER_DEFAULTS[initialProvider].baseUrl);
  const [model, setModel] = useState(PROVIDER_DEFAULTS[initialProvider].model);
  const [apiStyle, setApiStyle] = useState<ApiStyle>(PROVIDER_DEFAULTS[initialProvider].style);
  const [authStyle, setAuthStyle] = useState<AuthStyle>(PROVIDER_DEFAULTS[initialProvider].auth);
  const [revealKey, setRevealKey] = useState(false);
  const [error, setError] = useState('');
  const [testState, setTestState] = useState<'idle' | 'testing' | 'ok' | 'failed'>('idle');
  const [testMessage, setTestMessage] = useState('');

  const defaults = useMemo(() => PROVIDER_DEFAULTS[provider], [provider]);
  const needsKey = provider !== 'ollama' && provider !== 'lmstudio';

  const advance = () => {
    const index = STEP_ORDER.indexOf(step);
    const next = STEP_ORDER[index + 1];
    if (next) {
      setStep(next);
      setError('');
      return;
    }
    onComplete({
      provider,
      baseUrl: baseUrl.trim(),
      model: model.trim(),
      apiKey: apiKey.trim(),
      apiStyle,
      authStyle,
    });
  };

  const editText = (value: string) => {
    if (step === 'apiKey') setApiKey(value);
    else if (step === 'baseUrl') {
      setBaseUrl(value);
      setApiStyle(detectApiStyle(value));
    } else if (step === 'model') setModel(value);
  };

  const currentValue = step === 'apiKey' ? apiKey : step === 'baseUrl' ? baseUrl : model;

  const runTest = async () => {
    setTestState('testing');
    setTestMessage('Contacting the provider…');
    const client = new LlmClient({
      providerId: provider,
      baseUrl: baseUrl.trim(),
      apiKey: apiKey.trim(),
      model: model.trim(),
      style: apiStyle,
      auth: authStyle,
    });
    try {
      try {
        const models = await client.listModels();
        // The model is chosen for the user — they can change it later with
        // /models and /use.
        const picked = pickDefaultModel(models, {provider, current: model});
        if (picked && picked !== model) setModel(picked);
        setTestState('ok');
        setTestMessage(`Connected — ${models.length} model(s) available.`);
      } catch (listError) {
        const code = (listError as {code?: string}).code;
        if (code !== 'no-catalogue') throw listError;
        const reply = await client.chat(
          [
            {role: 'system', content: 'Reply with a single word.'},
            {role: 'user', content: 'ping'},
          ],
          {maxTokens: 16},
        );
        setTestState('ok');
        setTestMessage(`Connected — the model answered: ${reply.trim().slice(0, 60)}`);
      }
    } catch (testError) {
      setTestState('failed');
      setTestMessage(testError instanceof Error ? testError.message : String(testError));
    }
  };

  useInput((input, key) => {
    if (step === 'provider') {
      if (key.upArrow) {
        setProviderIndex((index) => (index - 1 + PROVIDERS.length) % PROVIDERS.length);
        return;
      }
      if (key.downArrow) {
        setProviderIndex((index) => (index + 1) % PROVIDERS.length);
        return;
      }
      if (key.escape) {
        onCancel();
        return;
      }
      if (key.return) {
        const selected = PROVIDERS[providerIndex] as ProviderId;
        const preset = PROVIDER_DEFAULTS[selected];
        setProvider(selected);
        setBaseUrl(preset.baseUrl);
        setModel(preset.model);
        setApiStyle(preset.style);
        setAuthStyle(preset.auth);
        setStep('apiKey');
      }
      return;
    }

    if (key.escape) {
      onCancel();
      return;
    }

    if (step === 'connect') {
      if (key.return) {
        if (testState === 'ok') {
          advance();
          return;
        }
        if (testState !== 'testing') void runTest();
      }
      return;
    }

    if (key.return) {
      if (step === 'apiKey' && needsKey && !apiKey.trim()) {
        setError('An API key is required.');
        return;
      }
      if (step === 'baseUrl' && !baseUrl.trim()) {
        setError('A base URL is required.');
        return;
      }
      if (step === 'model' && !model.trim()) {
        setError('A model name is required.');
        return;
      }
      advance();
      return;
    }
    if (key.backspace || key.delete) {
      editText(currentValue.slice(0, -1));
      return;
    }
    if (key.ctrl && input === 'u') {
      editText('');
      return;
    }
    if (key.tab && step === 'apiKey') {
      setRevealKey((value) => !value);
      return;
    }
    if (step === 'baseUrl' && key.tab) {
      const index = API_STYLES.indexOf(apiStyle);
      setApiStyle(API_STYLES[(index + 1) % API_STYLES.length] ?? 'openai');
      return;
    }
    if (step === 'baseUrl' && key.shift && key.tab) {
      const index = AUTH_STYLES.indexOf(authStyle);
      setAuthStyle(AUTH_STYLES[(index + 1) % AUTH_STYLES.length] ?? 'bearer');
      return;
    }
    if (input && !key.ctrl && !key.meta) {
      editText(currentValue + input);
    }
  });

  return (
    <Box flexDirection="column" borderStyle="round" borderColor={theme.orange} paddingX={1}>
      <Text bold color={theme.orangeBright}>
        {APP_NAME} · first-run setup
      </Text>
      <Text color={theme.muted}>Step {STEP_ORDER.indexOf(step) + 1} of {STEP_ORDER.length}</Text>

      {step === 'provider' ? (
        <Box flexDirection="column" marginTop={1}>
          {PROVIDERS.map((id, index) => (
            <Text key={id} color={index === providerIndex ? theme.orangeBright : theme.muted}>
              {index === providerIndex ? '❯ ' : '  '}
              {id.padEnd(12, ' ')}
              {PROVIDER_DEFAULTS[id].hint}
            </Text>
          ))}
          <Text color={theme.faint}>Use ↑/↓ and Enter. Esc cancels.</Text>
        </Box>
      ) : null}

      {step === 'apiKey' ? (
        <Box flexDirection="column" marginTop={1}>
          <Text color={theme.text}>{PROVIDER_DEFAULTS[provider].label} API key</Text>
          <Text color={theme.orangeBright}>
            {revealKey ? apiKey || '(type it here)' : '•'.repeat(apiKey.length) || '(type it here)'}
          </Text>
          <Text color={theme.muted}>
            {needsKey
              ? 'Stored locally with owner-only permissions. Tab toggles reveal. Esc cancels.'
              : 'This provider runs locally, so a key is optional. Press Enter to continue.'}
          </Text>
        </Box>
      ) : null}

      {step === 'baseUrl' ? (
        <Box flexDirection="column" marginTop={1}>
          <Text color={theme.text}>Base URL</Text>
          <Text color={theme.orangeBright}>{baseUrl || '(type it here)'}</Text>
          <Text color={theme.muted}>
            Default for {defaults.label}: {defaults.baseUrl || 'none — enter your endpoint'}
          </Text>
          <Text color={theme.faint}>
            Tab cycles the wire format: {apiStyle} · Shift+Tab cycles the credential: {authStyle}
          </Text>
        </Box>
      ) : null}

      {step === 'model' ? (
        <Box flexDirection="column" marginTop={1}>
          <Text color={theme.text}>Model</Text>
          <Text color={theme.orangeBright}>{model || '(type it here)'}</Text>
          <Text color={theme.muted}>
            Default: {defaults.model || 'none'} — the connection test picks a model for you.
          </Text>
          <Text color={theme.faint}>Change it later with /models and /use, or /model [id].</Text>
        </Box>
      ) : null}

      {step === 'connect' ? (
        <Box flexDirection="column" marginTop={1}>
          <Text color={theme.text}>
            {PROVIDER_DEFAULTS[provider].label} · {model} · {apiStyle}
          </Text>
          <Text color={testState === 'ok' ? theme.success : testState === 'failed' ? theme.error : theme.muted}>
            {testMessage || 'Press Enter to test the connection.'}
          </Text>
          <Text color={theme.faint}>Enter saves the configuration once the test passes.</Text>
        </Box>
      ) : null}

      {error ? <Text color={theme.error}>{error}</Text> : null}
    </Box>
  );
}
