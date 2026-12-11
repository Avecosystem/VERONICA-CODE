import React, {useMemo, useState} from 'react';
import {Box, Text, useInput} from 'ink';
import {PROVIDER_DEFAULTS, PROVIDERS, type ProviderId} from '../../config.js';
import {APP_NAME, theme} from '../theme.js';

export interface SetupResult {
  provider: ProviderId;
  baseUrl: string;
  model: string;
  apiKey: string;
}

export interface SetupWizardProps {
  initialProvider: ProviderId;
  onComplete: (result: SetupResult) => void;
  onCancel: () => void;
}

type Step = 'provider' | 'apiKey' | 'baseUrl' | 'model';

const STEP_ORDER: Step[] = ['provider', 'apiKey', 'baseUrl', 'model'];

/**
 * First-run wizard: pick a provider, paste a key, confirm the endpoint and the
 * model. The answer is stored locally with owner-only permissions.
 */
export function SetupWizard({initialProvider, onComplete, onCancel}: SetupWizardProps): React.ReactElement {
  const [step, setStep] = useState<Step>('provider');
  const [provider, setProvider] = useState<ProviderId>(initialProvider);
  const [providerIndex, setProviderIndex] = useState(() => Math.max(0, PROVIDERS.indexOf(initialProvider)));
  const [apiKey, setApiKey] = useState('');
  const [baseUrl, setBaseUrl] = useState(PROVIDER_DEFAULTS[initialProvider].baseUrl);
  const [model, setModel] = useState(PROVIDER_DEFAULTS[initialProvider].model);
  const [revealKey, setRevealKey] = useState(false);
  const [error, setError] = useState('');

  const defaults = useMemo(() => PROVIDER_DEFAULTS[provider], [provider]);

  const advance = () => {
    const index = STEP_ORDER.indexOf(step);
    const next = STEP_ORDER[index + 1];
    if (next) {
      setStep(next);
      setError('');
      return;
    }
    onComplete({provider, baseUrl: baseUrl.trim(), model: model.trim(), apiKey: apiKey.trim()});
  };

  const editText = (value: string) => {
    if (step === 'apiKey') setApiKey(value);
    else if (step === 'baseUrl') setBaseUrl(value);
    else setModel(value);
  };

  const currentValue = step === 'apiKey' ? apiKey : step === 'baseUrl' ? baseUrl : model;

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
      if (key.return) {
        const selected = PROVIDERS[providerIndex] as ProviderId;
        setProvider(selected);
        setBaseUrl(PROVIDER_DEFAULTS[selected].baseUrl);
        setModel(PROVIDER_DEFAULTS[selected].model);
        setStep('apiKey');
      }
      return;
    }

    if (key.escape) {
      onCancel();
      return;
    }
    if (key.return) {
      if (step === 'apiKey' && !apiKey.trim()) {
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
              {PROVIDER_DEFAULTS[id].label.padEnd(28, ' ')}
              {PROVIDER_DEFAULTS[id].hint}
            </Text>
          ))}
          <Text color={theme.muted}>Use ↑/↓ and Enter.</Text>
        </Box>
      ) : null}

      {step === 'apiKey' ? (
        <Box flexDirection="column" marginTop={1}>
          <Text color={theme.text}>{PROVIDER_DEFAULTS[provider].label} API key</Text>
          <Text color={theme.orangeBright}>{revealKey ? apiKey : '•'.repeat(apiKey.length) || '(type it here)'}</Text>
          <Text color={theme.muted}>Stored locally with owner-only permissions. Tab toggles reveal. Esc cancels.</Text>
        </Box>
      ) : null}

      {step === 'baseUrl' ? (
        <Box flexDirection="column" marginTop={1}>
          <Text color={theme.text}>Base URL</Text>
          <Text color={theme.orangeBright}>{baseUrl || '(type it here)'}</Text>
          <Text color={theme.muted}>Default for {defaults.label}: {defaults.baseUrl || 'none — enter your endpoint'}</Text>
        </Box>
      ) : null}

      {step === 'model' ? (
        <Box flexDirection="column" marginTop={1}>
          <Text color={theme.text}>Model</Text>
          <Text color={theme.orangeBright}>{model || '(type it here)'}</Text>
          <Text color={theme.muted}>Default: {defaults.model || 'none'}. You can change it later with /models and /use.</Text>
        </Box>
      ) : null}

      {error ? <Text color={theme.error}>{error}</Text> : null}
    </Box>
  );
}
