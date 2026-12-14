import React from 'react';
import {Box, Text} from 'ink';
import {theme} from '../theme.js';

export interface PaletteItem {
  name: string;
  description: string;
  category: string;
}

export interface CommandPaletteProps {
  items: PaletteItem[];
  selected: number;
  query: string;
  width: number;
  maxVisible?: number;
  /**
   * The width of the command column.
   *
   * It is measured from the *whole* registry, not from the filtered list, so
   * the box keeps its shape while the user types. A box that changes its
   * width on every keystroke is what makes a palette look like it flickers.
   */
  nameWidth?: number;
}

function truncate(value: string, max: number): string {
  if (max <= 1) return '';
  return value.length <= max ? value : `${value.slice(0, max - 1)}…`;
}

/**
 * The slash-command palette. It opens above the input while the user types and
 * lists every skill with a short description, so the commands are discoverable
 * without reading the help text.
 *
 * The box always has the same height: the visible rows are padded when the
 * search matches fewer commands. The layout therefore never changes while the
 * user types, which is what keeps the palette from blinking.
 */
export function CommandPalette({
  items,
  selected,
  query,
  width,
  maxVisible = 12,
  nameWidth,
}: CommandPaletteProps): React.ReactElement {
  const inner = Math.max(24, width - 6);
  const column = Math.min(
    nameWidth ?? 18,
    Math.max(8, ...items.map((item) => item.name.length + 2)),
  );
  const descriptionWidth = Math.max(8, inner - column - 3);

  // Keep the selected row visible without letting the palette grow past the
  // terminal.
  const window = Math.max(1, maxVisible);
  const start =
    items.length > window
      ? Math.max(0, Math.min(selected - Math.floor(window / 2), items.length - window))
      : 0;
  const visible = items.slice(start, start + window);

  return (
    <Box flexDirection="column" borderStyle="round" borderColor={theme.border} paddingX={1} width="100%">
      <Box>
        <Text color={theme.faint}> commands </Text>
        {query ? (
          <>
            <Text color={theme.muted}>for</Text>
            <Text color={theme.orangeBright}> {query}</Text>
          </>
        ) : (
          <Text color={theme.orangeBright}> all</Text>
        )}
        <Text color={theme.faint}>
          {items.length > 0 ? `  ·  ${items.length} skill${items.length === 1 ? '' : 's'}` : '  ·  no match'}
        </Text>
      </Box>
      {visible.length === 0 ? (
        <>
          <Text color={theme.faint}>no matching command</Text>
          {/* The box keeps its height: the missing rows are filled with blanks. */}
          {Array.from({length: Math.max(0, window - 1)}, (_, index) => (
            <Text key={`pad-${index}`}> </Text>
          ))}
        </>
      ) : (
        <>
          {visible.map((item, index) => {
            const absolute = start + index;
            const active = absolute === selected;
            return (
              <Box key={item.name}>
                <Text color={active ? theme.orangeBright : theme.faint}>{active ? '❯ ' : '  '}</Text>
                <Text bold={active} color={active ? theme.orangeBright : theme.text}>
                  {`/${item.name}`.padEnd(column, ' ')}
                </Text>
                <Text color={active ? theme.text : theme.faint}>{truncate(item.description, descriptionWidth)}</Text>
              </Box>
            );
          })}
          {Array.from({length: Math.max(0, window - visible.length)}, (_, index) => (
            <Text key={`pad-${index}`}> </Text>
          ))}
        </>
      )}
      <Text color={theme.faint}>
        {items.length > window
          ? `${start + 1}-${Math.min(start + window, items.length)} of ${items.length} · ↑↓ to move, Tab to complete`
          : '↑↓ to move · Tab to complete · Enter to run'}
      </Text>
    </Box>
  );
}
