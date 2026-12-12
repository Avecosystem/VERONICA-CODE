import React from 'react';
import {Box, Text} from 'ink';
import type {ModelEntry} from '../../llm/types.js';
import {filterModels} from '../../llm/modelPicker.js';
import {fitText, windowAround} from '../fit.js';
import {theme} from '../theme.js';

export interface ModelPickerProps {
  /** The whole catalogue of the API. */
  models: ModelEntry[];
  /** What the user typed into the search field. */
  query: string;
  /** The caret inside the search field. */
  cursor: number;
  /** The highlighted model of the filtered list. */
  selected: number;
  /** The name of the API the catalogue belongs to. */
  providerName: string;
  /** The model that is in use right now. */
  currentModel: string;
  /** The terminal width, so nothing wraps. */
  width: number;
  /** How many models are visible at once. */
  maxVisible?: number;
  /** Set while the catalogue is being fetched. */
  loading?: boolean;
  /** Set when the catalogue could not be fetched. */
  error?: string;
}

/** The rows the picker occupies for a given number of visible models. */
export function modelPickerRows(visible: number): number {
  // Border (2) + headline (1) + search line (1) + models + hint (1)
  return Math.max(1, visible) + 5;
}

/**
 * The model picker.
 *
 * It shows how many models the API publishes, lets the user search inside
 * them and pick one with the keyboard. The box keeps its size while the
 * search runs, so the list never makes the screen jump.
 */
export function ModelPicker({
  models,
  query,
  cursor,
  selected,
  providerName,
  currentModel,
  width,
  maxVisible = 10,
  loading = false,
  error,
}: ModelPickerProps): React.ReactElement {
  const inner = Math.max(24, width - 6);
  const filtered = filterModels(models, query);
  const window = Math.max(1, maxVisible);
  const start =
    filtered.length > window
      ? Math.max(0, Math.min(selected - Math.floor(window / 2), filtered.length - window))
      : 0;
  const visible = filtered.slice(start, start + window);

  const searchWidth = Math.max(8, inner - 10);
  const windowed = windowAround(query, cursor, searchWidth);
  const caret = Math.min(cursor, windowed.length);
  const idWidth = Math.min(
    46,
    Math.max(12, ...visible.map((model) => model.id.length)),
  );

  // A long id keeps its end: the name of the model is more useful than its
  // vendor prefix.
  const modelId = (value: string): string => {
    if (value.length <= idWidth) return value.padEnd(idWidth, ' ');
    return `…${value.slice(-(idWidth - 1))}`;
  };

  return (
    <Box flexDirection="column" borderStyle="round" borderColor={theme.border} paddingX={1} width="100%">
      <Box>
        <Text color={theme.faint}>models </Text>
        <Text color={theme.orangeBright}>{providerName}</Text>
        <Text color={theme.faint}>
          {`  ${models.length} total${filtered.length !== models.length ? ` · ${filtered.length} match` : ''}`}
        </Text>
      </Box>
      <Box>
        <Text color={theme.faint}>search </Text>
        <Text color={theme.text}>{windowed.slice(0, caret)}</Text>
        <Text inverse>{windowed.slice(caret, caret + 1) || ' '}</Text>
        <Text color={theme.text}>{windowed.slice(caret + 1)}</Text>
      </Box>
      {error ? (
        <Text color={theme.error}>{fitText(error, inner)}</Text>
      ) : loading ? (
        <Text color={theme.faint}>fetching the catalogue…</Text>
      ) : filtered.length === 0 ? (
        <Text color={theme.faint}>no model matches “{fitText(query, Math.max(4, inner - 20))}”</Text>
      ) : (
        visible.map((model, index) => {
          const absolute = start + index;
          const active = absolute === selected;
          const current = model.id === currentModel;
          return (
            <Box key={model.id}>
              <Text color={active ? theme.orangeBright : theme.faint}>{active ? '❯ ' : '  '}</Text>
              <Text bold={active} color={active ? theme.orangeBright : theme.text}>
                {modelId(model.id)}
              </Text>
              <Text color={theme.faint}>
                {model.contextLength ? `  ${Math.round(model.contextLength / 1000)}k` : ''}
                {current ? '  · current' : ''}
              </Text>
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
