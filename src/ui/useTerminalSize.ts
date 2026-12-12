/**
 * Live terminal size.
 *
 * Ink renders once and does not subscribe to `resize` for us. Without this
 * hook, minimising or resizing the window leaves the old row count in place,
 * the measured layout lies, and the terminal scrolls the prompt off-screen.
 */
import {useEffect, useState} from 'react';
import {useStdout} from 'ink';

export interface TerminalSize {
  rows: number;
  columns: number;
}

/**
 * The size to draw at, with the degenerate 0×0 that some terminals and IDE
 * consoles report replaced by a normal terminal. Exported so the fallback is
 * covered by a unit test instead of being discovered in a screenshot.
 */
export function terminalSizeFrom(stdout: {rows?: number; columns?: number} | undefined): TerminalSize {
  const rows = stdout?.rows && stdout.rows > 0 ? stdout.rows : 24;
  const columns = stdout?.columns && stdout.columns > 0 ? stdout.columns : 80;
  return {
    rows: Math.max(4, rows),
    columns: Math.max(20, columns),
  };
}

function readSize(stdout: NodeJS.WriteStream | undefined): TerminalSize {
  return terminalSizeFrom(stdout);
}

export function useTerminalSize(): TerminalSize {
  const {stdout} = useStdout();
  const [size, setSize] = useState<TerminalSize>(() => readSize(stdout));

  useEffect(() => {
    if (!stdout) return;
    const update = () => setSize(readSize(stdout));
    // The current size may have changed between the first render and the
    // effect (a resize during startup).
    update();
    stdout.on('resize', update);
    return () => {
      stdout.off('resize', update);
    };
  }, [stdout]);

  return size;
}
