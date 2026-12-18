export const theme = {
  /** Primary brand colour — bright orange. */
  orange: '#FF7A18',
  orangeBright: '#FFA04D',
  orangeDim: '#A94F0F',
  text: '#E6E6E6',
  muted: '#8C8C8C',
  faint: '#5A5F73',
  success: '#4ADE80',
  error: '#F87171',
  warn: '#FBBF24',
  info: '#60A5FA',
  surface: '#1B1B1F',
  border: '#3A3A42',
  borderDim: '#26262B',
  /** Bright green for Veronica branding. */
  greenBright: '#4ADE80',
} as const;

export const APP_NAME = 'Veronica Code';
export const APP_TAGLINE = 'Planner → Coder → Reviewer → Executor';
/**
 * The credit under the wordmark.
 *
 * The user wrote it, so it is written exactly like this.
 */
export const APP_CREDIT = 'by Av Ecosystem .. BABE AI';

/**
 * The modes shown in the prompt card.
 *
 * The names are the ones the user reads: **Build** (the full pipeline),
 * **Asking** (a question, answered without touching anything) and
 * **Talking** (the planner only — the job is talked through, nothing is
 * written). The behaviour behind them did not change.
 */
export const MODES = [
  {id: 'build', label: 'Build', hint: 'full pipeline: plan, code, review, execute'},
  {id: 'ask', label: 'Asking', hint: 'answer only — no file or command changes'},
  {id: 'plan', label: 'Talking', hint: 'talk it through with the planner — nothing is written'},
] as const;

export type UiMode = (typeof MODES)[number]['id'];
