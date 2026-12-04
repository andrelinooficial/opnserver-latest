import { useCallback, useEffect, useRef, useState } from 'react';
import { Button, Text, makeStyles, tokens } from '@fluentui/react-components';
import {
  ArrowClockwise20Regular,
  Delete20Regular,
} from '@fluentui/react-icons';
import { FitAddon } from '@xterm/addon-fit';
import { Terminal } from '@xterm/xterm';
import '@xterm/xterm/css/xterm.css';
import { useAuth } from '../../hooks/useAuth';
import {
  fetchTerminalSession,
  getTerminalWebSocketUrl,
  type TerminalSessionInfo,
} from '../../services/terminalService';

const useStyles = makeStyles({
  root: {
    display: 'flex',
    flexDirection: 'column',
    height: '100%',
    minHeight: 0,
    backgroundColor: '#0C0C0C',
    color: '#CCCCCC',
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
    color: '#D4D4D4',
    ':hover': {
      backgroundColor: '#2D2D2D',
      color: '#FFFFFF',
    },
  },
  xtermContainer: {
    flex: 1,
    minHeight: 0,
    padding: '8px 10px',
    backgroundColor: '#0C0C0C',
    overflow: 'hidden',
  },
});

export function TerminalView() {
  const styles = useStyles();
  const { session: authSession } = useAuth();
  const containerRef = useRef<HTMLDivElement | null>(null);
  const termRef = useRef<Terminal | null>(null);
  const fitAddonRef = useRef<FitAddon | null>(null);
  const wsRef = useRef<WebSocket | null>(null);

  const fallbackUser = (authSession?.username ?? 'administrator').replace(
    /^\.\\/,
    ''
  );
  const [sessionInfo, setSessionInfo] = useState<TerminalSessionInfo>({
    connected: false,
    username: fallbackUser,
    hostname: 'opnserver',
    cwd: '/home/administrator',
    shell: '/bin/bash',
  });
  const [wsConnected, setWsConnected] = useState(false);
  const [reconnectNonce, setReconnectNonce] = useState(0);

  const loadSessionMeta = useCallback(async () => {
    try {
      const info = await fetchTerminalSession();
      setSessionInfo(info);
    } catch {
      setSessionInfo((prev) => ({
        ...prev,
        connected: false,
        username: fallbackUser,
      }));
    }
  }, [fallbackUser]);

  useEffect(() => {
    void loadSessionMeta();
  }, [loadSessionMeta]);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const term = new Terminal({
      cursorBlink: true,
      fontSize: 13.5,
      lineHeight: 1.25,
      fontFamily: "'Cascadia Mono', 'Consolas', 'Lucida Console', monospace",
      theme: {
        background: '#0C0C0C',
        foreground: '#CCCCCC',
        cursor: '#FFFFFF',
        selectionBackground: 'rgba(59, 130, 246, 0.35)',
      },
      scrollback: 3000,
    });

    const fitAddon = new FitAddon();
    term.loadAddon(fitAddon);
    term.open(container);
    fitAddon.fit();

    termRef.current = term;
    fitAddonRef.current = fitAddon;

    term.writeln(
      '\x1b[36mOPNServer Terminal Interativo (PTY) • Ubuntu Server\x1b[0m'
    );
    term.writeln(
      '\x1b[90mConectando ao shell seguro do usuário administrator...\x1b[0m'
    );

    const ws = new WebSocket(getTerminalWebSocketUrl(term.cols, term.rows));
    wsRef.current = ws;

    ws.onopen = () => {
      setWsConnected(true);
      term.focus();
      ws.send(
        JSON.stringify({
          type: 'resize',
          cols: term.cols,
          rows: term.rows,
        })
      );
    };

    ws.onmessage = (event) => {
      if (typeof event.data === 'string') {
        term.write(event.data);
      }
    };

    ws.onerror = () => {
      setWsConnected(false);
    };

    ws.onclose = (event) => {
      setWsConnected(false);
      const reason = event.reason ? ` (${event.reason})` : '';
      term.writeln(
        `\r\n\x1b[33m[Conexão PTY encerrada${reason}. Clique em Reconectar para iniciar nova sessão.]\x1b[0m`
      );
    };

    const dataDisposable = term.onData((data) => {
      if (ws.readyState === WebSocket.OPEN) {
        ws.send(JSON.stringify({ type: 'input', data }));
      }
    });

    const resizeObserver = new ResizeObserver(() => {
      fitAddon.fit();
      if (ws.readyState === WebSocket.OPEN) {
        ws.send(
          JSON.stringify({
            type: 'resize',
            cols: term.cols,
            rows: term.rows,
          })
        );
      }
    });
    resizeObserver.observe(container);

    return () => {
      resizeObserver.disconnect();
      dataDisposable.dispose();
      if (
        ws.readyState === WebSocket.OPEN ||
        ws.readyState === WebSocket.CONNECTING
      ) {
        ws.close(1000, 'Window closed');
      }
      wsRef.current = null;
      term.dispose();
      termRef.current = null;
      fitAddonRef.current = null;
    };
  }, [reconnectNonce]);

  const handleClear = useCallback(() => {
    termRef.current?.clear();
    termRef.current?.focus();
  }, []);

  const handleReconnect = useCallback(() => {
    setReconnectNonce((n) => n + 1);
    void loadSessionMeta();
  }, [loadSessionMeta]);

  return (
    <div className={styles.root}>
      <div className={styles.toolbar}>
        <div className={styles.statusGroup}>
          <span
            className={`${styles.statusDot} ${
              wsConnected ? styles.statusDotOnline : styles.statusDotOffline
            }`}
          />
          <Text className={styles.statusText}>
            {sessionInfo.username}@{sessionInfo.hostname} • {sessionInfo.shell}
            {wsConnected
              ? ' (PTY ativo — sudo habilitado)'
              : ' (Desconectado)'}
          </Text>
        </div>

        <div className={styles.toolbarActions}>
          <Button
            size="small"
            appearance="subtle"
            className={styles.toolbarButton}
            icon={<Delete20Regular />}
            onClick={handleClear}
          >
            Limpar
          </Button>
          <Button
            size="small"
            appearance="subtle"
            className={styles.toolbarButton}
            icon={<ArrowClockwise20Regular />}
            onClick={handleReconnect}
          >
            Reconectar
          </Button>
        </div>
      </div>

      <div
        ref={containerRef}
        className={styles.xtermContainer}
        onClick={() => termRef.current?.focus()}
      />
    </div>
  );
}
