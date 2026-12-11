import React, {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import {Box, Text, useInput, useStdout, type Key} from 'ink';
import spinners from 'cli-spinners';
import {Orchestrator} from '../agents/orchestrator.js';
import {
  AGENT_NAMES,
  type AgentName,
  type ApprovalGate,
  type ApprovalRequest,
  type OrchestratorEvent,
} from '../agents/types.js';
import {LlmClient} from '../llm/client.js';
import type {ModelEntry} from '../llm/types.js';
import {PROVIDER_DEFAULTS, configPath, isProviderId, saveStoredConfig, type ProviderId, type ResolvedConfig} from '../config.js';
import {logger} from '../util/logger.js';
import {AgentStream, type AgentRow} from './components/AgentStream.js';
import {ApprovalModal} from './components/ApprovalModal.js';
import {Header} from './components/Header.js';
import {OutputPane} from './components/OutputPane.js';
import {PromptBar} from './components/PromptBar.js';
import {SetupWizard} from './components/SetupWizard.js';
import {theme} from './theme.js';

export interface AppProps {
  config: ResolvedConfig;
  workspace: string;
  needsSetup: boolean;
  onExit: () => void;
}

interface ActivityEntry {
  id: number;
  agent: AgentName | 'system';
  text: string;
}

const SPINNER_FRAMES = spinners.dots.frames;
const MAX_OUTPUT_LINES = 500;
const MAX_ACTIVITY_ENTRIES = 120;

const HELP_TEXT = [
  '/help                 show this help',
  '/status               show provider, model, endpoint and workspace',
  '/models               fetch the model list from the provider',
  '/use <n|id>           switch to a model (number from /models, or the id)',
  '/model <id>           set the model directly',
  '/provider <id> [url]  switch provider (openrouter, openai, anthropic, gemini, custom)',
  '/save                 save provider, endpoint and model locally',
  '/clear                clear the output pane',
  '/quit                 leave Veronica Code',
].join('\n');

function initialRows(): AgentRow[] {
  return AGENT_NAMES.map((name) => ({name, status: 'idle', detail: '', elapsedMs: 0}));
}

export function App({config, workspace, needsSetup, onExit}: AppProps): React.ReactElement {
  const {stdout} = useStdout();
  const terminalRows = stdout?.rows ?? 24;

  const [mode, setMode] = useState<'setup' | 'main'>(needsSetup ? 'setup' : 'main');
  const [settings, setSettings] = useState({
    provider: config.provider,
    baseUrl: config.baseUrl,
    model: config.model,
    apiKey: config.apiKey,
  });
  const [keyDirty, setKeyDirty] = useState(false);
  const [rows, setRows] = useState<AgentRow[]>(initialRows);
  const [output, setOutput] = useState<string[]>([]);
  const [activity, setActivity] = useState<ActivityEntry[]>([]);
  const [input, setInput] = useState('');
  const [cursor, setCursor] = useState(0);
  const [busy, setBusy] = useState(false);
  const [phase, setPhase] = useState('');
  const [pending, setPending] = useState<ApprovalRequest | null>(null);
  const [scrollOffset, setScrollOffset] = useState(0);
  const [models, setModels] = useState<ModelEntry[]>([]);
  const [frame, setFrame] = useState(0);
  const [history, setHistory] = useState<string[]>([]);
  const [historyIndex, setHistoryIndex] = useState(-1);

  // Keyboard plumbing.
  //
  // Ink re-subscribes its raw input listener whenever the handler identity
  // changes, and a listener that is torn down and rebuilt in the same tick can
  // swallow a key that arrives in between. The handler below is therefore
  // stable, and every value it needs is read from a ref.
  //
  // `pendingRef` is the single source of truth for "an approval is waiting".
  // It is updated synchronously, before React re-renders, so a key that
  // arrives immediately after the dialog appears is still routed to the
  // dialog instead of the prompt.
  const pendingRef = useRef<ApprovalRequest | null>(null);
  const inputRef = useRef(input);
  const cursorRef = useRef(cursor);
  const busyRef = useRef(busy);
  const historyRef = useRef(history);
  const historyIndexRef = useRef(historyIndex);
  const submitRef = useRef<(override?: string) => void>(() => undefined);
  const onExitRef = useRef(onExit);

  inputRef.current = input;
  cursorRef.current = cursor;
  busyRef.current = busy;
  historyRef.current = history;
  historyIndexRef.current = historyIndex;
  onExitRef.current = onExit;

  const resolverRef = useRef<((approved: boolean) => void) | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const activityId = useRef(0);

  const client = useMemo(
    () =>
      new LlmClient({
        providerId: settings.provider,
        baseUrl: settings.baseUrl,
        apiKey: settings.apiKey,
        model: settings.model,
      }),
    [settings],
  );

  const pushOutput = useCallback((line: string) => {
    setOutput((current) => {
      const next = [...current, ...line.split('\n')];
      return next.length > MAX_OUTPUT_LINES ? next.slice(next.length - MAX_OUTPUT_LINES) : next;
    });
  }, []);

  const pushActivity = useCallback((agent: AgentName | 'system', text: string) => {
    setActivity((current) => {
      const entry: ActivityEntry = {id: ++activityId.current, agent, text};
      const next = [...current, entry];
      return next.length > MAX_ACTIVITY_ENTRIES ? next.slice(next.length - MAX_ACTIVITY_ENTRIES) : next;
    });
  }, []);

  // The spinner keeps the UI alive while the provider is thinking and doubles
  // as the clock for the agent elapsed times.
  useEffect(() => {
    if (!busy) return;
    const timer = setInterval(() => setFrame((value) => (value + 1) % SPINNER_FRAMES.length), 90);
    return () => clearInterval(timer);
  }, [busy]);

  const gate = useMemo<ApprovalGate>(
    () => ({
      request: (request) =>
        new Promise<boolean>((resolve) => {
          resolverRef.current = resolve;
          pendingRef.current = request;
          setPending(request);
        }),
    }),
    [],
  );

  const decide = useCallback((approved: boolean) => {
    const resolver = resolverRef.current;
    resolverRef.current = null;
    pendingRef.current = null;
    setPending(null);
    resolver?.(approved);
  }, []);

  const handleEvent = useCallback(
    (event: OrchestratorEvent) => {
      switch (event.type) {
        case 'phase': {
          setPhase(event.agent);
          setRows((current) =>
            current.map((row) =>
              row.name === event.agent
                ? {
                    ...row,
                    status:
                      event.status === 'started'
                        ? 'active'
                        : event.status === 'completed'
                          ? 'done'
                          : event.status === 'failed'
                            ? 'failed'
                            : 'skipped',
                    detail: event.detail ?? '',
                    elapsedMs: event.status === 'completed' || event.status === 'failed' ? row.elapsedMs : row.elapsedMs,
                  }
                : row,
            ),
          );
          if (event.status === 'started') {
            pushActivity(event.agent, `${event.agent} started`);
            pushOutput(`── ${event.agent.toUpperCase()} ───────────────────────────────`);
          } else if (event.status === 'completed') {
            pushOutput(`✓ ${event.agent} finished${event.detail ? `: ${event.detail.slice(0, 200)}` : ''}`);
          } else if (event.status === 'failed') {
            pushOutput(`✖ ${event.agent} failed: ${event.detail ?? 'unknown error'}`);
          }
          break;
        }
        case 'message':
          pushActivity(event.agent, event.text);
          pushOutput(event.text);
          break;
        case 'log':
          pushOutput(event.text);
          break;
        case 'approval':
          pushOutput(`⏸ approval requested: ${event.request.title}`);
          break;
        case 'approval-resolved':
          pushOutput(
            event.approved
              ? `✓ approved: ${event.request.title}`
              : `✗ denied: ${event.request.title}`,
          );
          break;
        case 'done':
          pushOutput(`✓ ${event.summary}`);
          break;
        case 'error':
          pushOutput(`ERROR: ${event.message}`);
          break;
      }
    },
    [pushActivity, pushOutput],
  );

  const runTask = useCallback(
    async (task: string) => {
      if (!settings.apiKey) {
        pushOutput('ERROR: no API key is configured. Run the setup again or set VERONICA_API_KEY.');
        return;
      }
      if (!settings.baseUrl) {
        pushOutput('ERROR: no base URL is configured. Use /provider custom <url> to set one.');
        return;
      }
      setBusy(true);
      setPhase('planner');
      setScrollOffset(0);
      setRows(initialRows());
      setActivity([]);
      const controller = new AbortController();
      abortRef.current = controller;
      const orchestrator = new Orchestrator({
        client,
        workspace,
        gate,
        emit: handleEvent,
        signal: controller.signal,
      });
      try {
        await orchestrator.run(task);
      } catch (error) {
        pushOutput(`ERROR: ${error instanceof Error ? error.message : String(error)}`);
      } finally {
        setBusy(false);
        setPhase('');
        abortRef.current = null;
      }
    },
    [client, gate, handleEvent, pushOutput, settings.apiKey, settings.baseUrl, workspace],
  );

  const handleSlash = useCallback(
    async (command: string): Promise<void> => {
      const [name = '', ...rest] = command.trim().split(/\s+/);
      const argument = rest.join(' ').trim();

      switch (name.toLowerCase()) {
        case 'help':
          pushOutput(HELP_TEXT);
          return;
        case 'status':
          pushOutput(
            [
              `provider : ${settings.provider}`,
              `model    : ${settings.model}`,
              `endpoint : ${settings.baseUrl}`,
              `api key  : ${settings.apiKey ? 'configured' : 'missing'}`,
              `workspace: ${workspace}`,
              `config   : ${configPath()}`,
            ].join('\n'),
          );
          return;
        case 'clear':
          setOutput([]);
          setActivity([]);
          return;
        case 'quit':
        case 'exit':
          onExit();
          return;
        case 'save': {
          try {
            saveStoredConfig({
              provider: settings.provider,
              baseUrl: settings.baseUrl,
              model: settings.model,
              ...(keyDirty ? {apiKey: settings.apiKey} : {}),
            });
            pushOutput(`✓ settings saved to ${configPath()}`);
          } catch (error) {
            pushOutput(`ERROR: could not save settings: ${error instanceof Error ? error.message : String(error)}`);
          }
          return;
        }
        case 'provider': {
          if (!argument) {
            pushOutput(`Usage: /provider <id> [base-url]. Known providers: ${Object.keys(PROVIDER_DEFAULTS).join(', ')}`);
            return;
          }
          const [providerName, ...urlParts] = argument.split(/\s+/);
          if (!providerName || !isProviderId(providerName.toLowerCase())) {
            pushOutput(`ERROR: unknown provider "${providerName ?? ''}". Known providers: ${Object.keys(PROVIDER_DEFAULTS).join(', ')}`);
            return;
          }
          const provider = providerName.toLowerCase() as ProviderId;
          const url = urlParts.join(' ').trim();
          setSettings((current) => ({
            ...current,
            provider,
            baseUrl: url || PROVIDER_DEFAULTS[provider].baseUrl,
            model: current.model || PROVIDER_DEFAULTS[provider].model,
          }));
          pushOutput(`✓ provider set to ${provider}${url ? ` (${url})` : ''}`);
          return;
        }
        case 'model': {
          if (!argument) {
            pushOutput('Usage: /model <model-id>');
            return;
          }
          setSettings((current) => ({...current, model: argument}));
          pushOutput(`✓ model set to ${argument}`);
          return;
        }
        case 'use': {
          if (!argument) {
            pushOutput('Usage: /use <number|model-id>');
            return;
          }
          const index = Number.parseInt(argument, 10);
          const selected =
            Number.isFinite(index) && index >= 1 && index <= models.length
              ? models[index - 1]
              : models.find((model) => model.id === argument);
          if (!selected) {
            pushOutput(`ERROR: "${argument}" is not in the model list. Run /models first.`);
            return;
          }
          setSettings((current) => ({...current, model: selected.id}));
          pushOutput(`✓ model set to ${selected.id}`);
          return;
        }
        case 'models': {
          setBusy(true);
          setPhase('models');
          try {
            const list = await client.listModels();
            setModels(list);
            if (list.length === 0) {
              pushOutput('The provider returned an empty model list.');
            } else {
              pushOutput(
                list
                  .map((model, index) => `${String(index + 1).padStart(3, ' ')}. ${model.id}${model.contextLength ? `  (${model.contextLength} ctx)` : ''}`)
                  .join('\n'),
              );
              pushOutput('Use /use <number> to switch model.');
            }
          } catch (error) {
            pushOutput(`ERROR: ${error instanceof Error ? error.message : String(error)}`);
          } finally {
            setBusy(false);
            setPhase('');
          }
          return;
        }
        default:
          pushOutput(`ERROR: unknown command "/${name}". Try /help.`);
      }
    },
    [client, models, onExit, pushOutput, settings, workspace],
  );

  const submit = useCallback(
    (override?: string) => {
      const text = (override ?? input).trim();
      if (!text) return;
      setHistory((current) => [...current, text].slice(-50));
      setHistoryIndex(-1);
      setInput('');
      setCursor(0);
      if (text.startsWith('/')) {
        void handleSlash(text.slice(1));
        return;
      }
      void runTask(text);
    },
    [handleSlash, input, runTask],
  );

  submitRef.current = submit;

  const handleKey = useCallback(
    (typed: string, key: Key) => {
      // While an approval is open the dialog owns the keyboard. Nothing else
      // may consume the key, otherwise a stray "y" would land in the prompt.
      if (pendingRef.current) {
        if (key.ctrl && typed === 'c') {
          decide(false);
          abortRef.current?.abort();
          pushOutput('Cancelling the current run…');
          return;
        }
        if (key.escape || typed === 'n' || typed === 'N') {
          decide(false);
          return;
        }
        if (typed === 'y' || typed === 'Y') {
          decide(true);
        }
        return;
      }

      if (key.ctrl && typed === 'c') {
        if (busyRef.current) {
          abortRef.current?.abort();
          pushOutput('Cancelling the current run…');
        } else {
          onExitRef.current();
        }
        return;
      }
      if (key.pageUp) {
        setScrollOffset((value) => value + 10);
        return;
      }
      if (key.pageDown) {
        setScrollOffset((value) => Math.max(0, value - 10));
        return;
      }
      if (key.return) {
        submitRef.current();
        return;
      }
      if (key.upArrow) {
        const entries = historyRef.current;
        if (entries.length === 0) return;
        const index = historyIndexRef.current;
        const next = index < 0 ? entries.length - 1 : Math.max(0, index - 1);
        setHistoryIndex(next);
        const value = entries[next] ?? '';
        setInput(value);
        setCursor(value.length);
        return;
      }
      if (key.downArrow) {
        const entries = historyRef.current;
        const index = historyIndexRef.current;
        if (index < 0) return;
        const next = index + 1;
        if (next >= entries.length) {
          setHistoryIndex(-1);
          setInput('');
          setCursor(0);
          return;
        }
        setHistoryIndex(next);
        const value = entries[next] ?? '';
        setInput(value);
        setCursor(value.length);
        return;
      }
      if (key.backspace || key.delete) {
        setInput((current) => {
          const position = Math.min(cursorRef.current, current.length);
          const next = current.slice(0, Math.max(0, position - 1)) + current.slice(position);
          setCursor(Math.max(0, position - 1));
          return next;
        });
        return;
      }
      if (key.leftArrow) {
        setCursor((value) => Math.max(0, value - 1));
        return;
      }
      if (key.rightArrow) {
        setCursor((value) => Math.min(inputRef.current.length, value + 1));
        return;
      }
      if (key.ctrl && typed === 'u') {
        setInput('');
        setCursor(0);
        return;
      }
      if (key.ctrl && typed === 'a') {
        setCursor(0);
        return;
      }
      if (key.ctrl && typed === 'e') {
        setCursor(inputRef.current.length);
        return;
      }
      if (typed && !key.ctrl && !key.meta) {
        // A pasted chunk can contain control characters. Strip them, and treat
        // a trailing newline as "submit" so a paste behaves like typed input.
        const cleaned = typed.replace(/[\x00-\x1f\x7f]/g, '');
        const current = inputRef.current;
        const position = Math.min(cursorRef.current, current.length);
        const nextText = current.slice(0, position) + cleaned + current.slice(position);
        if (cleaned) {
          setInput(nextText);
          setCursor(position + cleaned.length);
        }
        if (typed.includes('\r') || typed.includes('\n')) {
          setTimeout(() => submitRef.current(nextText), 0);
        }
      }
    },
    [decide, pushOutput],
  );

  useInput(handleKey, {isActive: mode === 'main'});

  if (mode === 'setup') {
    return (
      <SetupWizard
        initialProvider={settings.provider}
        onCancel={onExit}
        onComplete={(result) => {
          setSettings({
            provider: result.provider,
            baseUrl: result.baseUrl,
            model: result.model,
            apiKey: result.apiKey,
          });
          setKeyDirty(true);
          try {
            saveStoredConfig({
              provider: result.provider,
              baseUrl: result.baseUrl,
              model: result.model,
              apiKey: result.apiKey,
            });
            pushOutput(`✓ configuration saved to ${configPath()}`);
          } catch (error) {
            pushOutput(`ERROR: could not save configuration: ${error instanceof Error ? error.message : String(error)}`);
          }
          setMode('main');
        }}
      />
    );
  }

  const outputHeight = Math.max(4, terminalRows - 19);

  return (
    <Box flexDirection="column">
      <Header
        provider={settings.provider}
        model={settings.model}
        baseUrl={settings.baseUrl}
        busy={busy}
        phase={phase}
      />
      <PromptBar
        value={input}
        cursor={cursor}
        busy={busy}
        hint={busy ? 'Ctrl+C cancels the run · PageUp/PageDown scroll the output' : 'Enter sends · /help lists commands · ↑/↓ recalls history'}
      />
      <AgentStream rows={rows} frame={frame} latest={activity.at(-1)?.text ?? ''} />
      <OutputPane lines={output} offset={scrollOffset} height={outputHeight} />
      {pending ? <ApprovalModal request={pending} /> : null}
    </Box>
  );
}
