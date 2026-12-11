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
}

function truncate(value: string, max: number): string {
  if (max <= 1) return '';
  return value.length <= max ? value : `${value.slice(0, max - 1)}…`;
}

/**
 * The slash-command palette. It opens above the input while the user types and
 * lists every skill with a short description, so the commands are discoverable
 * without reading the help text.
 */
export function CommandPalette({
  items,
  selected,
  query,
  width,
  maxVisible = 12,
}: CommandPaletteProps): React.ReactElement {
  const inner = Math.max(24, width - 6);
  const nameWidth = Math.min(18, Math.max(8, ...items.map((item) => item.name.length + 2)));
  const descriptionWidth = Math.max(8, inner - nameWidth - 3);

  // Keep the selected row visible without letting the palette grow past the
  // terminal.
  const window = Math.min(maxVisible, items.length);
  const start = items.length > window ? Math.max(0, Math.min(selected - Math.floor(window / 2), items.length - window)) : 0;
  const visible = items.slice(start, start + window);

  return (
    <Box flexDirection="column" borderStyle="round" borderColor={theme.border} paddingX={1}>
      <Box>
        <Text color={theme.faint}> commands </Text>
        <Text color={theme.muted}>for</Text>
        <Text color={theme.orangeBright}> {query || '…'}</Text>
        <Text color={theme.faint}>{items.length > 0 ? `  ${items.length} skills` : ''}</Text>
      </Box>
      {items.length === 0 ? (
        <Text color={theme.faint}>no matching command</Text>
      ) : (
        visible.map((item, index) => {
          const absolute = start + index;
          const active = absolute === selected;
          return (
            <Box key={item.name}>
              <Text color={active ? theme.orangeBright : theme.faint}>{active ? '❯ ' : '  '}</Text>
              <Text bold={active} color={active ? theme.orangeBright : theme.text}>
                {`/${item.name}`.padEnd(nameWidth, ' ')}
              </Text>
              <Text color={active ? theme.text : theme.faint}>{truncate(item.description, descriptionWidth)}</Text>
            </Box>
          );
        })
      )}
      {items.length > window ? (
        <Text color={theme.faint}>
          {start + 1}-{Math.min(start + window, items.length)} of {items.length} · ↑↓ to move, Tab to complete
        </Text>
      ) : (
        <Text color={theme.faint}>↑↓ to move · Tab to complete · Enter to run</Text>
      )}
    </Box>
  );
}
