import React from 'react';
import {Box, Text} from 'ink';
import {theme} from '../theme.js';
import {fitText} from '../fit.js';

export interface SessionTab {
  id: number;
  title: string;
}

export interface SessionTabsProps {
  sessions: readonly SessionTab[];
  activeId: number;
  /** The terminal width, so the strip never wraps to a second row. */
  width: number;
}

/** The longest title a tab shows before it is cut with an ellipsis. */
export const TAB_TITLE_MAX = 18;

/**
 * The text of one tab.
 *
 * The number is the one the user types in `/session <n>`, so it is always
 * shown, even when the title is long.
 */
export function tabLabel(index: number, title: string, maxTitle = TAB_TITLE_MAX): string {
  const clean = title.replace(/\s+/g, ' ').trim() || `Session ${index + 1}`;
  const cut = clean.length > maxTitle ? `${clean.slice(0, Math.max(1, maxTitle - 1))}…` : clean;
  return ` ${index + 1} ${cut} `;
}

/**
 * Pick the tabs that fit around the active one.
 *
 * Every tab is ` label` wide plus one separator column. When the terminal is
 * narrow, the window slides so the active tab is always on screen and the
 * tabs on either side are marked with `‹` / `›`.
 */
export function visibleTabs(
  labels: readonly string[],
  activeIndex: number,
  width: number,
): {start: number; end: number; moreLeft: boolean; moreRight: boolean} {
  const total = labels.length;
  if (total === 0) return {start: 0, end: 0, moreLeft: false, moreRight: false};
  const active = Math.max(0, Math.min(activeIndex, total - 1));
  const budget = Math.max(8, width - 4);
  const widthOf = (index: number) => labels[index]?.length ?? 0;
  let start = active;
  let end = active;
  let used = widthOf(active);
  while (true) {
    let grew = false;
    if (start > 0 && used + widthOf(start - 1) + 1 <= budget) {
      start -= 1;
      used += widthOf(start) + 1;
      grew = true;
    }
    if (end < total - 1 && used + widthOf(end + 1) + 1 <= budget) {
      end += 1;
      used += widthOf(end) + 1;
      grew = true;
    }
    if (!grew) break;
  }
  return {start, end: end + 1, moreLeft: start > 0, moreRight: end < total - 1};
}

/**
 * The session tab strip at the top of the screen.
 *
 * Every tab is its own conversation: its transcript, its plan, its file
 * changes and the conversation the model remembers. The active tab is drawn
 * in the brand orange, the others are quiet, and the last item is the hint
 * that `ctrl+t` opens a new one.
 */
export function SessionTabs({sessions, activeId, width}: SessionTabsProps): React.ReactElement {
  const activeIndex = Math.max(
    0,
    sessions.findIndex((session) => session.id === activeId),
  );
  const labels = sessions.map((session, index) => tabLabel(index, session.title));
  const window = visibleTabs(labels, activeIndex, width);
  const hint = 'ctrl+t new · ctrl+n next ';
  const strip = labels.slice(window.start, window.end);

  return (
    <Box width="100%" overflow="hidden">
      <Box flexGrow={1} flexShrink={1} overflow="hidden">
        {window.moreLeft ? <Text color={theme.faint}>{'‹'}</Text> : <Text> </Text>}
        {strip.map((label, offset) => {
          const index = window.start + offset;
          const active = index === activeIndex;
          return (
            <React.Fragment key={sessions[index]?.id ?? index}>
              {active ? (
                <Text bold backgroundColor={theme.orange} color="#111111">
                  {label}
                </Text>
              ) : (
                <Text color={theme.muted}>{label}</Text>
              )}
              {index < window.end - 1 ? <Text color={theme.faint}>│</Text> : null}
            </React.Fragment>
          );
        })}
        {window.moreRight ? <Text color={theme.faint}>{'›'}</Text> : <Text> </Text>}
      </Box>
      {width >= 72 ? (
        <Box flexShrink={0}>
          <Text color={theme.faint}>{fitText(hint, Math.max(0, Math.min(hint.length, width - 24)))}</Text>
        </Box>
      ) : null}
    </Box>
  );
}
