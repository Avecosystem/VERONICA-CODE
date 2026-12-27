import React, {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import path from 'node:path';
import {Box, useInput, useStdout, type Key} from 'ink';
import spinners from 'cli-spinners';
import {Orchestrator} from '../agents/orchestrator.js';
import {
  AGENT_NAMES,
  type AgentName,
  type AgentOption,
  type ApprovalGate,
  type ApprovalRequest,
  type ChoiceGate,
  type ChoiceRequest,
  type FileChange,
  type OrchestratorEvent,
  type PlanDocument,
  type QuestionGate,
  type QuestionRequest,
} from '../agents/types.js';
import {LlmClient} from '../llm/client.js';
import {filterModels, pickDefaultModel} from '../llm/modelPicker.js';
import {routeForKey, type ProviderRoute} from '../llm/router.js';
import type {ChatMessage, ModelEntry} from '../llm/types.js';
import {saveStoredConfig, PROVIDER_DEFAULTS, detectApiStyle, type ProviderId, type ResolvedConfig} from '../config.js';
import {folderToCreate, listWorkspace, resolveWorkspacePath} from '../safety/paths.js';
import {validateEndpoint} from '../safety/endpoint.js';
import {readTextFile, writeTextFileAtomic} from '../tools/fsTools.js';
import {previewState, stopPreview} from '../tools/preview.js';
import {readVersion} from '../version.js';
import {checkForUpdate} from '../update.js';
import {languageById, languageForPath} from '../languages/registry.js';
import {ApprovalModal, approvalModalRows} from './components/ApprovalModal.js';
import {BootScreen} from './components/BootScreen.js';
import {CommandPalette} from './components/CommandPalette.js';
import {Footer, Hints} from './components/Footer.js';
import {ModelPicker} from './components/ModelPicker.js';
import {OptionPicker, optionPickerRows} from './components/OptionPicker.js';
import {OutputPane} from './components/OutputPane.js';
import {PipelineBar} from './components/PipelineBar.js';
import {PromptCard} from './components/PromptCard.js';
import {
  ProviderPicker,
  filterProviders,
  providerEntries,
  type ProviderEntry,
} from './components/ProviderPicker.js';
import {SetupWizard} from './components/SetupWizard.js';
import {SessionTabs} from './components/SessionTabs.js';
import {Sidebar, SIDEBAR_WIDTH, type SidebarItem} from './components/Sidebar.js';
import {Splash} from './components/Splash.js';
import {TopBar} from './components/TopBar.js';
import {approvalPreviewRows, computeLayout} from './layout.js';
import {MOUSE_OFF, MOUSE_ON, parseMouseChunk, stripMouseEvents} from './mouse.js';
import {translationPrompt} from './readmeTranslator.js';
import {bottomStartIndex, flattenEntries, usableWidth} from './transcript.js';
import {useTerminalSize} from './useTerminalSize.js';
import {stopAllMcpServers} from '../mcp/registry.js';
import {
  allSkills,
  filterSkills,
  findSkill,
  registerUserSkills,
  type Skill,
  type SkillContext,
} from './skills.js';
import {loadUserSkills, type UserSkillDefinition} from './userSkills.js';
import {apiIsConfigured, apiKeyLabel, isLocalProvider, providerDisplayName} from './providerName.js';
import {modelDetail} from './modelDetail.js';
import {modelAfterSwitch} from './providerSwitch.js';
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
/** How many models the picker shows at once. */
const MODEL_PICKER_ROWS = 10;
/**
 * How long the startup banner stays on the screen (milliseconds).
 *
 * The banner is the first frame, so it is on the screen as soon as the app can
 * draw at all — the wait below is the whole of the delay before the welcome
 * box. It is decoration: long enough to read the wordmark, short enough that
 * nobody waits for it, and a key press skips it entirely.
 */
const BOOT_MS = 600;
/** How fast the caret of the prompt blinks (milliseconds). */
const CARET_BLINK_MS = 530;
/** The notice shown when a tab action is tried while a run is in flight. */
const BUSY_SESSION_MESSAGE = 'A run is in progress — wait or press ctrl+c before switching sessions.';

type AppMode = 'setup' | 'main' | 'models' | 'providers';

function initialRows(): AgentRow[] {
  return AGENT_NAMES.map((name) => ({name, status: 'idle', detail: '', activity: '', elapsedMs: 0}));
}

/**
 * Everything one session tab remembers.
 *
 * The screen state is kept in the ordinary hooks for the tab that is on the
 * screen; when the user switches tabs, the active tab is saved into this
 * snapshot and the chosen tab's snapshot is loaded back. `messages` is the
 * conversation the model itself remembers, so each tab is a separate
 * conversation for the AI as well as for the user.
 */
interface SessionSnapshot {
  entries: TranscriptEntry[];
  history: string[];
  historyIndex: number;
  scrollTop: number | null;
  plan: PlanDocument | null;
  planPath: string;
  approvals: number;
  fileChanges: FileChange[];
  rows: AgentRow[];
  input: string;
  cursor: number;
  messages: ChatMessage[];
}

interface SessionMeta {
  id: number;
  title: string;
  snapshot: SessionSnapshot;
}

/** How many chat messages a tab keeps for the model to remember. */
const MAX_MEMORY_MESSAGES = 16;
/** How many characters of one remembered message are kept. */
const MAX_MEMORY_CHARS = 3000;

function emptySessionSnapshot(): SessionSnapshot {
  return {
    entries: [],
    history: [],
    historyIndex: -1,
    scrollTop: null,
    plan: null,
    planPath: '',
    approvals: 0,
    fileChanges: [],
    rows: initialRows(),
    input: '',
    cursor: 0,
    messages: [],
  };
}

/** The title a new tab gets from the first prompt typed into it. */
function titleFromPrompt(text: string): string {
  const clean = text.replace(/\s+/g, ' ').trim();
  if (!clean) return '';
  return clean.length > 24 ? `${clean.slice(0, 23)}…` : clean;
}

function nextMode(mode: UiMode): UiMode {
  const index = MODES.findIndex((entry) => entry.id === mode);
  const next = MODES[(index + 1) % MODES.length];
  return next?.id ?? 'build';
}

export function App({config, workspace, onExit}: AppProps): React.ReactElement {
  const {rows: terminalRows, columns: terminalColumns} = useTerminalSize();

  const [mode, setMode] = useState<AppMode>('main');
  /**
   * The startup banner.
   *
   * The user asked for the big, colourful wordmark to come back when `veronica`
   * starts, so the first thing on the screen is the rainbow banner. It is
   * replaced by the normal interface as soon as the application is ready.
   */
  const [booting, setBooting] = useState(true);
  /**
   * The newest published version, when one is newer than this build.
   *
   * Empty until the release check answers, and it stays empty when the feed is
   * unreachable — a failed check must never change the screen.
   */
  const [updateAvailable, setUpdateAvailable] = useState('');
  /** Whether the caret of the prompt is lit. */
  const [caretOn, setCaretOn] = useState(true);
  const [workspacePath, setWorkspacePath] = useState(workspace);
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
  /** The session tabs, in the order they appear at the top of the screen. */
  const [sessions, setSessions] = useState<SessionMeta[]>(() => [
    {id: 1, title: 'Session 1', snapshot: emptySessionSnapshot()},
  ]);
  const [activeSessionId, setActiveSessionId] = useState(1);
  const [entries, setEntries] = useState<TranscriptEntry[]>([]);
  const [input, setInput] = useState('');
  const [cursor, setCursor] = useState(0);
  const [busy, setBusy] = useState(false);
  const [phase, setPhase] = useState('');
  const [pending, setPending] = useState<ApprovalRequest | null>(null);
  /**
   * The scroll position of the transcript.
   *
   * `null` means "follow the newest line". A number is the index of the
   * first line that is shown, so the view stays on the same text when new
   * lines arrive instead of jumping to the bottom.
   */
  const [scrollTop, setScrollTop] = useState<number | null>(null);
  /** The options the agents offered — the user picks one. */
  const [choice, setChoice] = useState<ChoiceRequest | null>(null);
  const [choiceIndex, setChoiceIndex] = useState(0);
  /**
   * The question the Planner asked before it plans.
   *
   * The answer is typed into the prompt card, so the question is shown right
   * above the input line.
   */
  const [question, setQuestion] = useState<QuestionRequest | null>(null);
  const [questionValue, setQuestionValue] = useState('');
  /** The sidebar owns the keyboard — ctrl+g toggles it. */
  const [sidebarFocus, setSidebarFocus] = useState(false);
  const [sidebarItem, setSidebarItem] = useState<SidebarItem>('provider');
  /** The provider picker: search text, caret and the highlighted entry. */
  const [providerQuery, setProviderQuery] = useState('');
  const [providerCursor, setProviderCursor] = useState(0);
  const [providerIndex, setProviderIndex] = useState(0);
  /** The plan of the current run, shown as a checklist in the sidebar. */
  const [plan, setPlan] = useState<PlanDocument | null>(null);
  /**
   * The plan file of the current run.
   *
   * The path is what the user asked to see "come forward" in build mode: it
   * is written to the transcript once, and the sidebar keeps it on screen for
   * the whole run, so the Markdown file behind the work is never a mystery.
   */
  const [planPath, setPlanPath] = useState('');
  /** The language the user wants the agents to use, e.g. "rust". */
  const [preferredLanguage, setPreferredLanguage] = useState('');
  const [models, setModels] = useState<ModelEntry[]>([]);
  const [frame, setFrame] = useState(0);
  const [history, setHistory] = useState<string[]>([]);
  const [historyIndex, setHistoryIndex] = useState(-1);
  const [paletteIndex, setPaletteIndex] = useState(0);
  const [keyPrompt, setKeyPrompt] = useState<{
    active: boolean;
    value: string;
    autoModel: boolean;
    /** Read the API out of the key itself (the key says which service issued it). */
    detect: boolean;
  }>({
    active: false,
    value: '',
    autoModel: false,
    detect: false,
  });
  const [userSkills, setUserSkills] = useState<UserSkillDefinition[]>([]);
  const [approvals, setApprovals] = useState(0);
  const [fileChanges, setFileChanges] = useState<FileChange[]>([]);
  // The model picker.
  const [modelQuery, setModelQuery] = useState('');
  const [modelCursor, setModelCursor] = useState(0);
  const [modelIndex, setModelIndex] = useState(0);
  const [modelLoading, setModelLoading] = useState(false);
  const [modelError, setModelError] = useState('');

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
  const modelsRef = useRef<ModelEntry[]>([]);
  const modelQueryRef = useRef(modelQuery);
  const modelCursorRef = useRef(modelCursor);
  const modelIndexRef = useRef(modelIndex);
  const activeAgentRef = useRef<AgentName | ''>('');
  const choiceRef = useRef<ChoiceRequest | null>(null);
  const choiceIndexRef = useRef(0);
  const questionRef = useRef<QuestionRequest | null>(null);
  const questionValueRef = useRef('');
  const sidebarFocusRef = useRef(false);
  const sidebarItemRef = useRef<SidebarItem>('provider');
  const providerQueryRef = useRef('');
  const providerCursorRef = useRef(0);
  const providerIndexRef = useRef(0);
  const scrollTopRef = useRef<number | null>(null);
  const maxTopRef = useRef(0);
  /** Session tabs: the next id, the active id and the live session list. */
  const sessionCounterRef = useRef(1);
  const activeSessionIdRef = useRef(1);
  const sessionsRef = useRef<SessionMeta[]>(sessions);
  /** The chat turns of the active tab, sent to the Planner as memory. */
  const conversationRef = useRef<ChatMessage[]>([]);
  /** Set on every render so stable handlers can snapshot the active tab. */
  const captureRef = useRef<() => SessionSnapshot>(() => emptySessionSnapshot());
  /**
   * The part of a mouse report that has not arrived yet.
   *
   * A terminal may write the escape byte and the payload in two reads, so the
   * parser keeps the beginning of an unfinished sequence until the rest
   * follows.
   */
  const mouseBufferRef = useRef('');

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
  modelsRef.current = models;
  modelQueryRef.current = modelQuery;
  modelCursorRef.current = modelCursor;
  modelIndexRef.current = modelIndex;
  choiceRef.current = choice;
  choiceIndexRef.current = choiceIndex;
  questionRef.current = question;
  questionValueRef.current = questionValue;
  sidebarFocusRef.current = sidebarFocus;
  sidebarItemRef.current = sidebarItem;
  providerQueryRef.current = providerQuery;
  providerCursorRef.current = providerCursor;
  providerIndexRef.current = providerIndex;
  scrollTopRef.current = scrollTop;
  sessionsRef.current = sessions;
  activeSessionIdRef.current = activeSessionId;
  captureRef.current = () => ({
    entries,
    history,
    historyIndex,
    // The refs carry the newest value even when a key handler has just
    // cleared the prompt and React has not rendered yet — a slash command
    // like /session switches tabs in the same tick.
    scrollTop: scrollTopRef.current,
    plan,
    planPath,
    approvals,
    fileChanges,
    rows: rows.map((row) => ({...row})),
    input: inputRef.current,
    cursor: cursorRef.current,
    messages: conversationRef.current,
  });

  const resolverRef = useRef<((approved: boolean) => void) | null>(null);
  const choiceResolverRef = useRef<((option: AgentOption | null) => void) | null>(null);
  const questionResolverRef = useRef<((answer: string | null) => void) | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const entryId = useRef(0);
  const phaseStart = useRef<Record<string, number>>({});
  const {stdout} = useStdout();

  /**
   * Leave the application.
   *
   * A preview that is still running is stopped first, and the MCP servers are
   * shut down, so no server and no browser session is left behind on the
   * machine when the session ends.
   */
  const exitApp = useCallback(() => {
    stopPreview();
    void stopAllMcpServers();
    onExitRef.current();
  }, []);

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

  /**
   * Add lines to the transcript.
   *
   * A message with several lines is stored line by line, so the transcript
   * can always show the end of a long answer instead of dropping it whole.
   * The label is only repeated on the first line of a message.
   */
  const pushEntry = useCallback((kind: EntryKind, text: string, label?: string) => {
    const parts = text.split(/\r?\n/);
    setEntries((current) => {
      const added: TranscriptEntry[] = parts.map((part, index) => ({
        id: ++entryId.current,
        kind,
        text: part,
        ...(label && index === 0 ? {label} : {}),
      }));
      const next = [...current, ...added];
      return next.length > MAX_TRANSCRIPT_ENTRIES ? next.slice(next.length - MAX_TRANSCRIPT_ENTRIES) : next;
    });
  }, []);

  /** Put a saved tab back on the screen. */
  const loadSnapshot = useCallback((snapshot: SessionSnapshot) => {
    setEntries(snapshot.entries);
    setHistory(snapshot.history);
    setHistoryIndex(snapshot.historyIndex);
    setScrollTop(snapshot.scrollTop);
    setPlan(snapshot.plan);
    setPlanPath(snapshot.planPath);
    setApprovals(snapshot.approvals);
    setFileChanges(snapshot.fileChanges);
    setRows(snapshot.rows);
    setInput(snapshot.input);
    setCursor(snapshot.cursor);
    setPaletteIndex(0);
    conversationRef.current = snapshot.messages;
    inputRef.current = snapshot.input;
    cursorRef.current = snapshot.cursor;
    historyIndexRef.current = snapshot.historyIndex;
    scrollTopRef.current = snapshot.scrollTop;
  }, []);

  /** Save the tab that is on the screen back into the session list. */
  const persistActiveSession = useCallback((): SessionMeta[] => {
    const currentId = activeSessionIdRef.current;
    const snapshot = captureRef.current();
    const next = sessionsRef.current.map((session) =>
      session.id === currentId ? {...session, snapshot} : session,
    );
    sessionsRef.current = next;
    return next;
  }, []);

  /** Open a new, empty session tab. The current tab stays intact. */
  const newSession = useCallback(() => {
    if (busyRef.current) {
      pushEntry('system', BUSY_SESSION_MESSAGE);
      return;
    }
    const next = persistActiveSession();
    const id = ++sessionCounterRef.current;
    const meta: SessionMeta = {id, title: `Session ${id}`, snapshot: emptySessionSnapshot()};
    const list = [...next, meta];
    sessionsRef.current = list;
    setSessions(list);
    activeSessionIdRef.current = id;
    setActiveSessionId(id);
    loadSnapshot(meta.snapshot);
  }, [loadSnapshot, persistActiveSession, pushEntry]);

  /**
   * Switch to another tab. `target` is a 1-based tab number, a tab id or a
   * title (exact, or a unique beginning of one).
   */
  const switchSession = useCallback(
    (target: string): boolean => {
      const raw = target.trim();
      if (!raw) return false;
      const list = sessionsRef.current;
      const lower = raw.toLowerCase();
      let match: SessionMeta | undefined;
      if (/^\d+$/.test(raw)) {
        match = list[Number(raw) - 1];
      }
      if (!match) {
        match =
          list.find((session) => session.title.toLowerCase() === lower) ??
          list.find((session) => session.title.toLowerCase().startsWith(lower));
      }
      if (!match) return false;
      if (match.id === activeSessionIdRef.current) return true;
      if (busyRef.current) {
        pushEntry('system', BUSY_SESSION_MESSAGE);
        return true;
      }
      const currentId = activeSessionIdRef.current;
      const snapshot = captureRef.current();
      const next = list.map((session) =>
        session.id === currentId ? {...session, snapshot} : session,
      );
      sessionsRef.current = next;
      setSessions(next);
      loadSnapshot(match.snapshot);
      activeSessionIdRef.current = match.id;
      setActiveSessionId(match.id);
      pushEntry('system', `switched to ${match.title}`);
      return true;
    },
    [loadSnapshot, pushEntry],
  );

  /** Move to the next (+1) or previous (-1) tab, wrapping around. */
  const nextSession = useCallback(
    (delta = 1) => {
      const list = sessionsRef.current;
      if (list.length <= 1) {
        pushEntry('system', 'Only one session is open — press ctrl+t or type /session new to open another.');
        return;
      }
      if (busyRef.current) {
        pushEntry('system', BUSY_SESSION_MESSAGE);
        return;
      }
      const index = Math.max(
        0,
        list.findIndex((session) => session.id === activeSessionIdRef.current),
      );
      const nextIndex = (index + delta + list.length) % list.length;
      if (nextIndex === index) return;
      switchSession(String(nextIndex + 1));
    },
    [pushEntry, switchSession],
  );

  /** Close a tab (the active one when no target is given). */
  const closeSession = useCallback(
    (target?: string) => {
      if (busyRef.current) {
        pushEntry('system', BUSY_SESSION_MESSAGE);
        return;
      }
      const list = sessionsRef.current;
      if (list.length <= 1) {
        pushEntry('system', 'The last session cannot be closed.');
        return;
      }
      let index: number;
      if (!target) {
        index = list.findIndex((session) => session.id === activeSessionIdRef.current);
      } else if (/^\d+$/.test(target)) {
        index = Number(target) - 1;
      } else {
        index = list.findIndex((session) => session.title.toLowerCase() === target.toLowerCase());
      }
      const closing = list[index];
      if (!closing) {
        pushEntry('error', `No session "${target ?? ''}".`);
        return;
      }
      const currentId = activeSessionIdRef.current;
      const snapshot = captureRef.current();
      const next = list
        .filter((_, position) => position !== index)
        .map((session) => (session.id === currentId ? {...session, snapshot} : session));
      sessionsRef.current = next;
      setSessions(next);
      if (closing.id === currentId) {
        const neighbor = next[Math.min(index, next.length - 1)];
        if (!neighbor) return;
        loadSnapshot(neighbor.snapshot);
        activeSessionIdRef.current = neighbor.id;
        setActiveSessionId(neighbor.id);
        pushEntry('system', `closed ${closing.title} — switched to ${neighbor.title}`);
      } else {
        pushEntry('system', `closed ${closing.title}`);
      }
    },
    [loadSnapshot, pushEntry],
  );

  /** Give the active tab a name of its own. */
  const renameSession = useCallback(
    (title: string) => {
      const clean = title.replace(/\s+/g, ' ').trim().slice(0, 40);
      if (!clean) return;
      const currentId = activeSessionIdRef.current;
      const next = sessionsRef.current.map((session) =>
        session.id === currentId ? {...session, title: clean} : session,
      );
      sessionsRef.current = next;
      setSessions(next);
      pushEntry('success', `session renamed to ${clean}`);
    },
    [pushEntry],
  );

  /** The first prompt of a fresh tab becomes its title in the tab strip. */
  const maybeTitleSession = useCallback((text: string) => {
    const currentId = activeSessionIdRef.current;
    const meta = sessionsRef.current.find((session) => session.id === currentId);
    if (!meta || meta.title !== `Session ${meta.id}`) return;
    const title = titleFromPrompt(text);
    if (!title) return;
    const next = sessionsRef.current.map((session) =>
      session.id === currentId ? {...session, title} : session,
    );
    sessionsRef.current = next;
    setSessions(next);
  }, []);

  /**
   * Remember one exchange in the active tab's conversation.
   *
   * Only the active tab is touched — another tab never sees these turns, so
   * every tab is a separate conversation for the model too.
   */
  const rememberTurn = useCallback((question: string, answer: string) => {
    const cleanAnswer = answer.trim();
    if (!cleanAnswer) return;
    const clip = (text: string) => (text.length > MAX_MEMORY_CHARS ? `${text.slice(0, MAX_MEMORY_CHARS)}…` : text);
    const next: ChatMessage[] = [
      ...conversationRef.current,
      {role: 'user' as const, content: clip(question)},
      {role: 'assistant' as const, content: clip(cleanAnswer)},
    ].slice(-MAX_MEMORY_MESSAGES);
    conversationRef.current = next;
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

  /**
   * The gate that asks the user which of several paths to take.
   *
   * It works exactly like the approval gate: the orchestrator waits until
   * the user has picked an option, and the answer goes back into the
   * Planner's conversation so it continues with that path.
   */
  const choiceGate = useMemo<ChoiceGate>(
    () => ({
      request: (request) =>
        new Promise<AgentOption | null>((resolve) => {
          choiceResolverRef.current = resolve;
          choiceRef.current = request;
          choiceIndexRef.current = 0;
          setChoiceIndex(0);
          setChoice(request);
        }),
    }),
    [],
  );

  /** Close the picker and hand the answer back to the pipeline. */
  const resolveChoice = useCallback((option: AgentOption | null) => {
    const resolver = choiceResolverRef.current;
    choiceResolverRef.current = null;
    choiceRef.current = null;
    setChoice(null);
    setChoiceIndex(0);
    resolver?.(option);
  }, []);

  /**
   * The gate that asks the user a question before the work starts.
   *
   * The Planner asks one question when a task is going to build something.
   * The answer is typed into the prompt card and goes back into the Planner's
   * conversation, so the plan is built around what the user really wanted.
   */
  const questionGate = useMemo<QuestionGate>(
    () => ({
      request: (request) =>
        new Promise<string | null>((resolve) => {
          questionResolverRef.current = resolve;
          questionRef.current = request;
          questionValueRef.current = '';
          setQuestionValue('');
          setQuestion(request);
        }),
    }),
    [],
  );

  /** Hand the answer (or the cancellation) back to the Planner. */
  const resolveQuestion = useCallback((answer: string | null) => {
    const resolver = questionResolverRef.current;
    questionResolverRef.current = null;
    questionRef.current = null;
    setQuestion(null);
    setQuestionValue('');
    resolver?.(answer);
  }, []);

  /**
   * The startup banner.
   *
   * It stays for a moment and then the normal interface takes over. A key
   * press skips it — nobody has to wait for a splash screen.
   */
  useEffect(() => {
    if (!booting) return;
    const timer = setTimeout(() => setBooting(false), BOOT_MS);
    return () => clearTimeout(timer);
  }, [booting]);

  /**
   * Ask the release feed once, in the background.
   *
   * The check runs beside the banner instead of in front of it. It never
   * throws, so a missing network simply leaves the hint off the welcome
   * screen. `alive` keeps a late answer from setting state after the app is
   * gone.
   */
  useEffect(() => {
    let alive = true;
    void checkForUpdate({current: VERSION}).then((status) => {
      if (alive && status?.available) setUpdateAvailable(status.latest);
    });
    return () => {
      alive = false;
    };
  }, []);

  /**
   * The blinking caret of the prompt.
   *
   * It is lit from the very first frame — the user asked for it to be there
   * from the start — and it blinks while the prompt waits for a task. The
   * timer only runs while the prompt is on the screen.
   */
  useEffect(() => {
    if (booting || mode !== 'main') return;
    const timer = setInterval(() => setCaretOn((value) => !value), CARET_BLINK_MS);
    return () => clearInterval(timer);
  }, [booting, mode]);

  /**
   * Ask the terminal to report the mouse wheel.
   *
   * Without this the wheel scrolls the terminal's own scrollback, which moves
   * the written lines up and out of the window instead of scrolling the
   * conversation — the "it scrolls the wrong way" bug. The report is turned
   * off again when the UI unmounts.
   */
  useEffect(() => {
    stdout.write(MOUSE_ON);
    return () => {
      stdout.write(MOUSE_OFF);
    };
  }, [stdout]);

  /**
   * Remember what an agent is doing right now.
   *
   * The pipeline strip shows this line while the pipeline runs, so the work
   * of the agents is visible without scrolling the transcript.
   */
  const setActivity = useCallback((agent: AgentName | '', text: string) => {
    const clean = text.replace(/\s+/g, ' ').trim();
    if (!clean || !agent) return;
    const short = clean.length > 140 ? `${clean.slice(0, 139)}…` : clean;
    setRows((current) =>
      current.map((row) => (row.name === agent ? {...row, activity: short} : row)),
    );
  }, []);

  const handleEvent = useCallback(
    (event: OrchestratorEvent) => {
      switch (event.type) {
        case 'phase': {
          setPhase(event.agent);
          activeAgentRef.current = event.agent;
          if (event.status === 'started') {
            phaseStart.current[event.agent] = Date.now();
            setRows((current) =>
              current.map((row) =>
                row.name === event.agent
                  ? {...row, status: 'active', detail: '', activity: 'thinking…', elapsedMs: 0}
                  : row,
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
          // A skipped stage must not steal the activity line: the last thing
          // that really happened is the Planner's answer.
          if (event.detail && event.status !== 'skipped') setActivity(event.agent, event.detail);
          if (event.status === 'completed') {
            pushEntry('success', `${event.agent} finished${event.detail ? `: ${event.detail.slice(0, 200)}` : ''}`);
          } else if (event.status === 'failed') {
            pushEntry('error', `${event.agent} failed: ${event.detail ?? 'unknown error'}`);
          } else if (event.status === 'skipped') {
            pushEntry('system', `${event.agent} skipped — ${event.detail ?? 'not needed for this request'}`);
          }
          break;
        }
        case 'message':
          pushEntry('agent', event.text, event.agent);
          if (event.agent !== 'system') setActivity(event.agent, event.text);
          break;
        case 'log':
          pushEntry('tool', event.text);
          setActivity(activeAgentRef.current, event.text);
          {
            const written = /^(Created|Updated) (.+) \((\d+) bytes\)$/.exec(event.text);
            if (written) {
              const absolute = written[2] ?? '';
              const relative = path.relative(workspacePath, absolute) || absolute;
              setFileChanges((current) => [
                ...current.filter((change) => change.path !== relative),
                {
                  path: relative,
                  bytes: Number(written[3] ?? 0),
                  status: written[1] === 'Created' ? 'created' : 'updated',
                },
              ]);
              // The language of the file is shown in the transcript, so the
              // user can see at a glance that the agents picked the right
              // stack for the file they touched.
              const language = languageForPath(absolute);
              if (language) {
                pushEntry('system', `${language.label} file: ${relative}`);
              }
            }
          }
          break;
        case 'approval':
          pushEntry('approval', `approval requested: ${event.request.title}`);
          setActivity(activeAgentRef.current, `waiting for approval: ${event.request.title}`);
          break;
        case 'approval-resolved':
          pushEntry(
            event.approved ? 'success' : 'approval',
            event.approved ? `approved: ${event.request.title}` : `denied: ${event.request.title}`,
          );
          break;
        case 'choice':
          pushEntry('system', `choose one — ${event.request.title}`);
          setActivity(activeAgentRef.current, `waiting for a choice: ${event.request.title}`);
          break;
        case 'choice-resolved':
          pushEntry(
            event.option ? 'success' : 'system',
            event.option
              ? `chose: ${event.option.label}`
              : 'no option was chosen — the run was cancelled',
          );
          break;
        case 'question':
          pushEntry('agent', `the planner asks: ${event.request.question}`, 'planner');
          setActivity(activeAgentRef.current, `waiting for an answer: ${event.request.question}`);
          break;
        case 'question-resolved':
          pushEntry(
            event.answer ? 'success' : 'system',
            event.answer ? `answer: ${event.answer}` : 'the question was not answered — the run was cancelled',
          );
          break;
        case 'repair':
          pushEntry('tool', `self-healing ${event.attempt}: ${event.detail}`);
          setActivity(event.agent, event.detail);
          break;
        case 'plan':
          setPlan(event.plan);
          break;
        case 'plan-file':
          setPlanPath(event.path);
          if (event.status === 'created') {
            pushEntry('tool', `plan file: ${event.path}`);
          }
          break;
        case 'done':
          pushEntry('success', event.summary);
          break;
        case 'error':
          pushEntry('error', event.message);
          break;
      }
    },
    [pushEntry, rows, setActivity, workspacePath],
  );

  const askModel = useCallback(
    async (question: string, contextText?: string): Promise<string> => {
      if (!apiIsConfigured(settingsRef.current)) {
        throw new Error('No API is configured. Type /api to add your key and choose the API.');
      }
      const messages: ChatMessage[] = [
        {
          role: 'system',
          content:
            'You are a concise coding assistant inside the Veronica Code terminal UI. Answer in plain text, without JSON and without tool calls.',
        },
        ...conversationRef.current.slice(-12).map((message) => ({...message})),
      ];
      if (contextText) {
        messages.push({role: 'user', content: `File content:\n${contextText}\n\nQuestion: ${question}`});
      } else {
        messages.push({role: 'user', content: question});
      }
      // A question should be answered quickly: one retry, a shorter fuse.
      const answer = await client.chat(messages, {maxTokens: 1600, timeoutMs: 60_000, retries: 1});
      rememberTurn(question, answer);
      return answer;
    },
    [client, rememberTurn],
  );

  /**
   * Add the language the user chose to the task.
   *
   * `/lang rust` does not change the model or the project: it tells the
   * agents which language this piece of work has to be written in.
   */
  const withLanguage = useCallback(
    (task: string): string => {
      const language = languageById(preferredLanguage);
      if (!language) return task;
      return `${task}\n\nLanguage requirement: write this work in ${language.label} — ${language.rule}.`;
    },
    [preferredLanguage],
  );

  const runPipeline = useCallback(
    async (task: string) => {
      if (!settings.baseUrl.trim() || (!settings.apiKey && !isLocalProvider(settings.provider))) {
        pushEntry('error', 'No API is configured. Type /api to add your key — the model is picked for you.');
        return;
      }
      setBusy(true);
      setPhase('planner');
      setScrollTop(null);
      setRows(initialRows());
      setFileChanges([]);
      setPlan(null);
      setPlanPath('');
      const controller = new AbortController();
      abortRef.current = controller;
      const orchestrator = new Orchestrator({
        client,
        workspace: workspacePath,
        gate,
        choiceGate,
        questionGate,
        emit: handleEvent,
        signal: controller.signal,
        history: conversationRef.current.slice(-12),
      });
      try {
        if (uiModeRef.current === 'plan') {
          await orchestrator.runStage('planner', withLanguage(task));
        } else {
          await orchestrator.run(withLanguage(task));
        }
        if (orchestrator.conversationReply) rememberTurn(task, orchestrator.conversationReply);
      } catch (error) {
        pushEntry('error', error instanceof Error ? error.message : String(error));
      } finally {
        const changes = [...orchestrator.changedFiles];
        setFileChanges(changes);
        for (const change of changes) {
          pushEntry(
            'result',
            `${change.status === 'created' ? 'created' : 'updated'} ${path.join(workspacePath, change.path)} (${change.bytes} bytes)`,
          );
        }
        setBusy(false);
        setPhase('');
        abortRef.current = null;
      }
    },
    [
      client,
      gate,
      handleEvent,
      pushEntry,
      questionGate,
      rememberTurn,
      settings.apiKey,
      settings.baseUrl,
      settings.provider,
      withLanguage,
      workspacePath,
    ],
  );

  const runStage = useCallback(
    async (agent: AgentName, task: string) => {
      if (!settings.baseUrl.trim() || (!settings.apiKey && !isLocalProvider(settings.provider))) {
        pushEntry('error', 'No API is configured. Type /api to add your key — the model is picked for you.');
        return;
      }
      setBusy(true);
      setPhase(agent);
      const controller = new AbortController();
      abortRef.current = controller;
      const orchestrator = new Orchestrator({
        client,
        workspace: workspacePath,
        gate,
        choiceGate,
        questionGate,
        emit: handleEvent,
        signal: controller.signal,
        history: conversationRef.current.slice(-12),
      });
      try {
        await orchestrator.runStage(agent, withLanguage(task));
        if (agent === 'planner' && orchestrator.conversationReply) {
          rememberTurn(task, orchestrator.conversationReply);
        }
      } catch (error) {
        pushEntry('error', error instanceof Error ? error.message : String(error));
      } finally {
        const changes = [...orchestrator.changedFiles];
        if (changes.length > 0) setFileChanges(changes);
        for (const change of changes) {
          pushEntry(
            'result',
            `${change.status === 'created' ? 'created' : 'updated'} ${path.join(workspacePath, change.path)} (${change.bytes} bytes)`,
          );
        }
        setBusy(false);
        setPhase('');
        abortRef.current = null;
      }
    },
    [
      client,
      gate,
      handleEvent,
      pushEntry,
      questionGate,
      rememberTurn,
      settings.apiKey,
      settings.baseUrl,
      settings.provider,
      withLanguage,
      workspacePath,
    ],
  );

  const listModels = useCallback(async (): Promise<ModelEntry[]> => {
    if (!apiIsConfigured(settingsRef.current)) {
      throw new Error('No API is configured. Type /api to add your key and choose the API.');
    }
    const list = await client.listModels();
    setModels(list);
    return list;
  }, [client]);

  const saveConfig = useCallback(
    (includeKey: boolean, allowedHosts?: string[]) => {
      // The ref is read instead of the state, so a change that was just made
      // by a skill is written to the file as well.
      const current = settingsRef.current;
      const hosts = allowedHosts ?? current.allowedHosts;
      try {
        saveStoredConfig({
          provider: current.provider,
          baseUrl: current.baseUrl,
          model: current.model,
          ...(includeKey && current.apiKey ? {apiKey: current.apiKey} : {}),
          apiStyle: current.apiStyle,
          authStyle: current.authStyle,
          ...(hosts.length > 0 ? {allowedHosts: hosts} : {}),
        });
      } catch (error) {
        pushEntry('error', `could not save the settings: ${error instanceof Error ? error.message : String(error)}`);
      }
    },
    [pushEntry],
  );

  /**
   * Open the model picker.
   *
   * The catalogue of the API is fetched when it is not known yet. The user
   * can then search inside it and pick the model that should be used.
   */
  const openModelPicker = useCallback(async () => {
    if (!apiIsConfigured(settingsRef.current)) {
      pushEntry('error', 'No API is configured. Type /api to add your key — the models are fetched for you.');
      return;
    }
    setModelQuery('');
    setModelCursor(0);
    setModelIndex(0);
    setModelError('');
    setModelLoading(true);
    setMode('models');
    if (modelsRef.current.length > 0) {
      setModelLoading(false);
      return;
    }
    try {
      const list = await client.listModels();
      setModels(list);
      modelsRef.current = list;
    } catch (error) {
      const code = (error as {code?: string}).code;
      setModelError(
        code === 'no-catalogue'
          ? 'This endpoint does not publish a model catalogue — press esc to go back.'
          : `Could not fetch the model list: ${error instanceof Error ? error.message : String(error)}`,
      );
    } finally {
      setModelLoading(false);
    }
  }, [client]);

  /**
   * The blocks of the sidebar that can be opened.
   *
   * The server block only exists while a preview is running, so the list is
   * built on the spot.
   */
  const sidebarItems = useCallback((): SidebarItem[] => {
    const items: SidebarItem[] = [];
    const preview = previewState();
    if (preview && (preview.url || preview.command)) items.push('server');
    items.push('provider');
    items.push('model');
    return items;
  }, []);

  /**
   * Switch the API from the provider picker.
   *
   * The settings are written to disk right away and the model of the old API
   * is dropped — a model id belongs to the API that published it. The model
   * list of the new API is fetched right after (the catalogue effect).
   *
   * When the endpoint stays the same — the user only comes back to add the key
   * again — the model is kept: the user chose it, and a model id belongs to
   * the API that published it, not to the moment the API was picked.
   */
  const applyProvider = useCallback(
    (entry: ProviderEntry) => {
      const current = settingsRef.current;
      let next: typeof current;
      let label: string;

      if (entry.id === 'custom' && !entry.custom) {
        pushEntry(
          'system',
          'Custom API needs an endpoint. Type the URL in the provider search, or use /provider custom <url>.',
        );
        return;
      }

      if (entry.custom) {
        const url = entry.baseUrl.trim();
        label = url;
        next = {
          ...current,
          provider: 'custom',
          baseUrl: url,
          apiStyle: detectApiStyle(url),
          model: '',
        };
      } else {
        const preset = PROVIDER_DEFAULTS[entry.id as ProviderId];
        if (!preset) {
          pushEntry('error', `Unknown provider "${entry.id}".`);
          return;
        }
        label = preset.label;
        next = {
          ...current,
          provider: preset.id,
          baseUrl: preset.baseUrl,
          model: preset.model,
          apiStyle: preset.style,
          authStyle: preset.auth,
        };
      }

      // The model the user chose survives a re-run of the same endpoint.
      next = {...next, model: modelAfterSwitch(current, next)};

      settingsRef.current = next;
      setSettings(next);
      try {
        saveStoredConfig({
          provider: next.provider,
          baseUrl: next.baseUrl,
          model: next.model,
          ...(next.apiKey ? {apiKey: next.apiKey} : {}),
          apiStyle: next.apiStyle,
          authStyle: next.authStyle,
          ...(next.allowedHosts.length > 0 ? {allowedHosts: next.allowedHosts} : {}),
        });
      } catch (error) {
        pushEntry('error', `could not save the provider: ${error instanceof Error ? error.message : String(error)}`);
      }
      setMode('main');
      setSidebarFocus(false);
      pushEntry('success', `API set to ${label} — fetching its model list…`);
      const trust = validateEndpoint(next.baseUrl, next.allowedHosts);
      if (!trust.ok && trust.reason) {
        pushEntry('system', `${trust.reason} — acknowledge the host once with /allowhost ${trust.host ?? 'the-host'}.`);
      }
    },
    [pushEntry],
  );

  /** Use a model and remember it for the next session. */
  const selectModel = useCallback(
    (model: ModelEntry) => {
      const next = {...settingsRef.current, model: model.id};
      settingsRef.current = next;
      setSettings(next);
      try {
        saveStoredConfig({
          provider: next.provider,
          baseUrl: next.baseUrl,
          model: next.model,
          ...(next.apiKey ? {apiKey: next.apiKey} : {}),
          apiStyle: next.apiStyle,
          authStyle: next.authStyle,
          ...(next.allowedHosts.length > 0 ? {allowedHosts: next.allowedHosts} : {}),
        });
      } catch (error) {
        pushEntry('error', `could not save the model: ${error instanceof Error ? error.message : String(error)}`);
      }
      pushEntry('success', `model set to ${model.id}`);
      setMode('main');
    },
    [pushEntry],
  );

  /**
   * Store the API key and — when the user asked for it — pick a model for
   * them, so the tool is ready to work right after the key is pasted.
   */
  const applyApiKey = useCallback(
    async (value: string, autoModel: boolean, detect: boolean) => {
      const current = settingsRef.current;

      // A key says which API issued it: NVIDIA writes `nvapi-`, OpenRouter
      // writes `sk-or-v1-`. The prefix is read here, on this machine, so the
      // app points itself at the right API instead of keeping the old one —
      // that is what makes the models of the API show up, and the header name
      // match. A key that does not say (a shared `sk-…`) is not guessed: it is
      // verified against the endpoint that is already in use, or the user is
      // asked which API it belongs to when no endpoint exists yet.
      let next = {...current, apiKey: value};
      let namedRoute: ProviderRoute | null = null;
      if (detect) {
        namedRoute = routeForKey(value);
        if (namedRoute && (namedRoute.id !== current.provider || !current.baseUrl.trim())) {
          next = {
            ...next,
            provider: namedRoute.id as ProviderId,
            baseUrl: namedRoute.baseUrl,
            model: '',
            apiStyle: namedRoute.apiStyle,
            authStyle: namedRoute.authStyle,
          };
          pushEntry('success', `This key belongs to ${namedRoute.label} — the app switched to it.`);
        } else if (!namedRoute && current.baseUrl.trim()) {
          pushEntry(
            'system',
            `This key does not name its API — the app will verify it against ${providerDisplayName(current.provider, current.baseUrl)}.`,
          );
        }
      }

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
      if (!next.baseUrl.trim()) {
        // The key is kept, but there is no endpoint to send it to. Let the
        // user pick the API it belongs to; choosing one fetches its models
        // with the key that is already stored.
        pushEntry(
          'system',
          'Choose the API this key belongs to — the key is kept and its model list is fetched next.',
        );
        setProviderQuery('');
        setProviderCursor(0);
        setProviderIndex(0);
        setMode('providers');
        return;
      }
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
        modelsRef.current = models;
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
        pushEntry('success', `Model chosen for you: ${picked}.`);
        pushEntry(
          'system',
          `${models.length} model(s) available — press esc to keep this one, or pick another below.`,
        );
        void openModelPicker();
      } catch (error) {
        const code = (error as {code?: string}).code;
        const status = (error as {status?: number}).status;
        const name = providerDisplayName(next.provider, next.baseUrl);
        // The models of the old API must not stay on the screen: they belong
        // to an API the user just left.
        setModels([]);
        modelsRef.current = [];
        if (status === 401 || status === 403) {
          pushEntry('error', `${name} did not accept this key.`);
          pushEntry('system', 'Pick the API this key belongs to — ctrl+g opens the provider list.');
          setMode('providers');
          return;
        }
        pushEntry(
          'error',
          code === 'no-catalogue'
            ? 'This endpoint does not publish a model list — set one with /model <id>.'
            : `Could not fetch the model list: ${error instanceof Error ? error.message : String(error)}`,
        );
      }
    },
    [pushEntry, openModelPicker],
  );

  /**
   * The model catalogue belongs to the API.
   *
   * When the user points Veronica Code at another endpoint, the old model
   * list is stale: it belongs to the API that was used before. The list is
   * therefore dropped and fetched again from the new endpoint — this is what
   * makes "switch to another API" show that API's models instead of the ones
   * of the previous provider.
   *
   * The catalogue is also read on a cold start, but quietly: the wordmark and
   * the credit line stay on the screen, the model the user saved is kept, and
   * the note under the model — what the provider publishes about it — is ready
   * before the first task.
   */
  const catalogueKey = `${settings.baseUrl}|${settings.apiStyle}|${settings.authStyle}|${settings.provider}`;
  const catalogueKeyRef = useRef(catalogueKey);
  const firstCatalogueRunRef = useRef(true);

  useEffect(() => {
    const changed = catalogueKeyRef.current !== catalogueKey;
    const first = firstCatalogueRunRef.current;
    catalogueKeyRef.current = catalogueKey;
    firstCatalogueRunRef.current = false;
    if (!changed && !first) return;

    // The models of the old API are of no use to the new one.
    if (changed) {
      setModels([]);
      modelsRef.current = [];
      setModelQuery('');
      setModelCursor(0);
      setModelIndex(0);
      setModelError('');
    }

    const name = providerDisplayName(settings.provider, settings.baseUrl);
    if (changed) pushEntry('system', `API changed to ${name} — fetching its model list…`);

    // Without an API there is nothing to fetch — and nothing to complain
    // about. A fresh install is deliberately quiet: no provider is contacted
    // until `/api` has stored a key. After a switch, though, the key prompt
    // opens for the API the user just chose.
    if (!apiIsConfigured(settingsRef.current)) {
      if (changed && settingsRef.current.baseUrl.trim() && !keyPromptRef.current.active) {
        pushEntry('system', `Paste the ${name} key to load its models.`);
        setKeyPrompt((current) => ({...current, active: true, autoModel: true, detect: false}));
      }
      return;
    }

    let cancelled = false;
    const fetchCatalogue = async () => {
      try {
        const list = await client.listModels();
        if (cancelled) return;
        setModels(list);
        modelsRef.current = list;
        // On a cold start the transcript is still empty, so the wordmark stays
        // on the screen — the catalogue is read quietly.
        if (changed) pushEntry('success', `${list.length} model(s) available at ${name}.`);
        const picked = pickDefaultModel(list, {provider: settings.provider, current: settings.model});
        // The model the user saved is kept; only a changed API replaces it,
        // because a model id belongs to the API that published it.
        if (changed && picked && picked !== settings.model) {
          const next = {...settingsRef.current, model: picked};
          settingsRef.current = next;
          setSettings(next);
          saveConfig(true);
          pushEntry('system', `model set to ${picked}`);
        }
      } catch (error) {
        if (cancelled) return;
        const code = (error as {code?: string}).code;
        const status = (error as {status?: number}).status;
        // The models of the old API must not stay on the screen: they belong
        // to an API the user just left.
        setModels([]);
        modelsRef.current = [];
        if (status === 401 || status === 403) {
          if (changed) {
            // The API was just chosen, so its own key is what is missing.
            pushEntry('error', `${name} did not accept the stored key.`);
            pushEntry('system', `Paste the ${name} key — it is masked and never printed.`);
            setKeyPrompt((current) => ({...current, active: true, autoModel: true, detect: false}));
          } else {
            pushEntry('error', `${name} did not accept the stored key.`);
            pushEntry('system', `Paste the ${name} key with /api, or pick the API with ctrl+g.`);
          }
          return;
        }
        // A failed cold-start read is not worth a line on the screen.
        if (!changed) return;
        pushEntry(
          'system',
          code === 'no-catalogue'
            ? `${name} does not publish a model list — set one with /model <id>.`
            : `The model list of ${name} could not be read: ${error instanceof Error ? error.message : String(error)}`,
        );
      }
    };
    void fetchCatalogue();
    return () => {
      cancelled = true;
    };
  }, [catalogueKey, client, pushEntry, saveConfig, settings.model, settings.provider]);

  /** Re-read the skills the user wrote or installed. */
  const refreshUserSkills = useCallback(() => {
    setUserSkills(loadUserSkills(workspacePath));
  }, [workspacePath]);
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
      const resolution = resolveWorkspacePath(workspacePath, relative);
      if (!resolution.ok || !resolution.absolute) {
        return {ok: false, reason: resolution.reason ?? 'the path could not be resolved'};
      }
      const result = readTextFile(resolution.absolute, 200_000);
      if (!result.ok || result.content === undefined) {
        return {ok: false, reason: result.reason ?? 'the file could not be read'};
      }
      return {ok: true, text: result.content};
    },
    [workspacePath],
  );

  const listWorkspaceDir = useCallback(
    (relative: string) => {
      const result = listWorkspace(workspacePath, relative);
      return {
        ok: result.ok,
        entries: result.entries,
        reason: result.reason,
      };
    },
    [workspacePath],
  );

  /**
   * Write a file into the workspace.
   *
   * The skill does not write anything by itself: the user sees the path and
   * a preview and has to approve it, exactly like the agents do.
   */
  const writeWorkspaceFile = useCallback(
    async (
      relative: string,
      content: string,
      options?: {title?: string; detail?: string},
    ): Promise<{ok: boolean; reason?: string}> => {
      const resolution = resolveWorkspacePath(workspacePath, relative);
      if (!resolution.ok || !resolution.absolute) {
        return {ok: false, reason: resolution.reason ?? 'the path could not be resolved'};
      }
      const request: ApprovalRequest = {
        id: `skill-write-${Date.now()}`,
        kind: 'file',
        title: options?.title ?? 'Write a file',
        detail: options?.detail ?? `The skill wants to write ${resolution.relative}.`,
        path: resolution.absolute,
        preview: content.split(/\r?\n/).slice(0, 12),
      };
      // A skill that writes into a new folder creates that folder too. The
      // approval has to name it, exactly like the agents' approval does.
      const newFolder = folderToCreate(workspacePath, resolution.absolute);
      if (newFolder) {
        request.detail = `${request.detail} This will also create the folder "${newFolder}".`;
      }
      const approved = await gate.request(request);
      if (!approved) return {ok: false, reason: 'the write was declined'};
      const result = writeTextFileAtomic(resolution.absolute, content);
      if (!result.ok) return {ok: false, reason: result.reason ?? 'the file was not written'};
      pushEntry('success', `wrote ${resolution.relative} (${result.bytes ?? content.length} bytes)`);
      return {ok: true};
    },
    [gate, pushEntry, workspacePath],
  );

  /** Translate a text with the configured model (used by the README translator). */
  const translate = useCallback(
    async (text: string, languageName: string): Promise<string> => {
      return client.chat(
        [
          {role: 'system', content: translationPrompt(languageName)},
          {role: 'user', content: text},
        ],
        {maxTokens: 8000, timeoutMs: 120_000, retries: 1},
      );
    },
    [client],
  );

  const skillContext = useMemo<SkillContext>(
    () => ({
      workspace: workspacePath,
      settings,
      models,
      history,
      mode: uiMode,
      client,
      gate,
      version: VERSION,
      transcriptChars: () => entries.reduce((total, entry) => total + entry.text.length, 0),
      emit: pushEntry,
      setSettings: (patch) => {
        // The ref is updated right away, so a skill can save the new value
        // (and the model list can be refreshed) without waiting for the next
        // render. React would call the updater later, which would write the
        // old values to the config file.
        const next = {...settingsRef.current, ...patch};
        settingsRef.current = next;
        setSettings(next);
      },
      setMode: setUiMode,
      openPalette: () => {
        setInput('/');
        setCursor(1);
        setPaletteIndex(0);
      },
      requestKey: (options) => {
        setKeyPrompt({
          active: true,
          value: '',
          autoModel: Boolean(options?.autoModel),
          detect: Boolean(options?.detect),
        });
      },
      openSetup: () => setMode('setup'),
      openModelPicker: () => {
        void openModelPicker();
      },
      refreshUserSkills,
      setWorkspace: (next) => {
        setWorkspacePath(next);
        setFileChanges([]);
        pushEntry('success', `workspace: ${next}`);
      },
      clear: () => {
        setEntries([]);
        conversationRef.current = [];
      },
      exit: () => exitApp(),
      sessions: () =>
        sessionsRef.current.map((session) => ({
          id: session.id,
          title: session.title,
          active: session.id === activeSessionIdRef.current,
        })),
      newSession,
      switchSession,
      nextSession,
      closeSession,
      renameSession,
      listModels,
      runPipeline,
      runStage,
      ask: askModel,
      translate,
      preferredLanguage,
      setPreferredLanguage,
      writeWorkspaceFile,
      saveConfig,
      readWorkspaceFile,
      listWorkspaceDir,
    }),
    [
      askModel,
      client,
      closeSession,
      entries,
      exitApp,
      gate,
      history,
      listModels,
      listWorkspaceDir,
      models,
      newSession,
      nextSession,
      openModelPicker,
      preferredLanguage,
      pushEntry,
      readWorkspaceFile,
      refreshUserSkills,
      renameSession,
      runPipeline,
      runStage,
      saveConfig,
      settings,
      switchSession,
      translate,
      uiMode,
      workspacePath,
      writeWorkspaceFile,
    ],
  );

  const runSkill = useCallback(
    async (text: string): Promise<void> => {
      const [name = '', ...rest] = text.slice(1).trim().split(/\s+/);
      const argument = rest.join(' ').trim();
      if (!name) {
        // "/" on its own is not a mistake — it is the way the palette is
        // opened. It must never end up as "unknown command".
        setInput('/');
        setCursor(1);
        setPaletteIndex(0);
        return;
      }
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
      setScrollTop(null);
      inputRef.current = '';
      cursorRef.current = 0;
      historyIndexRef.current = -1;
      scrollTopRef.current = null;
      if (text.startsWith('/')) {
        void runSkill(text);
        return;
      }
      maybeTitleSession(text);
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
    [askModel, input, maybeTitleSession, pushEntry, runPipeline, runSkill],
  );

  submitRef.current = submit;

  /**
   * Move the scroll window of the transcript.
   *
   * A negative number moves towards the older lines (the wheel up), a
   * positive one towards the newer lines. The window is anchored to a line
   * index, so lines that arrive while the user reads do not move the text
   * under the cursor.
   */
  const scrollBy = useCallback((delta: number) => {
    const max = maxTopRef.current;
    setScrollTop((current) => {
      const base = current === null ? max : current;
      const next = Math.max(0, Math.min(max, base + delta));
      // Reaching the newest line means the view follows the conversation
      // again, so the next message scrolls into view by itself.
      return next >= max ? null : next;
    });
  }, []);

  const handleKey = useCallback(
    (typed: string, key: Key) => {
      // The mouse is not text. The wheel scrolls the conversation inside the
      // application, so the written lines stay where they are instead of
      // sliding up out of the window with the terminal's own scrollback.
      //
      // Three encodings are in the wild — SGR, X10 (macOS Terminal.app) and
      // urxvt — and a sequence may arrive in two pieces. The parser handles
      // all of them, so the wheel works in every terminal and the raw bytes
      // never end up in the prompt box.
      const mouse = parseMouseChunk(typed, mouseBufferRef.current);
      mouseBufferRef.current = mouse.pending;
      if (mouse.wheel) scrollBy(mouse.wheel === 'up' ? -3 : 3);
      if (mouse.text !== typed) {
        if (!mouse.text) return;
        typed = mouse.text;
      }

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

      // The option picker owns the keyboard while it is open: the pipeline is
      // waiting for the answer, and the first option is pre-selected.
      if (choiceRef.current) {
        const request = choiceRef.current;
        const count = request.options.length;
        if (key.ctrl && typed === 'c') {
          resolveChoice(null);
          abortRef.current?.abort();
          pushEntry('system', 'Cancelling the current run…');
          return;
        }
        if (key.escape) {
          resolveChoice(null);
          return;
        }
        if (key.return) {
          resolveChoice(request.options[choiceIndexRef.current] ?? null);
          return;
        }
        if (key.upArrow || key.downArrow) {
          const delta = key.upArrow ? -1 : 1;
          const next = (choiceIndexRef.current + delta + count) % count;
          choiceIndexRef.current = next;
          setChoiceIndex(next);
          return;
        }
        if (typed && /^[1-9]$/.test(typed)) {
          const index = Number.parseInt(typed, 10) - 1;
          if (index < count) {
            choiceIndexRef.current = index;
            setChoiceIndex(index);
            resolveChoice(request.options[index] ?? null);
          }
          return;
        }
        return;
      }

      // The Planner asked a question: the answer is typed into the prompt
      // card, so the prompt owns the keyboard until the answer is sent.
      if (questionRef.current) {
        if (key.ctrl && typed === 'c') {
          resolveQuestion(null);
          abortRef.current?.abort();
          pushEntry('system', 'Cancelling the current run…');
          return;
        }
        if (key.escape) {
          resolveQuestion(null);
          pushEntry('system', 'The question was cancelled.');
          return;
        }
        if (key.return) {
          const value = questionValueRef.current.trim();
          resolveQuestion(value || null);
          return;
        }
        if (key.backspace || key.delete) {
          setQuestionValue((current) => current.slice(0, -1));
          return;
        }
        if (typed && !key.ctrl && !key.meta) {
          const cleaned = stripMouseEvents(typed).replace(/[\x00-\x1f\x7f]/g, '');
          if (cleaned) setQuestionValue((current) => current + cleaned);
        }
        return;
      }

      // The sidebar owns the keyboard while it is focused: the provider and
      // the model can be changed without knowing a command.
      if (sidebarFocusRef.current) {
        const items = sidebarItems();
        if (key.escape || (key.ctrl && typed === 'g')) {
          setSidebarFocus(false);
          return;
        }
        if (key.upArrow || key.downArrow) {
          const delta = key.upArrow ? -1 : 1;
          const current = Math.max(0, items.indexOf(sidebarItemRef.current));
          const next = items[(current + delta + items.length) % items.length] ?? 'provider';
          sidebarItemRef.current = next;
          setSidebarItem(next);
          return;
        }
        if (key.return) {
          const item = sidebarItemRef.current;
          if (item === 'provider') {
            setProviderQuery('');
            setProviderCursor(0);
            setProviderIndex(0);
            setMode('providers');
            return;
          }
          if (item === 'model') {
            void openModelPicker();
            return;
          }
          stopPreview();
          pushEntry('system', 'The local preview was stopped.');
          return;
        }
        return;
      }

      // The masked API key prompt owns the keyboard while it is open.
      if (keyPromptRef.current.active) {
        if (key.ctrl && typed === 'c') {
          setKeyPrompt({active: false, value: '', autoModel: false, detect: false});
          return;
        }
        if (key.ctrl && typed === 'g') {
          // The API is chosen while the key is being typed: the key is kept,
          // so nothing the user typed is lost. The explicit choice wins over
          // the key prefix, so the new API is the one the key is stored for.
          setKeyPrompt((current) => ({...current, detect: false}));
          setProviderQuery('');
          setProviderCursor(0);
          setProviderIndex(0);
          setMode('providers');
          return;
        }
        if (key.escape) {
          setKeyPrompt({active: false, value: '', autoModel: false, detect: false});
          pushEntry('system', 'API key entry cancelled.');
          return;
        }
        if (key.return) {
          const value = keyPromptRef.current.value.trim();
          const autoModel = keyPromptRef.current.autoModel;
          const detect = keyPromptRef.current.detect;
          setKeyPrompt({active: false, value: '', autoModel: false, detect: false});
          if (!value) {
            pushEntry('error', 'No key entered.');
            return;
          }
          void applyApiKey(value, autoModel, detect);
          return;
        }
        if (key.backspace || key.delete) {
          setKeyPrompt((current) => ({...current, value: current.value.slice(0, -1)}));
          return;
        }
        if (typed && !key.ctrl && !key.meta) {
          const cleaned = stripMouseEvents(typed).replace(/[\x00-\x1f\x7f]/g, '');
          if (cleaned) setKeyPrompt((current) => ({...current, value: current.value + cleaned}));
        }
        return;
      }

      if (key.ctrl && typed === 'c') {
        if (busyRef.current) {
          abortRef.current?.abort();
          pushEntry('system', 'Cancelling the current run…');
        } else {
          exitApp();
        }
        return;
      }
      if (key.ctrl && typed === 'p') {
        setInput('/');
        setCursor(1);
        setPaletteIndex(0);
        return;
      }
      if (key.ctrl && typed === 'g') {
        // The sidebar becomes a small control panel: the provider, the model
        // and the local server can be reached with the arrow keys.
        setSidebarFocus(true);
        pushEntry('system', 'Sidebar focused — ↑↓ move · enter open · esc back.');
        return;
      }
      if (key.ctrl && typed === 't') {
        // A new tab: its own transcript, plan and AI conversation.
        newSession();
        return;
      }
      if (key.ctrl && typed === 'n') {
        nextSession(1);
        return;
      }
      if (key.meta && /^[1-9]$/.test(typed)) {
        // alt+1…9 jumps straight to that tab.
        switchSession(typed);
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
        scrollBy(-10);
        return;
      }
      if (key.pageDown) {
        scrollBy(10);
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
        // With an empty prompt the arrows scroll the conversation, so the user
        // can read back what was written without leaving the input box.
        if (inputRef.current.length === 0 && maxTopRef.current > 0) {
          scrollBy(key.upArrow ? -3 : 3);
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
        const cleaned = stripMouseEvents(typed).replace(/[\x00-\x1f\x7f]/g, '');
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
    [
      applyApiKey,
      decide,
      exitApp,
      newSession,
      nextSession,
      openModelPicker,
      pushEntry,
      resolveChoice,
      resolveQuestion,
      scrollBy,
      sidebarItems,
      switchSession,
    ],
  );

  useInput(handleKey, {isActive: mode === 'main' && !booting});

  /**
   * The keyboard of the model picker.
   *
   * It is a second handler instead of a branch of the main one, so the prompt
   * can never receive a key while the picker is open.
   */
  const handleModelKey = useCallback(
    (typed: string, key: Key) => {
      if (key.ctrl && typed === 'c') {
        exitApp();
        return;
      }
      if (key.escape) {
        setMode('main');
        return;
      }
      if (key.return) {
        const list = filterModels(modelsRef.current, modelQueryRef.current);
        const model = list[modelIndexRef.current] ?? list[0];
        if (!model) {
          pushEntry('error', 'No model matches the search.');
          return;
        }
        selectModel(model);
        return;
      }
      if (key.upArrow || key.downArrow) {
        const list = filterModels(modelsRef.current, modelQueryRef.current);
        if (list.length === 0) return;
        const delta = key.upArrow ? -1 : 1;
        const next = (modelIndexRef.current + delta + list.length) % list.length;
        modelIndexRef.current = next;
        setModelIndex(next);
        return;
      }
      if (key.leftArrow) {
        setModelCursor((value) => Math.max(0, value - 1));
        return;
      }
      if (key.rightArrow) {
        setModelCursor((value) => Math.min(modelQueryRef.current.length, value + 1));
        return;
      }
      if (key.backspace || key.delete) {
        const current = modelQueryRef.current;
        const position = Math.min(modelCursorRef.current, current.length);
        const next = current.slice(0, Math.max(0, position - 1)) + current.slice(position);
        setModelQuery(next);
        setModelCursor(Math.max(0, position - 1));
        setModelIndex(0);
        return;
      }
      if (typed && !key.ctrl && !key.meta) {
        const cleaned = typed.replace(/[\x00-\x1f\x7f]/g, '');
        if (!cleaned) return;
        const next = modelQueryRef.current + cleaned;
        setModelQuery(next);
        setModelCursor(next.length);
        setModelIndex(0);
      }
    },
    [exitApp, pushEntry, selectModel],
  );

  useInput(handleModelKey, {isActive: mode === 'models'});

  /**
   * The keyboard of the provider picker.
   *
   * It works like the model picker: type to search, move with the arrow keys,
   * press enter to switch. A full URL switches to that endpoint, so every API
   * can be used from the sidebar.
   */
  const handleProviderKey = useCallback(
    (typed: string, key: Key) => {
      if (key.ctrl && typed === 'c') {
        exitApp();
        return;
      }
      if (key.escape) {
        setMode('main');
        return;
      }
      const list = filterProviders(providerEntries(), providerQueryRef.current);
      if (key.return) {
        const entry = list[providerIndexRef.current] ?? list[0];
        if (!entry) {
          pushEntry('error', 'No provider matches the search.');
          return;
        }
        applyProvider(entry);
        return;
      }
      if (key.upArrow || key.downArrow) {
        if (list.length === 0) return;
        const delta = key.upArrow ? -1 : 1;
        const next = (providerIndexRef.current + delta + list.length) % list.length;
        providerIndexRef.current = next;
        setProviderIndex(next);
        return;
      }
      if (key.leftArrow) {
        setProviderCursor((value) => Math.max(0, value - 1));
        return;
      }
      if (key.rightArrow) {
        setProviderCursor((value) => Math.min(providerQueryRef.current.length, value + 1));
        return;
      }
      if (key.backspace || key.delete) {
        const current = providerQueryRef.current;
        const position = Math.min(providerCursorRef.current, current.length);
        const next = current.slice(0, Math.max(0, position - 1)) + current.slice(position);
        setProviderQuery(next);
        setProviderCursor(Math.max(0, position - 1));
        setProviderIndex(0);
        return;
      }
      if (typed && !key.ctrl && !key.meta) {
        const cleaned = typed.replace(/[\x00-\x1f\x7f]/g, '');
        if (!cleaned) return;
        const next = providerQueryRef.current + cleaned;
        setProviderQuery(next);
        setProviderCursor(next.length);
        setProviderIndex(0);
      }
    },
    [applyProvider, exitApp, pushEntry],
  );

  useInput(handleProviderKey, {isActive: mode === 'providers'});

  /**
   * The startup banner owns the keyboard for a moment: any key skips it.
   */
  useInput(
    (typed, key) => {
      if (key.ctrl && typed === 'c') {
        exitApp();
        return;
      }
      setBooting(false);
    },
    {isActive: booting},
  );

  if (booting) {
    return (
      <BootScreen
        version={VERSION}
        width={terminalColumns}
        height={terminalRows}
        status={apiIsConfigured(settings) ? `${providerDisplayName(settings.provider, settings.baseUrl)} · ${settings.model}` : 'no API yet — type /api'}
      />
    );
  }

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
  const paletteOpen =
    mode === 'main' && input.startsWith('/') && !pending && !keyPrompt.active && !sidebarFocus;
  const pickerOpen = mode === 'models';
  const providerPickerOpen = mode === 'providers';
  // The real name of the API, not the wire format. A fresh install has no
  // API, so the interface says so instead of naming the old default.
  const apiReady = apiIsConfigured(settings);
  const providerName = apiReady
    ? providerDisplayName(settings.provider, settings.baseUrl)
    : 'no API yet';
  const modelName = apiReady ? settings.model : 'type /api';
  const keyTargetName = settings.baseUrl.trim()
    ? `the ${providerDisplayName(settings.provider, settings.baseUrl)}`
    : 'your API';
  // The command column is measured from the whole registry, so the palette
  // keeps its shape while the user types.
  const paletteNameWidth = Math.min(
    18,
    Math.max(8, ...allSkills().map((skill) => skill.name.length + 2)),
  );

  // Work out how many rows every part of the screen gets before anything is
  // rendered, so the total always fits the terminal. This is also what keeps
  // the input and the approval dialog visible when the window is resized or
  // minimised: there is no band that can grow past the terminal.
  const previewRows = approvalPreviewRows(terminalRows);
  const modalRows = pending ? approvalModalRows(pending, previewRows) : 0;
  // The option picker gets as many rows as it needs for the options that fit
  // on the screen; the layout then cuts it to what is really left.
  const choiceMaxVisible = Math.max(
    1,
    Math.min(choice?.options.length ?? 1, Math.floor((terminalRows - 10) / 2)),
  );
  const choiceRowsWanted = choice ? optionPickerRows(choice, choiceMaxVisible) : 0;
  const layout = computeLayout({
    rows: terminalRows,
    columns: terminalColumns,
    paletteOpen,
    pickerOpen,
    providerPickerOpen,
    questionOpen: Boolean(question),
    choiceOpen: Boolean(choice),
    choiceRows: choiceRowsWanted,
    approvalRows: modalRows,
    paletteMax: 12,
    pickerMax: MODEL_PICKER_ROWS,
  });
  const paletteVisible = layout.paletteVisible;
  const pickerVisible = layout.pickerVisible;
  const providerVisible = layout.providerPickerVisible;
  /**
   * The welcome box.
   *
   * It is the first screen and nothing else: it goes away the moment the
   * conversation has something in it, the Planner asks something or the app
   * asks for a key — from then on the screen belongs to the answer.
   */
  const showSplash =
    entries.length === 0 && !question && !keyPrompt.active && mode === 'main';
  // The sidebar shares the transcript band, and the welcome box needs every
  // column it can get for the three columns — so it gives the width up while
  // the box is on the screen.
  const showSidebar = layout.sidebar && !showSplash;
  const outputHeight = layout.transcriptRows;
  const transcriptWidth = Math.max(20, terminalColumns - (showSidebar ? SIDEBAR_WIDTH : 0));

  // The scroll window of the transcript.
  //
  // The window is anchored to the index of the first visible line, so lines
  // that arrive while the user reads do not move the text under the cursor.
  // `maxTop` is the "follow" position: the newest lines that still fit.
  const transcriptLines = flattenEntries(entries);
  const usable = usableWidth(transcriptWidth);
  const maxTop = bottomStartIndex(transcriptLines, usable, outputHeight);
  maxTopRef.current = maxTop;
  const top = scrollTop === null ? maxTop : Math.min(scrollTop, maxTop);
  const scrolled = top < maxTop;

  const modeLabel = MODES.find((entry) => entry.id === uiMode);
  const lastTask = [...entries].reverse().find((entry) => entry.kind === 'user')?.text ?? '';
  const filteredModels = filterModels(models, modelQuery);
  // What the provider publishes about the model in use — nothing when it
  // publishes nothing.
  const modelNote = apiReady ? modelDetail(models, settings.model) : '';

  return (
    <Box flexDirection="column" width={terminalColumns} height={terminalRows} overflow="hidden">
      {layout.tabsRows > 0 ? (
        <Box flexShrink={0} height={layout.tabsRows} overflow="hidden">
          <SessionTabs
            sessions={sessions.map((session) => ({id: session.id, title: session.title}))}
            activeId={activeSessionId}
            width={terminalColumns}
          />
        </Box>
      ) : null}
      {layout.topRows > 0 ? (
        <Box flexShrink={0} height={layout.topRows} overflow="hidden">
          <TopBar
            version={VERSION}
            mode={modeLabel?.label ?? uiMode}
            status={busy ? 'working' : 'idle'}
            phase={phase}
            workspace={workspacePath}
            providerName={providerName}
            model={modelName}
            width={terminalColumns}
            compact={layout.compactTop}
          />
        </Box>
      ) : null}
      {layout.pipelineRows > 0 ? (
        <Box flexShrink={0} height={layout.pipelineRows} overflow="hidden">
          <PipelineBar
            rows={rows}
            frame={frame}
            width={terminalColumns}
            compact={layout.compactPipeline}
          />
        </Box>
      ) : null}
      <Box flexDirection="row" flexGrow={1} height={outputHeight} overflow="hidden">
        <Box flexDirection="column" flexGrow={1} overflow="hidden">
          {showSplash ? (
            <Splash
              version={VERSION}
              width={transcriptWidth}
              height={outputHeight}
              api={apiReady ? providerName : ''}
              model={apiReady ? settings.model : ''}
              note={modelNote}
              mode={modeLabel?.label ?? uiMode}
              status="no API yet — type /api"
              workspace={workspacePath}
              updateAvailable={updateAvailable || undefined}
            />
          ) : (
            <OutputPane
              lines={transcriptLines}
              top={top}
              height={outputHeight}
              width={transcriptWidth}
              scrolled={scrolled}
            />
          )}
        </Box>
        {showSidebar ? (
          <Sidebar
            rows={rows}
            task={lastTask}
            mode={modeLabel?.label ?? uiMode}
            provider={providerName}
            model={modelName}
            modelNote={modelNote}
            endpoint={settings.baseUrl}
            transcriptChars={entries.reduce((total, entry) => total + entry.text.length, 0)}
            approvals={approvals}
            files={fileChanges}
            plan={plan}
            {...(planPath ? {planPath} : {})}
            preview={previewState()}
            height={outputHeight}
            focused={sidebarFocus}
            selected={sidebarItem}
          />
        ) : null}
      </Box>
      {paletteOpen && layout.paletteRows > 0 ? (
        <Box flexShrink={0} height={layout.paletteRows} overflow="hidden">
          <CommandPalette
            items={paletteItems}
            selected={Math.min(paletteIndex, Math.max(0, paletteItems.length - 1))}
            query={input.slice(1)}
            width={terminalColumns}
            maxVisible={paletteVisible}
            nameWidth={paletteNameWidth}
          />
        </Box>
      ) : null}
      {pickerOpen && layout.pickerRows > 0 ? (
        <Box flexShrink={0} height={layout.pickerRows} overflow="hidden">
          <ModelPicker
            models={models}
            query={modelQuery}
            cursor={modelCursor}
            selected={Math.min(modelIndex, Math.max(0, filteredModels.length - 1))}
            providerName={providerName}
            currentModel={settings.model}
            width={terminalColumns}
            maxVisible={pickerVisible}
            loading={modelLoading}
            error={modelError}
          />
        </Box>
      ) : null}
      {providerPickerOpen && layout.providerPickerRows > 0 ? (
        <Box flexShrink={0} height={layout.providerPickerRows} overflow="hidden">
          <ProviderPicker
            providers={providerEntries()}
            query={providerQuery}
            cursor={providerCursor}
            selected={Math.min(providerIndex, Math.max(0, filterProviders(providerEntries(), providerQuery).length - 1))}
            currentProvider={apiReady ? settings.provider : ''}
            width={terminalColumns}
            maxVisible={providerVisible}
          />
        </Box>
      ) : null}
      {choice && layout.choiceRows > 0 ? (
        <Box flexShrink={0} height={layout.choiceRows} overflow="hidden">
          <OptionPicker
            request={choice}
            selected={Math.min(choiceIndex, Math.max(0, choice.options.length - 1))}
            width={terminalColumns}
            height={layout.choiceRows}
          />
        </Box>
      ) : null}
      {pending && layout.approvalRows > 0 ? (
        <Box flexShrink={0} height={layout.approvalRows} overflow="hidden">
          <ApprovalModal request={pending} maxPreview={previewRows} />
        </Box>
      ) : null}
      {!pending && !pickerOpen && !providerPickerOpen && layout.promptRows > 0 ? (
        <Box flexShrink={0} height={layout.promptRows} overflow="hidden">
          <PromptCard
            value={question ? questionValue : input}
            cursor={question ? questionValue.length : cursor}
            busy={busy}
            mode={uiMode}
            providerName={providerName}
            model={modelName}
            modelNote={modelNote}
            workspace={workspacePath}
            placeholder={
              question ? 'your answer — enter sends it back to the planner' : 'Describe a task, or type / for the command palette'
            }
            width={terminalColumns}
            caretOn={caretOn}
            {...(question ? {question: question.question} : {})}
            {...(keyPrompt.active
              ? {secret: {label: apiKeyLabel(settings.provider, settings.baseUrl), value: keyPrompt.value}}
              : {})}
          />
        </Box>
      ) : null}
      {layout.hintsRows > 0 ? (
        <Box flexShrink={0} height={layout.hintsRows} overflow="hidden">
          <Hints
            width={terminalColumns}
            hints={
              question
                ? 'the agent asked a question · type your answer · enter sends it · esc cancels'
                : keyPrompt.active
                  ? `paste ${keyTargetName} key · enter stores it · ctrl+g picks another API`
                  : sidebarFocus
                    ? '↑↓ move · enter open · esc back'
                    : choice
                      ? '↑↓ move · enter choose · 1-9 pick · esc cancel'
                      : pickerOpen
                        ? 'type to search · ↑↓ move · enter select · esc cancel'
                        : providerPickerOpen
                          ? 'type to search · ↑↓ move · enter select · esc cancel'
                          : busy
                            ? 'ctrl+c cancels · wheel/pageup scrolls · y/n approve'
                            : 'enter sends · ↑↓ scrolls · shift+tab mode · ctrl+t new session · ctrl+n next · ctrl+p commands · ctrl+g sidebar'
            }
          />
        </Box>
      ) : null}
      {layout.footerRows > 0 ? (
        <Box flexShrink={0} height={layout.footerRows} overflow="hidden">
          <Footer left={workspacePath} right={`veronica-code v${VERSION}`} width={terminalColumns} />
        </Box>
      ) : null}
    </Box>
  );
}

function rowElapsed(rows: AgentRow[], name: string): number {
  const row = rows.find((entry) => entry.name === name);
  return row?.elapsedMs ?? 0;
}
