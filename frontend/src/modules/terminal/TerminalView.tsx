import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type KeyboardEvent,
} from 'react';
import {
  Button,
  Text,
  makeStyles,
  tokens,
} from '@fluentui/react-components';
import {
  ArrowClockwise20Regular,
  Delete20Regular,
} from '@fluentui/react-icons';
import { useAuth } from '../../hooks/useAuth';
import {
  executeTerminalCommand,
  fetchTerminalSession,
  type TerminalSessionInfo,
} from '../../services/terminalService';

interface TerminalEntry {
  id: string;
  kind: 'prompt' | 'stdout' | 'stderr' | 'system';
  promptLabel?: string;
  text: string;
}

const useStyles = makeStyles({
  root: {
    display: 'flex',
    flexDirection: 'column',
    height: '100%',
    minHeight: 0,
    backgroundColor: '#0C0C0C',
    color: '#CCCCCC',
    fontFamily: "'Consolas', 'Cascadia Mono', 'Lucida Console', monospace",
  },
  toolbar: {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between',
    padding: '5px 12px',
    backgroundColor: '#1F1F1F',
    borderBottom: '1px solid #2D2D2D',
    fontFamily: tokens.fontFamilyBase,
    gap: '8px',
    flexShrink: 0,
  },
  statusGroup: {
    display: 'flex',
    alignItems: 'center',
    gap: '8px',
    minWidth: 0,
  },
  statusDot: {
    width: '8px',
    height: '8px',
    borderRadius: '50%',
    flexShrink: 0,
  },
  statusDotOnline: {
    backgroundColor: '#16C60C',
  },
  statusDotOffline: {
    backgroundColor: '#F9F1A5',
  },
  statusText: {
    color: '#D4D4D4',
    fontSize: '12px',
    whiteSpace: 'nowrap',
    overflow: 'hidden',
    textOverflow: 'ellipsis',
  },
  toolbarActions: {
    display: 'flex',
    alignItems: 'center',
    gap: '4px',
  },
  toolbarButton: {
    color: '#E5E5E5',
    minWidth: 'auto',
    ':hover': {
      backgroundColor: '#333333',
      color: '#FFFFFF',
    },
  },
  viewport: {
    flex: 1,
    minHeight: 0,
    overflowY: 'auto',
    padding: '10px 14px',
    fontSize: '13.5px',
    lineHeight: '1.4',
    cursor: 'text',
    userSelect: 'text',
  },
  entryLine: {
    margin: 0,
    whiteSpace: 'pre-wrap',
    wordBreak: 'break-word',
  },
  promptText: {
    color: '#F2F2F2',
  },
  stderrText: {
    color: '#E74856',
  },
  systemText: {
    color: '#CCCCCC',
  },
  inputRow: {
    display: 'flex',
    alignItems: 'center',
    gap: '6px',
    marginTop: '2px',
  },
  promptPrefix: {
    flexShrink: 0,
    whiteSpace: 'nowrap',
    color: '#F2F2F2',
  },
  commandInput: {
    flex: 1,
    minWidth: 0,
    backgroundColor: 'transparent',
    border: 'none',
    outline: 'none',
    color: '#F2F2F2',
    fontFamily: "'Consolas', 'Cascadia Mono', 'Lucida Console', monospace",
    fontSize: '13.5px',
    lineHeight: '1.4',
    padding: 0,
    caretColor: '#F2F2F2',
  },
});

function createEntryId() {
  return `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

export function TerminalView() {
  const styles = useStyles();
  const { session: authSession } = useAuth();
  const viewportRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);

  const fallbackUser = (authSession?.username ?? 'administrator').toLowerCase();
  const [session, setSession] = useState<TerminalSessionInfo>({
    connected: false,
    username: fallbackUser,
    hostname: 'opnserver',
    cwd: '~',
    shell: '/bin/bash',
  });
  const [command, setCommand] = useState('');
  const [history, setHistory] = useState<string[]>([]);
  const [historyIndex, setHistoryIndex] = useState<number>(-1);
  const [isExecuting, setIsExecuting] = useState(false);
  const [entries, setEntries] = useState<TerminalEntry[]>([
    {
      id: createEntryId(),
      kind: 'system',
      text: 'OPNServer Prompt de Comando [Versão 1.0 • Ubuntu Server 26.04]\n(c) OPNServer. Sessão Linux controlada via backend FastAPI.',
    },
  ]);

  const loadSession = useCallback(async () => {
    try {
      const info = await fetchTerminalSession();
      setSession({
        ...info,
        connected: true,
      });
    } catch {
      setSession((prev) => ({
        ...prev,
        connected: false,
        username: fallbackUser,
      }));
    }
  }, [fallbackUser]);

  useEffect(() => {
    void loadSession();
  }, [loadSession]);

  useEffect(() => {
    if (viewportRef.current) {
      viewportRef.current.scrollTop = viewportRef.current.scrollHeight;
    }
  }, [entries, isExecuting]);

  const promptUserHost = `${session.username}@${session.hostname}`;
  const promptCwd = session.cwd || '~';
  const fullPromptText = `${promptUserHost}:${promptCwd}>`;

  const appendEntries = useCallback((next: TerminalEntry[]) => {
    setEntries((prev) => [...prev, ...next]);
  }, []);

  const handleClear = useCallback(() => {
    setEntries([]);
  }, []);

  const handleRunCommand = useCallback(async () => {
    const trimmed = command.trim();
    const promptSnapshot = fullPromptText;

    setCommand('');
    setHistoryIndex(-1);

    if (!trimmed) {
      appendEntries([
        {
          id: createEntryId(),
          kind: 'prompt',
          promptLabel: promptSnapshot,
          text: '',
        },
      ]);
      return;
    }

    setHistory((prev) => [trimmed, ...prev.slice(0, 99)]);

    const normalized = trimmed.toLowerCase();
    if (normalized === 'cls' || normalized === 'clear') {
      handleClear();
      return;
    }

    appendEntries([
      {
        id: createEntryId(),
        kind: 'prompt',
        promptLabel: promptSnapshot,
        text: trimmed,
      },
    ]);

    setIsExecuting(true);
    try {
      const result = await executeTerminalCommand({
        command: trimmed,
        cwd: session.cwd,
      });
      const outputEntries: TerminalEntry[] = [];
      if (result.stdout) {
        outputEntries.push({
          id: createEntryId(),
          kind: 'stdout',
          text: result.stdout.replace(/\n$/, ''),
        });
      }
      if (result.stderr) {
        outputEntries.push({
          id: createEntryId(),
          kind: 'stderr',
          text: result.stderr.replace(/\n$/, ''),
        });
      }
      if (outputEntries.length > 0) {
        appendEntries(outputEntries);
      }
      if (result.cwd) {
        setSession((prev) => ({
          ...prev,
          connected: true,
          cwd: result.cwd,
        }));
      }
    } catch (error) {
      const reason =
        error instanceof Error ? error.message : 'Falha de comunicação com o backend.';
      appendEntries([
        {
          id: createEntryId(),
          kind: 'stderr',
          text: `Erro: backend Linux indisponível (${reason}). A execução real será habilitada após a implantação da API /api/terminal/* no Ubuntu Server 26.04.`,
        },
      ]);
      setSession((prev) => ({ ...prev, connected: false }));
    } finally {
      setIsExecuting(false);
      window.setTimeout(() => inputRef.current?.focus(), 0);
    }
  }, [appendEntries, command, fullPromptText, handleClear, session.cwd]);

  const handleKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'Enter') {
      event.preventDefault();
      if (!isExecuting) {
        void handleRunCommand();
      }
      return;
    }

    if (event.ctrlKey && event.key.toLowerCase() === 'l') {
      event.preventDefault();
      handleClear();
      return;
    }

    if (event.key === 'ArrowUp') {
      event.preventDefault();
      if (history.length === 0) {
        return;
      }
      const nextIndex = Math.min(historyIndex + 1, history.length - 1);
      setHistoryIndex(nextIndex);
      setCommand(history[nextIndex]);
      return;
    }

    if (event.key === 'ArrowDown') {
      event.preventDefault();
      if (historyIndex <= 0) {
        setHistoryIndex(-1);
        setCommand('');
        return;
      }
      const nextIndex = historyIndex - 1;
      setHistoryIndex(nextIndex);
      setCommand(history[nextIndex]);
    }
  };

  return (
    <div
      className={styles.root}
      onClick={() => inputRef.current?.focus()}
    >
      <div
        className={styles.toolbar}
        onClick={(event) => event.stopPropagation()}
      >
        <div className={styles.statusGroup}>
          <span
            className={`${styles.statusDot} ${
              session.connected ? styles.statusDotOnline : styles.statusDotOffline
            }`}
          />
          <Text className={styles.statusText}>
            {session.connected
              ? `Prompt de Comando • ${promptUserHost} (${session.shell})`
              : `Prompt de Comando • Aguardando backend FastAPI (${promptUserHost})`}
          </Text>
        </div>
        <div className={styles.toolbarActions}>
          <Button
            appearance="subtle"
            size="small"
            className={styles.toolbarButton}
            icon={<ArrowClockwise20Regular />}
            onClick={() => void loadSession()}
            title="Verificar sessão Linux no backend"
          >
            Reconectar
          </Button>
          <Button
            appearance="subtle"
            size="small"
            className={styles.toolbarButton}
            icon={<Delete20Regular />}
            onClick={handleClear}
            title="Limpar tela (cls / Ctrl+L)"
          >
            Limpar
          </Button>
        </div>
      </div>

      <div ref={viewportRef} className={styles.viewport}>
        {entries.map((entry) => {
          if (entry.kind === 'prompt') {
            return (
              <pre
                key={entry.id}
                className={`${styles.entryLine} ${styles.promptText}`}
              >
                {`${entry.promptLabel ?? fullPromptText} ${entry.text}`}
              </pre>
            );
          }
          if (entry.kind === 'stderr') {
            return (
              <pre
                key={entry.id}
                className={`${styles.entryLine} ${styles.stderrText}`}
              >
                {entry.text}
              </pre>
            );
          }
          if (entry.kind === 'system') {
            return (
              <pre
                key={entry.id}
                className={`${styles.entryLine} ${styles.systemText}`}
              >
                {entry.text}
              </pre>
            );
          }
          return (
            <pre key={entry.id} className={styles.entryLine}>
              {entry.text}
            </pre>
          );
        })}

        <div className={styles.inputRow}>
          <span className={styles.promptPrefix}>{fullPromptText}</span>
          <input
            ref={inputRef}
            type="text"
            className={styles.commandInput}
            value={command}
            disabled={isExecuting}
            autoFocus
            spellCheck={false}
            autoCapitalize="off"
            autoComplete="off"
            aria-label="Linha de comando do terminal"
            placeholder={isExecuting ? 'Executando...' : ''}
            onChange={(event) => setCommand(event.target.value)}
            onKeyDown={handleKeyDown}
          />
        </div>
      </div>
    </div>
  );
}
