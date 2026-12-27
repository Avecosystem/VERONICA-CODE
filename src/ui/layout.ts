/**
 * Screen layout.
 *
 * A terminal UI cannot scroll like a web page: every row it draws has to fit
 * inside the terminal, or Ink has to scroll the whole screen and the prompt
 * card (and the approval dialog) disappear upwards. That is the bug that shows
 * up when a window is resized or minimised.
 *
 * This module computes every band of the screen before anything is rendered.
 * The result always adds up to at most the number of terminal rows:
 *
 *   tabs + top bar + pipeline + transcript + overlay + prompt + hints + footer
 *        + approval dialog = terminal rows
 *
 * Optional bands are dropped in a fixed order when the terminal is short, so
 * the safety dialog and the input stay visible even at 10 rows.
 */

export interface LayoutInput {
  /** Terminal rows. */
  rows: number;
  /** Terminal columns. */
  columns: number;
  /** The slash-command palette is open. */
  paletteOpen: boolean;
  /** The model picker is open. */
  pickerOpen: boolean;
  /** The provider picker (the sidebar changed the API) is open. */
  providerPickerOpen?: boolean;
  /** The option picker (the user chooses a path) is open. */
  choiceOpen?: boolean;
  /**
   * The Planner asked a question and waits for the answer.
   *
   * The prompt stays visible in this case: the answer is typed into it.
   */
  questionOpen?: boolean;
  /** Rows the option picker needs. */
  choiceRows?: number;
  /** Rows the approval dialog needs (see `approvalModalRows`). */
  approvalRows: number;
  /** Maximum number of visible palette rows. */
  paletteMax?: number;
  /** Maximum number of visible model rows. */
  pickerMax?: number;
}

export interface Layout {
  /** Rows of the session tab bar (0 or 1). */
  tabsRows: number;
  /** Rows of the top bar (1 when compact). */
  topRows: number;
  /** Rows of the pipeline strip (0, 1 or 2). */
  pipelineRows: number;
  /** Rows of the prompt card (0 or 4). */
  promptRows: number;
  /** Rows of the keyboard hints (0 or 1). */
  hintsRows: number;
  /** Rows of the footer (0 or 1). */
  footerRows: number;
  /** Rows of the conversation transcript. */
  transcriptRows: number;
  /** Rows of the command palette, including its border. */
  paletteRows: number;
  /** Rows of the model picker, including its border. */
  pickerRows: number;
  /** Rows of the provider picker, including its border. */
  providerPickerRows: number;
  /** Rows of the option picker, including its border. */
  choiceRows: number;
  /** Rows reserved for the approval dialog. */
  approvalRows: number;
  /** Visible rows inside the palette border. */
  paletteVisible: number;
  /** Visible model rows inside the picker border. */
  pickerVisible: number;
  /** Visible provider rows inside the provider picker border. */
  providerPickerVisible: number;
  /** Whether the telemetry sidebar fits. */
  sidebar: boolean;
  /** The top bar renders one line instead of two. */
  compactTop: boolean;
  /** The pipeline strip renders one line instead of two. */
  compactPipeline: boolean;
}

/** The smallest useful transcript. One row can still show the latest line. */
const MIN_TRANSCRIPT_ROWS = 1;

export const PALETTE_CHROME_ROWS = 4;
export const PICKER_CHROME_ROWS = 5;
/**
 * Rows of the prompt card.
 *
 * The card is taller than its two lines of text on purpose: one blank row
 * above and one below keep the input vertically separated from the transcript
 * and from the hints, so the box reads as its own area.
 */
export const PROMPT_CARD_ROWS = 4;

export function computeLayout(input: LayoutInput): Layout {
  const rows = Math.max(4, Math.floor(input.rows));
  const columns = Math.max(20, Math.floor(input.columns));

  let tabs = 1;
  let top = 2;
  let pipeline = 2;
  // The prompt card is hidden while a modal owns the keyboard — but not while
  // the Planner asks a question: the answer is typed into the prompt.
  let prompt =
    input.pickerOpen || input.providerPickerOpen || input.choiceOpen || (input.approvalRows > 0 && !input.questionOpen)
      ? 0
      : PROMPT_CARD_ROWS;
  let hints = 1;
  let footer = 1;
  let modal = Math.max(0, Math.min(Math.floor(input.approvalRows), rows));

  const used = (): number => tabs + top + pipeline + prompt + hints + footer + modal;

  // Drop chrome in order of importance: the footer, the hints, the pipeline's
  // activity line, the top bar's second line, the pipeline itself, the top bar
  // and finally the tab bar. The prompt and the approval dialog are never
  // dropped: they are the two things the user must be able to see and reach at
  // any window size.
  while (used() + MIN_TRANSCRIPT_ROWS > rows && footer > 0) footer = 0;
  while (used() + MIN_TRANSCRIPT_ROWS > rows && hints > 0) hints = 0;
  while (used() + MIN_TRANSCRIPT_ROWS > rows && pipeline > 1) pipeline = 1;
  while (used() + MIN_TRANSCRIPT_ROWS > rows && top > 1) top = 1;
  while (used() + MIN_TRANSCRIPT_ROWS > rows && pipeline > 0) pipeline = 0;
  while (used() + MIN_TRANSCRIPT_ROWS > rows && top > 0) top = 0;
  while (used() + MIN_TRANSCRIPT_ROWS > rows && tabs > 0) tabs = 0;

  const fixed = used();
  let budget = Math.max(0, rows - fixed - MIN_TRANSCRIPT_ROWS);

  // The option picker is a band of its own: the user has to be able to read
  // every option and the hint line, so it is never squeezed into nothing.
  // It also has priority over the palette: the pipeline is waiting for an
  // answer, and a command palette in front of it would hide that.
  let choiceRows = 0;
  if (input.choiceOpen) {
    const wanted = Math.max(1, Math.floor(input.choiceRows ?? 0));
    choiceRows = Math.min(wanted, Math.max(0, budget));
    budget -= choiceRows;
  }

  let paletteVisible = 0;
  let paletteRows = 0;
  if (input.paletteOpen && budget > PALETTE_CHROME_ROWS) {
    paletteVisible = Math.max(
      1,
      Math.min(input.paletteMax ?? 12, budget - PALETTE_CHROME_ROWS),
    );
    paletteRows = paletteVisible + PALETTE_CHROME_ROWS;
    budget -= paletteRows;
  }

  let pickerVisible = 0;
  let pickerRows = 0;
  if (input.pickerOpen && budget > PICKER_CHROME_ROWS) {
    pickerVisible = Math.max(
      1,
      Math.min(input.pickerMax ?? 10, budget - PICKER_CHROME_ROWS),
    );
    pickerRows = pickerVisible + PICKER_CHROME_ROWS;
    budget -= pickerRows;
  }

  let providerVisible = 0;
  let providerRows = 0;
  if (input.providerPickerOpen && budget > PICKER_CHROME_ROWS) {
    providerVisible = Math.max(
      1,
      Math.min(input.pickerMax ?? 10, budget - PICKER_CHROME_ROWS),
    );
    providerRows = providerVisible + PICKER_CHROME_ROWS;
    budget -= providerRows;
  }

  const transcriptRows = Math.max(
    0,
    rows - fixed - paletteRows - pickerRows - providerRows - choiceRows,
  );

  return {
    tabsRows: tabs,
    topRows: top,
    pipelineRows: pipeline,
    promptRows: prompt,
    hintsRows: hints,
    footerRows: footer,
    transcriptRows,
    paletteRows,
    pickerRows,
    providerPickerRows: providerRows,
    choiceRows,
    approvalRows: modal,
    paletteVisible,
    pickerVisible,
    providerPickerVisible: providerVisible,
    // The sidebar shares the transcript row band; it only steals width.
    sidebar: columns >= 100 && transcriptRows >= 20 && modal === 0,
    compactTop: top === 1,
    compactPipeline: pipeline === 1,
  };
}

/** Every band of the layout, used by the tests to prove the sum fits. */
export function layoutRows(layout: Layout): number {
  return (
    layout.tabsRows +
    layout.topRows +
    layout.pipelineRows +
    layout.transcriptRows +
    layout.paletteRows +
    layout.pickerRows +
    layout.providerPickerRows +
    layout.choiceRows +
    layout.promptRows +
    layout.hintsRows +
    layout.footerRows +
    layout.approvalRows
  );
}

/**
 * How many preview lines the approval dialog may show so the whole dialog
 * still fits in the terminal.
 *
 * `approvalModalRows` needs seven rows before any preview line, so a short
 * terminal gets no preview.
 */
export function approvalPreviewRows(terminalRows: number): number {
  return Math.max(0, Math.min(5, Math.floor(terminalRows) - 9));
}
