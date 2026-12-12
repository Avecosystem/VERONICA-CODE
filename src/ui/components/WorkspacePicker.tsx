/**
 * The first screen: where should the agents work?
 *
 * A terminal agent can only be trusted with one directory at a time. The user
 * either accepts the folder the app was started in — the agents create every
 * new file inside it — or types another path. The chosen path is shown in the
 * prompt card, so the input box always says which folder a task will touch.
 */
import React, {useRef, useState} from 'react';
import fs from 'node:fs';
import {Box, Text, useInput} from 'ink';
import {fitText, windowAround} from '../fit.js';
import {theme} from '../theme.js';
import {inspectWorkspace} from '../workspacePath.js';

export interface WorkspacePickerProps {
  /** The folder the app was started in. */
  current: string;
  /** The terminal width, so nothing wraps. */
  width: number;
  /** The terminal rows, so the panel stays on screen when minimised. */
  rows?: number;
  onSelect: (workspace: string) => void;
  onCancel: () => void;
}

type Step = 'choose' | 'path' | 'create';

export function WorkspacePicker({
  current,
  width,
  rows = 24,
  onSelect,
  onCancel,
}: WorkspacePickerProps): React.ReactElement {
  const [step, setStep] = useState<Step>('choose');
  const [selected, setSelected] = useState(0);
  const [value, setValue] = useState('');
  const [error, setError] = useState('');
  const [pending, setPending] = useState('');
  // The terminal can deliver a pasted path and the Enter key in the same
  // React batch. The ref is updated synchronously, so Enter sees the path the
  // user just pasted instead of the previous render's empty string.
  const valueRef = useRef('');

  const replaceValue = (next: string) => {
    valueRef.current = next;
    setValue(next);
  };

  useInput((typed, key) => {
    if (key.ctrl && typed === 'c') {
      onCancel();
      return;
    }
    if (step === 'choose') {
      if (key.escape) {
        onCancel();
        return;
      }
      if (key.upArrow || key.downArrow) {
        setSelected((index) => (index === 0 ? 1 : 0));
        return;
      }
      if (key.return) {
        if (selected === 0) onSelect(current);
        else setStep('path');
      }
      return;
    }

    if (step === 'create') {
      if (key.escape) {
        setStep('path');
        setPending('');
        return;
      }
      if (key.return) {
        try {
          fs.mkdirSync(pending, {recursive: true});
          onSelect(pending);
        } catch (mkdirError) {
          setError((mkdirError as Error).message);
          setStep('path');
        }
      }
      return;
    }

    // step === 'path'
    if (key.escape) {
      setStep('choose');
      setError('');
      replaceValue('');
      return;
    }
    if (key.return) {
      const checked = inspectWorkspace(valueRef.current);
      if (checked.ok) {
        onSelect(checked.absolute);
        return;
      }
      if (checked.missing) {
        setPending(checked.absolute);
        setStep('create');
        return;
      }
      setError(checked.reason ?? 'That path cannot be used.');
      return;
    }
    if (key.backspace || key.delete) {
      replaceValue(valueRef.current.slice(0, -1));
      setError('');
      return;
    }
    if (typed && !key.ctrl && !key.meta) {
      const cleaned = typed.replace(/[\x00-\x1f\x7f]/g, '');
      if (cleaned) {
        replaceValue(valueRef.current + cleaned);
        setError('');
      }
    }
  });

  const inner = Math.max(8, width - 6);
  const lineWidth = Math.max(8, width - 4);
  const compact = rows < 16;
  const marker = (active: boolean) => (active ? '❯' : ' ');
  const pathWindow = windowAround(value, value.length, Math.max(6, inner - 2));

  return (
    <Box flexDirection="column" width={width} paddingX={2} paddingY={compact ? 0 : 1}>
      <Text bold color={theme.orangeBright}>
        {fitText('Where should I work?', lineWidth)}
      </Text>
      {compact ? null : (
        <Text color={theme.muted}>{fitText('Every file the agents create stays inside this folder.', lineWidth)}</Text>
      )}

      <Box marginTop={compact ? 0 : 1} flexDirection="column">
        <Text color={selected === 0 && step === 'choose' ? theme.orangeBright : theme.text}>
          {fitText(`${marker(selected === 0 && step === 'choose')} 1. Use this folder`, lineWidth)}
        </Text>
        {compact ? null : <Text color={theme.faint}>{fitText(`     ${current}`, inner)}</Text>}
        {compact ? null : (
          <Text color={theme.faint}>{fitText('     the agent creates new files and folders here', inner)}</Text>
        )}

        <Box marginTop={compact ? 0 : 1} flexDirection="column">
          <Text color={selected === 1 && step === 'choose' ? theme.orangeBright : theme.text}>
            {fitText(`${marker(selected === 1 && step === 'choose')} 2. I will give you the path`, lineWidth)}
          </Text>
          {compact ? null : (
            <Text color={theme.faint}>{fitText('     type or paste a folder, then press enter', inner)}</Text>
          )}
        </Box>
      </Box>

      {step === 'path' || step === 'create' ? (
        <Box marginTop={compact ? 0 : 1} flexDirection="column">
          <Box>
            <Text bold color={theme.orangeBright}>
              ❯{' '}
            </Text>
            <Text>
              {value ? pathWindow : <Text color={theme.faint}>{fitText('/path/to/project', Math.max(6, inner - 2))}</Text>}
            </Text>
            <Text inverse> </Text>
          </Box>
          {error ? <Text color={theme.error}>{fitText(error, inner)}</Text> : null}
          {step === 'create' ? (
            <Text color={theme.warn}>
              {fitText(`${pending} does not exist. press enter to create it, esc to go back.`, inner)}
            </Text>
          ) : compact ? null : (
            <Text color={theme.faint}>{fitText('enter uses the folder · esc goes back', inner)}</Text>
          )}
        </Box>
      ) : null}

      {compact ? null : (
        <Box marginTop={1}>
          <Text color={theme.faint}>{fitText('↑↓ choose · enter select · esc keep the current folder', lineWidth)}</Text>
        </Box>
      )}
    </Box>
  );
}
