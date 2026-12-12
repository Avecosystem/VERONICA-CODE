import type {AgentName} from '../agents/types.js';

/** The kind of a line in the conversation transcript. */
export type EntryKind = 'user' | 'agent' | 'system' | 'tool' | 'error' | 'success' | 'approval' | 'result';

export interface TranscriptEntry {
  id: number;
  kind: EntryKind;
  /** Optional label, e.g. the agent name or the tool that produced the line. */
  label?: string;
  text: string;
}

export interface AgentRow {
  name: AgentName;
  status: 'idle' | 'active' | 'done' | 'failed' | 'blocked' | 'skipped';
  detail: string;
  /** The last thing this agent said or did — shown in the pipeline strip. */
  activity: string;
  elapsedMs: number;
}
