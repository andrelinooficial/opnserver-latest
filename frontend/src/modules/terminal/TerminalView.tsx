import { useCallback, useEffect, useRef, useState } from 'react';
import { makeStyles } from '@fluentui/react-components';
import { ArrowClockwise16Regular } from '@fluentui/react-icons';
import { FitAddon } from '@xterm/addon-fit';
import { Terminal } from '@xterm/xterm';
import '@xterm/xterm/css/xterm.css';
import { getTerminalWebSocketUrl } from '../../services/terminalService';

type TerminalConnectionState = 'connected' | 'warning' | 'disconnected';

const useStyles = makeStyles({
  root: {
    position: 'relative',
    display: 'flex',
    flexDirection: 'column',
    height: '100%',
    minHeight: 0,
    backgroundColor: '#0C0C0C',
    color: '#CCCCCC',
  },
  reloadFloatingButton: {
    position: 'absolute',
    top: '8px',
    right: '12px',
    zIndex: 10,
    width: '26px',
    height: '26px',
    display: 'inline-flex',
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: '4px',
    border: '1px solid #2A2A2A',
    backgroundColor: 'rgba(24, 24, 24, 0.88)',
    color: '#A1A1AA',
    cursor: 'pointer',
    ':hover': {
      backgroundColor: '#2A2A2A',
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

function emitTerminalStatus(status: TerminalConnectionState) {
  window.dispatchEvent(
    new CustomEvent('opnserver:terminal-status', { detail: { status } })
  );
}

export function TerminalView() {
  const styles = useStyles();
  const containerRef = useRef<HTMLDivElement | null>(null);
  const termRef = useRef<Terminal | null>(null);
  const fitAddonRef = useRef<FitAddon | null>(null);
  const wsRef = useRef<WebSocket | null>(null);
  const [reconnectNonce, setReconnectNonce] = useState(0);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    emitTerminalStatus('warning');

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

    term.attachCustomKeyEventHandler((event) => {
      if (event.key === 'Tab') {
        event.preventDefault();
        event.stopPropagation();
        if (
          event.type === 'keydown' &&
          wsRef.current?.readyState === WebSocket.OPEN
        ) {
          wsRef.current.send(JSON.stringify({ type: 'input', data: '\t' }));
        }
        return false;
      }
      return true;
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

    let hadError = false;

    ws.onopen = () => {
      hadError = false;
      emitTerminalStatus('connected');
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
      hadError = true;
      emitTerminalStatus('warning');
    };

    ws.onclose = (event) => {
      emitTerminalStatus(
        hadError || event.code === 1008 ? 'warning' : 'disconnected'
      );
      const reason = event.reason ? ` (${event.reason})` : '';
      term.writeln(
        `\r\n\x1b[33m[Conexão PTY encerrada${reason}. Clique em Recarregar no canto superior direito para iniciar nova sessão.]\x1b[0m`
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

    const handleWindowTabCapture = (event: KeyboardEvent) => {
      if (event.key !== 'Tab') return;
      const focusedTerminalWin = document.querySelector(
        '[data-terminal-focused="true"]'
      );
      const activeInTerminal =
        document.activeElement?.closest('[data-terminal-window="true"]') !==
        null;
      if (!focusedTerminalWin && !activeInTerminal) return;

      event.preventDefault();
      event.stopPropagation();
      event.stopImmediatePropagation();
      if (wsRef.current?.readyState === WebSocket.OPEN) {
        wsRef.current.send(JSON.stringify({ type: 'input', data: '\t' }));
      }
      term.focus();
    };
    window.addEventListener('keydown', handleWindowTabCapture, true);

    return () => {
      window.removeEventListener('keydown', handleWindowTabCapture, true);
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

  const handleReconnect = useCallback(() => {
    setReconnectNonce((n) => n + 1);
  }, []);

  return (
    <div className={styles.root}>
      <button
        type="button"
        tabIndex={-1}
        className={styles.reloadFloatingButton}
        title="Recarregar sessão do terminal"
        aria-label="Recarregar sessão do terminal"
        onClick={handleReconnect}
      >
        <ArrowClockwise16Regular />
      </button>

      <div
        ref={containerRef}
        className={styles.xtermContainer}
        onClick={() => termRef.current?.focus()}
        onKeyDown={(event) => {
          if (event.key === 'Tab') {
            event.preventDefault();
          }
        }}
      />
    </div>
  );
}
