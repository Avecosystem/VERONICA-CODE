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
} as const;

export const APP_NAME = 'Veronica Code';
export const APP_TAGLINE = 'Planner → Coder → Reviewer → Executor';

/** Mode shown in the prompt card. */
export const MODES = [
  {id: 'build', label: 'Build', hint: 'full pipeline: plan, code, review, execute'},
  {id: 'ask', label: 'Ask', hint: 'answer only — no file or command changes'},
  {id: 'plan', label: 'Plan', hint: 'planning only — no file or command changes'},
] as const;

export type UiMode = (typeof MODES)[number]['id'];
