import React from 'react';
import {Box, Text} from 'ink';
import {PROVIDER_DEFAULTS, PROVIDERS, type ProviderId} from '../../config.js';
import {fitText, windowAround} from '../fit.js';
import {theme} from '../theme.js';

export interface ProviderEntry {
  /** The preset id, or `custom-url` for a typed endpoint. */
  id: string;
  label: string;
  baseUrl: string;
  hint: string;
  group: 'hosted' | 'local' | 'custom';
  /** True for the entry that was typed as a URL. */
  custom?: boolean;
}

export interface ProviderPickerProps {
  /** The providers that are shown. */
  providers: ProviderEntry[];
  /** What the user typed into the search field. */
  query: string;
  /** The caret inside the search field. */
  cursor: number;
  /** The highlighted provider. */
  selected: number;
  /** The provider that is in use right now. */
  currentProvider: string;
  /** The terminal width, so nothing wraps. */
  width: number;
  /** How many providers are visible at once. */
  maxVisible?: number;
}

/** The rows the picker occupies for a given number of visible providers. */
export function providerPickerRows(visible: number): number {
  // Border (2) + headline (1) + search line (1) + providers + hint (1)
  return Math.max(1, visible) + 5;
}

/** Every preset the tool knows, in the order the picker shows them. */
export function providerEntries(): ProviderEntry[] {
  return PROVIDERS.map((id) => {
    const preset = PROVIDER_DEFAULTS[id];
    return {
      id,
      label: preset.label,
      baseUrl: preset.baseUrl,
      hint: preset.hint,
      group: preset.group,
    };
  });
}

/**
 * Filter the presets by what the user typed.
 *
 * A URL is not filtered: it becomes a single "use this endpoint" entry, so
 * every API works here as well — the same rule as `/provider <url>`.
 */
export function filterProviders(providers: ProviderEntry[], query: string): ProviderEntry[] {
  const text = query.trim();
  if (/^https?:\/\//i.test(text)) {
    return [
      {
        id: 'custom-url',
        label: 'Use this endpoint',
        baseUrl: text,
        hint: 'any OpenAI-compatible API',
        group: 'custom',
        custom: true,
      },
    ];
  }
  if (!text) return providers;
  const needle = text.toLowerCase();
  return providers.filter(
    (provider) =>
      provider.id.toLowerCase().includes(needle) ||
      provider.label.toLowerCase().includes(needle) ||
      provider.baseUrl.toLowerCase().includes(needle),
  );
}

/**
 * The provider picker.
 *
 * The user asked to be able to change the provider from the sidebar, so this
 * is the panel that opens: every preset, the one that is in use marked, and a
 * search field. Typing a full URL switches to that endpoint, which is how
 * every other API can be used.
 */
export function ProviderPicker({
  providers,
  query,
  cursor,
  selected,
  currentProvider,
  width,
  maxVisible = 10,
}: ProviderPickerProps): React.ReactElement {
  const inner = Math.max(24, width - 6);
  const filtered = filterProviders(providers, query);
  const window = Math.max(1, maxVisible);
  const start =
    filtered.length > window
      ? Math.max(0, Math.min(selected - Math.floor(window / 2), filtered.length - window))
      : 0;
  const visible = filtered.slice(start, start + window);

  const searchWidth = Math.max(8, inner - 10);
  const windowed = windowAround(query, cursor, searchWidth);
  const caret = Math.min(cursor, windowed.length);
  const labelWidth = Math.min(
    24,
    Math.max(14, ...visible.map((provider) => provider.label.length)),
  );
  const urlWidth = Math.max(8, inner - labelWidth - 14);

  return (
    <Box flexDirection="column" borderStyle="round" borderColor={theme.border} paddingX={1} width="100%">
      <Box>
        <Text color={theme.faint}>provider </Text>
        <Text color={theme.orangeBright}>choose the API</Text>
        <Text color={theme.faint}>
          {`  ${filtered.length} match${filtered.length === 1 ? '' : 'es'}`}
        </Text>
      </Box>
      <Box>
        <Text color={theme.faint}>search </Text>
        <Text color={theme.text}>{windowed.slice(0, caret)}</Text>
        <Text inverse>{windowed.slice(caret, caret + 1) || ' '}</Text>
        <Text color={theme.text}>{windowed.slice(caret + 1)}</Text>
      </Box>
      {filtered.length === 0 ? (
        <Text color={theme.faint}>no provider matches “{fitText(query, Math.max(4, inner - 20))}”</Text>
      ) : (
        visible.map((provider, index) => {
          const absolute = start + index;
          const active = absolute === selected;
          const current = provider.id === currentProvider;
          return (
            <Box key={provider.id}>
              <Text color={active ? theme.orangeBright : theme.faint}>{active ? '❯ ' : '  '}</Text>
              <Text bold={active} color={active ? theme.orangeBright : theme.text}>
                {fitText(provider.label, labelWidth).padEnd(labelWidth, ' ')}
              </Text>
              <Text color={theme.faint}>
                {fitText(provider.baseUrl.replace(/^https?:\/\//, ''), urlWidth)}
              </Text>
              <Text color={theme.faint}>{current ? '  · current' : ''}</Text>
            </Box>
          );
        })
      )}
      <Text color={theme.faint}>
        {filtered.length > window
          ? `${start + 1}-${Math.min(start + window, filtered.length)} of ${filtered.length} · ↑↓ move · enter select · esc cancel`
          : 'type to search · ↑↓ move · enter select · esc cancel'}
      </Text>
    </Box>
  );
}

/** The preset id of an entry, or `custom` for a typed endpoint. */
export function providerIdOf(entry: ProviderEntry): ProviderId | 'custom-url' {
  return entry.id as ProviderId | 'custom-url';
}
