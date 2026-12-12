import React, {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import {Box, useInput, useStdout, type Key} from 'ink';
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
import {pickDefaultModel} from '../llm/modelPicker.js';
import type {ChatMessage, ModelEntry} from '../llm/types.js';
import {saveStoredConfig, type ResolvedConfig} from '../config.js';
import {listWorkspace, resolveWorkspacePath} from '../safety/paths.js';
import {readTextFile} from '../tools/fsTools.js';
import {readVersion} from '../version.js';
import {ApprovalModal, approvalModalRows} from './components/ApprovalModal.js';
import {CommandPalette} from './components/CommandPalette.js';
import {Footer, Hints} from './components/Footer.js';
import {OutputPane} from './components/OutputPane.js';
import {PipelineBar} from './components/PipelineBar.js';
import {PromptCard} from './components/PromptCard.js';
import {SetupWizard} from './components/SetupWizard.js';
import {Sidebar} from './components/Sidebar.js';
import {Splash} from './components/Splash.js';
import {TopBar} from './components/TopBar.js';
import {
  allSkills,
  filterSkills,
  findSkill,
  registerUserSkills,
  type Skill,
  type SkillContext,
} from './skills.js';
import {loadUserSkills, type UserSkillDefinition} from './userSkills.js';
import {MODES, type UiMode} from './theme.js';
import type {AgentRow, EntryKind, TranscriptEntry} from './types.js';

export interface AppProps {
  config: ResolvedConfig;
  workspace: string;
  onExit: () => void;
}

const SPINNER_FRAMES = spinners.dots.frames;
const MAX_TRANSCRIPT_ENTRIES = 400;
const VERSION = readVersion();

/**
 * The fixed chrome of the layout, measured in terminal rows.
 *
 * The transcript gets whatever is left over. Measuring it instead of letting
 * the transcript push the prompt card and the approval dialog off the bottom
 * of the screen keeps the safety gate visible, which matters more than a
 * longer scrollback.
 */
const TOP_ROWS = 2;
const PIPELINE_ROWS = 1;
const PROMPT_ROWS = 2;
const HINTS_ROWS = 1;
const FOOTER_ROWS = 1;
const PALETTE_CHROME_ROWS = 4;
const MIN_TRANSCRIPT_ROWS = 3;

function initialRows(): AgentRow[] {
  return AGENT_NAMES.map((name) => ({name, status: 'idle', detail: '', elapsedMs: 0}));
}

function nextMode(mode: UiMode): UiMode {
  const index = MODES.findIndex((entry) => entry.id === mode);
  const next = MODES[(index + 1) % MODES.length];
  return next?.id ?? 'build';
}

export function App({config, workspace, onExit}: AppProps): React.ReactElement {
  const {stdout} = useStdout();
  const terminalRows = stdout?.rows ?? 24;
  const terminalColumns = stdout?.columns ?? 100;

  const [mode, setMode] = useState<'setup' | 'main'>('main');
  const [uiMode, setUiMode] = useState<UiMode>('build');
  const [settings, setSettings] = useState({
    provider: config.provider,
    baseUrl: config.baseUrl,
    model: config.model,
    apiKey: config.apiKey,
    apiStyle: config.apiStyle,
    authStyle: config.authStyle,
    allowedHosts: config.allowedHosts,
  });
  const [rows, setRows] = useState<AgentRow[]>(initialRows);
  const [entries, setEntries] = useState<TranscriptEntry[]>([]);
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
  const [paletteIndex, setPaletteIndex] = useState(0);
  const [keyPrompt, setKeyPrompt] = useState<{active: boolean; value: string; autoModel: boolean}>({
    active: false,
    value: '',
    autoModel: false,
  });
  const [userSkills, setUserSkills] = useState<UserSkillDefinition[]>([]);
  const [approvals, setApprovals] = useState(0);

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
  const paletteIndexRef = useRef(paletteIndex);
  const keyPromptRef = useRef(keyPrompt);
  const uiModeRef = useRef(uiMode);
  const settingsRef = useRef(settings);
  const submitRef = useRef<(override?: string) => void>(() => undefined);
  const onExitRef = useRef(onExit);

  inputRef.current = input;
  cursorRef.current = cursor;
  busyRef.current = busy;
  historyRef.current = history;
  historyIndexRef.current = historyIndex;
  paletteIndexRef.current = paletteIndex;
  keyPromptRef.current = keyPrompt;
  uiModeRef.current = uiMode;
  settingsRef.current = settings;
  onExitRef.current = onExit;

  const resolverRef = useRef<((approved: boolean) => void) | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const entryId = useRef(0);
  const phaseStart = useRef<Record<string, number>>({});

  const client = useMemo(
    () =>
      new LlmClient({
        providerId: settings.provider,
        baseUrl: settings.baseUrl,
        apiKey: settings.apiKey,
        model: settings.model,
        style: settings.apiStyle,
        auth: settings.authStyle,
        allowedHosts: settings.allowedHosts,
      }),
    [settings],
  );

  const pushEntry = useCallback((kind: EntryKind, text: string, label?: string) => {
    setEntries((current) => {
      const entry: TranscriptEntry = {id: ++entryId.current, kind, text, ...(label ? {label} : {})};
      const next = [...current, entry];
      return next.length > MAX_TRANSCRIPT_ENTRIES ? next.slice(next.length - MAX_TRANSCRIPT_ENTRIES) : next;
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
    if (approved) setApprovals((value) => value + 1);
    resolver?.(approved);
  }, []);

  const handleEvent = useCallback(
    (event: OrchestratorEvent) => {
      switch (event.type) {
        case 'phase': {
          setPhase(event.agent);
          if (event.status === 'started') {
            phaseStart.current[event.agent] = Date.now();
            setRows((current) =>
              current.map((row) =>
                row.name === event.agent ? {...row, status: 'active', detail: '', elapsedMs: 0} : row,
              ),
            );
            pushEntry('system', `${event.agent} started`);
            return;
          }
          const started = phaseStart.current[event.agent] ?? 0;
          const elapsedMs = started ? Date.now() - started : rowElapsed(rows, event.agent);
          const status =
            event.status === 'completed' ? 'done' : event.status === 'failed' ? 'failed' : 'skipped';
          setRows((current) =>
            current.map((row) =>
              row.name === event.agent ? {...row, status, detail: event.detail ?? '', elapsedMs} : row,
            ),
          );
          if (event.status === 'completed') {
            pushEntry('success', `${event.agent} finished${event.detail ? `: ${event.detail.slice(0, 200)}` : ''}`);
          } else if (event.status === 'failed') {
            pushEntry('error', `${event.agent} failed: ${event.detail ?? 'unknown error'}`);
          }
          break;
        }
        case 'message':
          pushEntry('agent', event.text, event.agent);
          break;
        case 'log':
          pushEntry('tool', event.text);
          break;
        case 'approval':
          pushEntry('approval', `approval requested: ${event.request.title}`);
          break;
        case 'approval-resolved':
          pushEntry(
            event.approved ? 'success' : 'approval',
            event.approved ? `approved: ${event.request.title}` : `denied: ${event.request.title}`,
          );
          break;
        case 'done':
          pushEntry('success', event.summary);
          break;
        case 'error':
          pushEntry('error', event.message);
          break;
      }
    },
    [pushEntry, rows],
  );

  const askModel = useCallback(
    async (question: string, contextText?: string): Promise<string> => {
      const messages: ChatMessage[] = [
        {
          role: 'system',
          content:
            'You are a concise coding assistant inside the Veronica Code terminal UI. Answer in plain text, without JSON and without tool calls.',
        },
      ];
      if (contextText) {
        messages.push({role: 'user', content: `File content:\n${contextText}\n\nQuestion: ${question}`});
      } else {
        messages.push({role: 'user', content: question});
      }
      return client.chat(messages, {maxTokens: 1600});
    },
    [client],
  );

  const runPipeline = useCallback(
    async (task: string) => {
      if (!settings.apiKey && settings.provider !== 'ollama' && settings.provider !== 'lmstudio') {
        pushEntry('error', 'No API key is configured. Type /api to add one — the model is picked for you.');
        return;
      }
      if (!settings.baseUrl) {
        pushEntry('error', 'No base URL is configured. Use /provider custom <url> to set one.');
        return;
      }
      setBusy(true);
      setPhase('planner');
      setScrollOffset(0);
      setRows(initialRows());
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
        if (uiModeRef.current === 'plan') {
          await orchestrator.runStage('planner', task);
        } else {
          await orchestrator.run(task);
        }
      } catch (error) {
        pushEntry('error', error instanceof Error ? error.message : String(error));
      } finally {
        setBusy(false);
        setPhase('');
        abortRef.current = null;
      }
    },
    [client, gate, handleEvent, pushEntry, settings.apiKey, settings.baseUrl, settings.provider, workspace],
  );

  const runStage = useCallback(
    async (agent: AgentName, task: string) => {
      if (!settings.apiKey && settings.provider !== 'ollama' && settings.provider !== 'lmstudio') {
        pushEntry('error', 'No API key is configured. Type /api to add one — the model is picked for you.');
        return;
      }
      setBusy(true);
      setPhase(agent);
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
        await orchestrator.runStage(agent, task);
      } catch (error) {
        pushEntry('error', error instanceof Error ? error.message : String(error));
      } finally {
        setBusy(false);
        setPhase('');
        abortRef.current = null;
      }
    },
    [client, gate, handleEvent, pushEntry, settings.apiKey, settings.provider, workspace],
  );

  const listModels = useCallback(async (): Promise<ModelEntry[]> => {
    const list = await client.listModels();
    setModels(list);
    return list;
  }, [client]);

  const saveConfig = useCallback(
    (includeKey: boolean, allowedHosts?: string[]) => {
      const hosts = allowedHosts ?? settings.allowedHosts;
      try {
        saveStoredConfig({
          provider: settings.provider,
          baseUrl: settings.baseUrl,
          model: settings.model,
          ...(includeKey && settings.apiKey ? {apiKey: settings.apiKey} : {}),
          apiStyle: settings.apiStyle,
          authStyle: settings.authStyle,
          ...(hosts.length > 0 ? {allowedHosts: hosts} : {}),
        });
      } catch (error) {
        pushEntry('error', `could not save the settings: ${error instanceof Error ? error.message : String(error)}`);
      }
    },
    [pushEntry, settings],
  );

  /**
   * Store the API key and — when the user asked for it — pick a model for
   * them, so the tool is ready to work right after the key is pasted.
   */
  const applyApiKey = useCallback(
    async (value: string, autoModel: boolean) => {
      const next = {...settingsRef.current, apiKey: value};
      settingsRef.current = next;
      setSettings(next);
      try {
        saveStoredConfig({
          provider: next.provider,
          baseUrl: next.baseUrl,
          model: next.model,
          apiKey: value,
          apiStyle: next.apiStyle,
          authStyle: next.authStyle,
          ...(next.allowedHosts.length > 0 ? {allowedHosts: next.allowedHosts} : {}),
        });
      } catch (error) {
        pushEntry('error', `could not store the key: ${error instanceof Error ? error.message : String(error)}`);
        return;
      }
      pushEntry('success', 'API key stored locally (never printed).');
      if (!autoModel) return;

      // Fetch the catalogue with the new key and choose a sensible model.
      const probe = new LlmClient({
        providerId: next.provider,
        baseUrl: next.baseUrl,
        apiKey: value,
        model: next.model,
        style: next.apiStyle,
        auth: next.authStyle,
        allowedHosts: next.allowedHosts,
      });
      try {
        const models = await probe.listModels();
        setModels(models);
        const picked = pickDefaultModel(models, {provider: next.provider, current: next.model});
        if (!picked) {
          pushEntry('system', 'The provider does not publish a model list — set one with /model <id>.');
          return;
        }
        const withModel = {...next, model: picked};
        settingsRef.current = withModel;
        setSettings(withModel);
        try {
          saveStoredConfig({
            provider: withModel.provider,
            baseUrl: withModel.baseUrl,
            model: withModel.model,
            apiKey: value,
            apiStyle: withModel.apiStyle,
            authStyle: withModel.authStyle,
            ...(withModel.allowedHosts.length > 0 ? {allowedHosts: withModel.allowedHosts} : {}),
          });
        } catch {
          // The key is already stored; a failed model write is not fatal.
        }
        pushEntry('success', `Model chosen for you: ${picked}`);
        pushEntry('system', 'Change it whenever you like: /models → /use <n>, or /model <id>.');
      } catch (error) {
        const code = (error as {code?: string}).code;
        pushEntry(
          'error',
          code === 'no-catalogue'
            ? 'This endpoint does not publish a model list — set one with /model <id>.'
            : `Could not fetch the model list: ${error instanceof Error ? error.message : String(error)}`,
        );
      }
    },
    [pushEntry],
  );

  /** Re-read the skills the user wrote or installed. */
  const refreshUserSkills = useCallback(() => {
    setUserSkills(loadUserSkills(workspace));
  }, [workspace]);

  useEffect(() => {
    refreshUserSkills();
  }, [refreshUserSkills]);

  /**
   * The user's own skills become real skills: they show up in the palette,
   * in `/help` and they run by their name.
   */
  const userSkillEntries = useMemo<Skill[]>(
    () =>
      userSkills.map((definition) => ({
        name: definition.name,
        description: definition.description || 'Your own skill',
        usage: definition.source,
        category: 'user' as const,
        run: async (context: SkillContext, argument: string) => {
          const task = argument.trim()
            ? `${definition.instructions}\n\nTask: ${argument.trim()}`
            : definition.instructions;
          context.emit('system', `Running your skill “${definition.name}”.`);
          if (context.mode === 'ask') {
            const answer = await context.ask(task);
            for (const textLine of answer.split(/\r?\n/)) {
              context.emit('agent', textLine, 'answer');
            }
            return;
          }
          await context.runPipeline(task);
        },
      })),
    [userSkills],
  );

  useEffect(() => {
    registerUserSkills(userSkillEntries);
  }, [userSkillEntries]);

  const readWorkspaceFile = useCallback(
    (relative: string): {ok: boolean; text?: string; reason?: string} => {
      const resolution = resolveWorkspacePath(workspace, relative);
      if (!resolution.ok || !resolution.absolute) {
        return {ok: false, reason: resolution.reason ?? 'the path could not be resolved'};
      }
      const result = readTextFile(resolution.absolute, 200_000);
      if (!result.ok || result.content === undefined) {
        return {ok: false, reason: result.reason ?? 'the file could not be read'};
      }
      return {ok: true, text: result.content};
    },
    [workspace],
  );

  const listWorkspaceDir = useCallback(
    (relative: string) => {
      const result = listWorkspace(workspace, relative);
      return {
        ok: result.ok,
        entries: result.entries,
        reason: result.reason,
      };
    },
    [workspace],
  );

  const skillContext = useMemo<SkillContext>(
    () => ({
      workspace,
      settings,
      models,
      history,
      mode: uiMode,
      client,
      gate,
      version: VERSION,
      transcriptChars: () => entries.reduce((total, entry) => total + entry.text.length, 0),
      emit: pushEntry,
      setSettings: (patch) => setSettings((current) => ({...current, ...patch})),
      setMode: setUiMode,
      openPalette: () => {
        setInput('/');
        setCursor(1);
        setPaletteIndex(0);
      },
      requestKey: (options) => {
        setKeyPrompt({active: true, value: '', autoModel: Boolean(options?.autoModel)});
      },
      openSetup: () => setMode('setup'),
      refreshUserSkills,
      clear: () => setEntries([]),
      exit: () => onExitRef.current(),
      listModels,
      runPipeline,
      runStage,
      ask: askModel,
      saveConfig,
      readWorkspaceFile,
      listWorkspaceDir,
    }),
    [
      askModel,
      client,
      entries,
      gate,
      history,
      listModels,
      listWorkspaceDir,
      models,
      pushEntry,
      readWorkspaceFile,
      refreshUserSkills,
      runPipeline,
      runStage,
      saveConfig,
      settings,
      uiMode,
      workspace,
    ],
  );

  const runSkill = useCallback(
    async (text: string): Promise<void> => {
      const [name = '', ...rest] = text.slice(1).trim().split(/\s+/);
      const argument = rest.join(' ').trim();
      let skill = findSkill(name);
      if (!skill) {
        const matches = allSkills().filter((entry) => entry.name.startsWith(name.toLowerCase()));
        if (matches.length === 1) skill = matches[0];
      }
      if (!skill) {
        pushEntry('error', `unknown command "/${name}". Try /help for the list of skills.`);
        return;
      }
      try {
        await skill.run(skillContext, argument);
      } catch (error) {
        pushEntry('error', error instanceof Error ? error.message : String(error));
      }
    },
    [pushEntry, skillContext],
  );

  const submit = useCallback(
    (override?: string) => {
      const text = (override ?? input).trim();
      if (!text) return;
      setHistory((current) => [...current, text].slice(-50));
      setHistoryIndex(-1);
      setInput('');
      setCursor(0);
      setPaletteIndex(0);
      setScrollOffset(0);
      if (text.startsWith('/')) {
        void runSkill(text);
        return;
      }
      pushEntry('user', text, 'you');
      if (uiModeRef.current === 'ask') {
        setBusy(true);
        void askModel(text)
          .then((answer) => {
            for (const line of answer.split(/\r?\n/)) pushEntry('agent', line, 'answer');
          })
          .catch((error: unknown) => {
            pushEntry('error', error instanceof Error ? error.message : String(error));
          })
          .finally(() => setBusy(false));
        return;
      }
      void runPipeline(text);
    },
    [askModel, input, pushEntry, runPipeline, runSkill],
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
          pushEntry('system', 'Cancelling the current run…');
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

      // The masked API key prompt owns the keyboard while it is open.
      if (keyPromptRef.current.active) {
        if (key.ctrl && typed === 'c') {
          setKeyPrompt({active: false, value: '', autoModel: false});
          return;
        }
        if (key.escape) {
          setKeyPrompt({active: false, value: '', autoModel: false});
          pushEntry('system', 'API key entry cancelled.');
          return;
        }
        if (key.return) {
          const value = keyPromptRef.current.value.trim();
          const autoModel = keyPromptRef.current.autoModel;
          setKeyPrompt({active: false, value: '', autoModel: false});
          if (!value) {
            pushEntry('error', 'No key entered.');
            return;
          }
          void applyApiKey(value, autoModel);
          return;
        }
        if (key.backspace || key.delete) {
          setKeyPrompt((current) => ({...current, value: current.value.slice(0, -1)}));
          return;
        }
        if (typed && !key.ctrl && !key.meta) {
          const cleaned = typed.replace(/[\x00-\x1f\x7f]/g, '');
          if (cleaned) setKeyPrompt((current) => ({...current, value: current.value + cleaned}));
        }
        return;
      }

      if (key.ctrl && typed === 'c') {
        if (busyRef.current) {
          abortRef.current?.abort();
          pushEntry('system', 'Cancelling the current run…');
        } else {
          onExitRef.current();
        }
        return;
      }
      if (key.ctrl && typed === 'p') {
        setInput('/');
        setCursor(1);
        setPaletteIndex(0);
        return;
      }
      if (key.shift && key.tab) {
        const next = nextMode(uiModeRef.current);
        setUiMode(next);
        const label = MODES.find((entry) => entry.id === next);
        pushEntry('system', `mode: ${label?.label ?? next} — ${label?.hint ?? ''}`);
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

      const paletteOpen = inputRef.current.startsWith('/');

      if (key.upArrow || key.downArrow) {
        if (paletteOpen) {
          const count = filterSkills(inputRef.current.slice(1)).length;
          if (count === 0) return;
          const delta = key.upArrow ? -1 : 1;
          const next = (paletteIndexRef.current + delta + count) % count;
          setPaletteIndex(next);
          return;
        }
        const entries = historyRef.current;
        if (key.upArrow) {
          if (entries.length === 0) return;
          const index = historyIndexRef.current;
          const nextIndex = index < 0 ? entries.length - 1 : Math.max(0, index - 1);
          setHistoryIndex(nextIndex);
          const value = entries[nextIndex] ?? '';
          setInput(value);
          setCursor(value.length);
          return;
        }
        const index = historyIndexRef.current;
        if (index < 0) return;
        const nextIndex = index + 1;
        if (nextIndex >= entries.length) {
          setHistoryIndex(-1);
          setInput('');
          setCursor(0);
          return;
        }
        setHistoryIndex(nextIndex);
        const value = entries[nextIndex] ?? '';
        setInput(value);
        setCursor(value.length);
        return;
      }
      if (key.tab && paletteOpen) {
        const matches = filterSkills(inputRef.current.slice(1));
        const selected = matches[paletteIndexRef.current] ?? matches[0];
        if (!selected) return;
        const nextText = `/${selected.name} `;
        setInput(nextText);
        setCursor(nextText.length);
        setPaletteIndex(0);
        return;
      }
      if (key.backspace || key.delete) {
        setInput((current) => {
          const position = Math.min(cursorRef.current, current.length);
          const next = current.slice(0, Math.max(0, position - 1)) + current.slice(position);
          setCursor(Math.max(0, position - 1));
          setPaletteIndex(0);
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
        setPaletteIndex(0);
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
          setPaletteIndex(0);
        }
        if (typed.includes('\r') || typed.includes('\n')) {
          setTimeout(() => submitRef.current(nextText), 0);
        }
      }
    },
    [applyApiKey, decide, pushEntry],
  );

  useInput(handleKey, {isActive: mode === 'main'});

  if (mode === 'setup') {
    return (
      <SetupWizard
        initialProvider={settings.provider}
        onCancel={() => setMode('main')}
        onComplete={(result) => {
          setSettings({
            provider: result.provider,
            baseUrl: result.baseUrl,
            model: result.model,
            apiKey: result.apiKey,
            apiStyle: result.apiStyle,
            authStyle: result.authStyle,
            allowedHosts: settings.allowedHosts,
          });
          try {
            saveStoredConfig({
              provider: result.provider,
              baseUrl: result.baseUrl,
              model: result.model,
              apiKey: result.apiKey,
              apiStyle: result.apiStyle,
              authStyle: result.authStyle,
            });
          } catch (error) {
            pushEntry('error', `could not save the configuration: ${error instanceof Error ? error.message : String(error)}`);
          }
          setMode('main');
        }}
      />
    );
  }

  const paletteItems = filterSkills(input.slice(1)).map((skill) => ({
    name: skill.name,
    description: skill.description,
    category: skill.category,
  }));
  const paletteOpen = input.startsWith('/') && !pending && !keyPrompt.active;
  const showSidebar = terminalColumns >= 100;

  // Work out how many rows every part of the screen gets before anything is
  // rendered, so the total always fits the terminal.
  const fixedRows = TOP_ROWS + PIPELINE_ROWS + PROMPT_ROWS + HINTS_ROWS + FOOTER_ROWS;
  const modalRows = pending ? approvalModalRows(pending) : 0;
  const paletteBudget = Math.max(0, terminalRows - fixedRows - modalRows - MIN_TRANSCRIPT_ROWS);
  const paletteVisible = paletteOpen
    ? Math.min(12, Math.max(3, paletteBudget - PALETTE_CHROME_ROWS))
    : 0;
  const paletteRows = paletteOpen
    ? (paletteItems.length === 0 ? PALETTE_CHROME_ROWS + 1 : paletteVisible + PALETTE_CHROME_ROWS)
    : 0;
  const outputHeight = Math.max(
    MIN_TRANSCRIPT_ROWS,
    terminalRows - fixedRows - modalRows - paletteRows,
  );
  const transcriptWidth = Math.max(40, terminalColumns - (showSidebar ? 30 : 0));
  const modeLabel = MODES.find((entry) => entry.id === uiMode);
  const lastTask = [...entries].reverse().find((entry) => entry.kind === 'user')?.text ?? '';

  return (
    <Box flexDirection="column" width={terminalColumns} height={terminalRows} overflow="hidden">
      <Box flexShrink={0}>
        <TopBar
          version={VERSION}
          mode={modeLabel?.label ?? uiMode}
          status={busy ? 'working' : 'idle'}
          phase={phase}
          workspace={workspace}
          provider={settings.provider}
          model={settings.model}
          width={terminalColumns}
        />
      </Box>
      <Box flexShrink={0}>
        <PipelineBar rows={rows} frame={frame} width={terminalColumns} />
      </Box>
      <Box flexDirection="row" flexGrow={1} height={outputHeight} overflow="hidden">
        <Box flexDirection="column" flexGrow={1} overflow="hidden">
          {entries.length === 0 ? (
            <Splash
              version={VERSION}
              width={transcriptWidth}
              height={outputHeight}
              status={settings.apiKey ? `${settings.provider} · ${settings.model}` : 'no API key yet — type /api'}
            />
          ) : (
            <OutputPane
              entries={entries}
              offset={scrollOffset}
              height={outputHeight}
              width={transcriptWidth}
            />
          )}
        </Box>
        {showSidebar ? (
          <Sidebar
            rows={rows}
            task={lastTask}
            mode={modeLabel?.label ?? uiMode}
            provider={settings.provider}
            model={settings.model}
            endpoint={settings.baseUrl}
            transcriptChars={entries.reduce((total, entry) => total + entry.text.length, 0)}
            approvals={approvals}
          />
        ) : null}
      </Box>
      {paletteOpen ? (
        <Box flexShrink={0}>
          <CommandPalette
            items={paletteItems}
            selected={Math.min(paletteIndex, Math.max(0, paletteItems.length - 1))}
            query={input.slice(1)}
            width={terminalColumns}
            maxVisible={paletteVisible}
          />
        </Box>
      ) : null}
      <Box flexShrink={0}>
        {pending ? (
          <ApprovalModal request={pending} />
        ) : (
          <PromptCard
            value={input}
            cursor={cursor}
            busy={busy}
            mode={uiMode}
            provider={settings.provider}
            model={settings.model}
            apiStyle={settings.apiStyle}
            placeholder="Describe a task, or type / for the command palette"
            width={transcriptWidth}
            {...(keyPrompt.active
              ? {secret: {label: 'API key: ', value: keyPrompt.value}}
              : {})}
          />
        )}
      </Box>
      <Box flexShrink={0}>
        <Hints
          width={terminalColumns}
          hints={
            busy
              ? 'ctrl+c cancels · pageup/pagedown scroll · y/n approve'
              : 'enter sends · shift+tab mode · ctrl+p commands · /api adds a key'
          }
        />
      </Box>
      <Box flexShrink={0}>
        <Footer left={workspace} right={`veronica-code v${VERSION}`} width={terminalColumns} />
      </Box>
    </Box>
  );
}

function rowElapsed(rows: AgentRow[], name: string): number {
  const row = rows.find((entry) => entry.name === name);
  return row?.elapsedMs ?? 0;
}
