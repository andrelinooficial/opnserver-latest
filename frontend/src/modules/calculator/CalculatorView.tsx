import { useCallback, useEffect, useState } from 'react';
import { makeStyles } from '@fluentui/react-components';
import {
  Backspace20Regular,
  History20Regular,
  Navigation20Regular,
  PictureInPicture20Regular,
} from '@fluentui/react-icons';
import { useI18n } from '../../i18n/I18nContext';

type BinaryOp = '+' | '-' | '*' | '/';

interface HistoryEntry {
  expression: string;
  result: string;
}

const useStyles = makeStyles({
  root: {
    display: 'flex',
    flexDirection: 'column',
    height: '100%',
    width: '100%',
    backgroundColor: '#F3F3F3',
    fontFamily: "'Segoe UI Variable', 'Segoe UI', system-ui, sans-serif",
    userSelect: 'none',
    padding: '4px 6px 6px',
    boxSizing: 'border-box',
    position: 'relative',
    outline: 'none',
  },
  topHeader: {
    height: '38px',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between',
    padding: '0 4px',
    flexShrink: 0,
  },
  topLeft: {
    display: 'flex',
    alignItems: 'center',
    gap: '8px',
  },
  iconBtn: {
    width: '32px',
    height: '32px',
    display: 'inline-flex',
    alignItems: 'center',
    justifyContent: 'center',
    border: 'none',
    borderRadius: '4px',
    backgroundColor: 'transparent',
    color: '#1F2937',
    cursor: 'pointer',
    ':hover': {
      backgroundColor: 'rgba(0, 0, 0, 0.05)',
    },
  },
  modeTitle: {
    fontSize: '18px',
    fontWeight: 600,
    color: '#111827',
    lineHeight: '22px',
  },
  displayArea: {
    padding: '8px 10px 6px',
    display: 'flex',
    flexDirection: 'column',
    alignItems: 'flex-end',
    justifyContent: 'flex-end',
    minHeight: '88px',
    flexShrink: 0,
  },
  expressionText: {
    fontSize: '13px',
    color: '#6B7280',
    minHeight: '18px',
    lineHeight: '18px',
    maxWidth: '100%',
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
  },
  mainValueText: {
    fontSize: '42px',
    fontWeight: 600,
    color: '#111827',
    lineHeight: '48px',
    maxWidth: '100%',
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
  },
  memoryRow: {
    display: 'grid',
    gridTemplateColumns: 'repeat(6, 1fr)',
    gap: '2px',
    padding: '2px 0 4px',
    flexShrink: 0,
  },
  memoryBtn: {
    height: '28px',
    border: 'none',
    borderRadius: '4px',
    backgroundColor: 'transparent',
    fontSize: '12px',
    fontWeight: 500,
    color: '#111827',
    cursor: 'pointer',
    ':hover:not(:disabled)': {
      backgroundColor: 'rgba(0, 0, 0, 0.05)',
    },
    ':disabled': {
      color: '#9CA3AF',
      cursor: 'default',
    },
  },
  keypadGrid: {
    flex: 1,
    display: 'grid',
    gridTemplateColumns: 'repeat(4, 1fr)',
    gridTemplateRows: 'repeat(6, 1fr)',
    gap: '3px',
    minHeight: 0,
  },
  keyBtn: {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    border: '1px solid #E5E7EB',
    borderRadius: '4px',
    backgroundColor: '#F9F9F9',
    color: '#111827',
    fontSize: '15px',
    fontWeight: 400,
    cursor: 'pointer',
    ':hover': {
      backgroundColor: '#F0F0F0',
    },
    ':active': {
      backgroundColor: '#E5E7EB',
    },
  },
  keyNumber: {
    backgroundColor: '#FFFFFF',
    fontSize: '17px',
    fontWeight: 600,
    ':hover': {
      backgroundColor: '#FAFAFA',
    },
    ':active': {
      backgroundColor: '#F3F4F6',
    },
  },
  keyEquals: {
    backgroundColor: '#0067C0',
    border: '1px solid #005FB8',
    color: '#FFFFFF',
    fontSize: '19px',
    fontWeight: 500,
    ':hover': {
      backgroundColor: '#005FB8',
    },
    ':active': {
      backgroundColor: '#004E99',
    },
  },
  historyOverlay: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    top: '44px',
    backgroundColor: '#F9F9F9',
    borderTop: '1px solid #E5E7EB',
    padding: '10px 12px',
    display: 'flex',
    flexDirection: 'column',
    gap: '8px',
    zIndex: 10,
  },
  historyHeader: {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between',
    fontSize: '13px',
    fontWeight: 600,
    color: '#111827',
  },
  historyList: {
    flex: 1,
    overflowY: 'auto',
    display: 'flex',
    flexDirection: 'column',
    gap: '8px',
  },
  historyItem: {
    display: 'flex',
    flexDirection: 'column',
    alignItems: 'flex-end',
    padding: '6px 8px',
    borderRadius: '4px',
    border: 'none',
    backgroundColor: 'transparent',
    cursor: 'pointer',
    ':hover': {
      backgroundColor: 'rgba(0, 0, 0, 0.05)',
    },
  },
});

function formatDisplay(numStr: string): string {
  if (numStr === 'Erro' || numStr === 'Divisão por zero') return numStr;
  return numStr.replace('.', ',');
}

function opSymbol(op: BinaryOp): string {
  if (op === '*') return '×';
  if (op === '/') return '÷';
  if (op === '-') return '−';
  return '+';
}

function compute(a: number, b: number, op: BinaryOp): number | 'Divisão por zero' {
  switch (op) {
    case '+':
      return a + b;
    case '-':
      return a - b;
    case '*':
      return a * b;
    case '/':
      return b === 0 ? 'Divisão por zero' : a / b;
  }
}

export function CalculatorView() {
  const styles = useStyles();
  const [display, setDisplay] = useState('0');
  const [storedValue, setStoredValue] = useState<number | null>(null);
  const [pendingOp, setPendingOp] = useState<BinaryOp | null>(null);
  const [resetOnNextDigit, setResetOnNextDigit] = useState(false);
  const [expression, setExpression] = useState('');
  const [memory, setMemory] = useState<number | null>(null);
  const [historyOpen, setHistoryOpen] = useState(false);
  const { t } = useI18n();
  const [history, setHistory] = useState<HistoryEntry[]>([]);

  const parseCurrent = useCallback(() => {
    const val = Number(display);
    return Number.isFinite(val) ? val : 0;
  }, [display]);

  const inputDigit = useCallback(
    (digit: string) => {
      if (display === 'Erro' || display === 'Divisão por zero') {
        setDisplay(digit);
        setExpression('');
        setStoredValue(null);
        setPendingOp(null);
        setResetOnNextDigit(false);
        return;
      }
      if (resetOnNextDigit) {
        setDisplay(digit);
        setResetOnNextDigit(false);
        return;
      }
      setDisplay((prev) => (prev === '0' ? digit : prev.length < 16 ? prev + digit : prev));
    },
    [display, resetOnNextDigit]
  );

  const inputDecimal = useCallback(() => {
    if (resetOnNextDigit || display === 'Erro' || display === 'Divisão por zero') {
      setDisplay('0.');
      setResetOnNextDigit(false);
      return;
    }
    if (!display.includes('.')) {
      setDisplay((prev) => `${prev}.`);
    }
  }, [display, resetOnNextDigit]);

  const handleClearAll = useCallback(() => {
    setDisplay('0');
    setStoredValue(null);
    setPendingOp(null);
    setExpression('');
    setResetOnNextDigit(false);
  }, []);

  const handleClearEntry = useCallback(() => {
    setDisplay('0');
    setResetOnNextDigit(false);
  }, []);

  const handleBackspace = useCallback(() => {
    if (resetOnNextDigit || display === 'Erro' || display === 'Divisão por zero') {
      setDisplay('0');
      setResetOnNextDigit(false);
      return;
    }
    setDisplay((prev) => {
      if (prev.length <= 1 || (prev.length === 2 && prev.startsWith('-'))) {
        return '0';
      }
      return prev.slice(0, -1);
    });
  }, [display, resetOnNextDigit]);

  const handleToggleSign = useCallback(() => {
    if (display === '0' || display === 'Erro' || display === 'Divisão por zero') return;
    setDisplay((prev) => (prev.startsWith('-') ? prev.slice(1) : `-${prev}`));
  }, [display]);

  const handleUnary = useCallback(
    (kind: 'percent' | 'reciprocal' | 'square' | 'sqrt') => {
      const curr = parseCurrent();
      let nextVal: number | string;
      let exprLabel = '';

      if (kind === 'percent') {
        nextVal = storedValue !== null ? (storedValue * curr) / 100 : curr / 100;
        exprLabel = formatDisplay(String(nextVal));
      } else if (kind === 'reciprocal') {
        if (curr === 0) {
          setDisplay('Divisão por zero');
          setResetOnNextDigit(true);
          return;
        }
        nextVal = 1 / curr;
        exprLabel = `1/(${formatDisplay(display)})`;
      } else if (kind === 'square') {
        nextVal = curr * curr;
        exprLabel = `sqr(${formatDisplay(display)})`;
      } else {
        if (curr < 0) {
          setDisplay('Erro');
          setResetOnNextDigit(true);
          return;
        }
        nextVal = Math.sqrt(curr);
        exprLabel = `√(${formatDisplay(display)})`;
      }

      const formatted = String(Number(Number(nextVal).toPrecision(12)));
      setDisplay(formatted);
      if (pendingOp === null) {
        setExpression(exprLabel);
      }
      setResetOnNextDigit(true);
    },
    [display, parseCurrent, pendingOp, storedValue]
  );

  const handleBinaryOp = useCallback(
    (nextOp: BinaryOp) => {
      const curr = parseCurrent();
      if (storedValue !== null && pendingOp && !resetOnNextDigit) {
        const result = compute(storedValue, curr, pendingOp);
        if (typeof result === 'string') {
          setDisplay(result);
          setStoredValue(null);
          setPendingOp(null);
          setExpression('');
          setResetOnNextDigit(true);
          return;
        }
        const clean = Number(result.toPrecision(12));
        setDisplay(String(clean));
        setStoredValue(clean);
        setExpression(`${formatDisplay(String(clean))} ${opSymbol(nextOp)}`);
      } else {
        setStoredValue(curr);
        setExpression(`${formatDisplay(String(curr))} ${opSymbol(nextOp)}`);
      }
      setPendingOp(nextOp);
      setResetOnNextDigit(true);
    },
    [parseCurrent, pendingOp, resetOnNextDigit, storedValue]
  );

  const handleEquals = useCallback(() => {
    if (storedValue === null || !pendingOp) {
      return;
    }
    const curr = parseCurrent();
    const result = compute(storedValue, curr, pendingOp);
    const fullExpr = `${formatDisplay(String(storedValue))} ${opSymbol(pendingOp)} ${formatDisplay(String(curr))} =`;
    if (typeof result === 'string') {
      setDisplay(result);
      setExpression(fullExpr);
      setStoredValue(null);
      setPendingOp(null);
      setResetOnNextDigit(true);
      return;
    }
    const cleanStr = String(Number(result.toPrecision(12)));
    setDisplay(cleanStr);
    setExpression(fullExpr);
    setHistory((prev) => [{ expression: fullExpr, result: cleanStr }, ...prev].slice(0, 30));
    setStoredValue(null);
    setPendingOp(null);
    setResetOnNextDigit(true);
  }, [parseCurrent, pendingOp, storedValue]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key >= '0' && e.key <= '9') {
        e.preventDefault();
        inputDigit(e.key);
      } else if (e.key === ',' || e.key === '.') {
        e.preventDefault();
        inputDecimal();
      } else if (e.key === '+' || e.key === '-' || e.key === '*' || e.key === '/') {
        e.preventDefault();
        handleBinaryOp(e.key as BinaryOp);
      } else if (e.key === 'Enter' || e.key === '=') {
        e.preventDefault();
        handleEquals();
      } else if (e.key === 'Backspace') {
        e.preventDefault();
        handleBackspace();
      } else if (e.key === 'Escape') {
        e.preventDefault();
        handleClearAll();
      } else if (e.key === '%') {
        e.preventDefault();
        handleUnary('percent');
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    handleBackspace,
    handleBinaryOp,
    handleClearAll,
    handleEquals,
    handleUnary,
    inputDecimal,
    inputDigit,
  ]);

  const hasMemory = memory !== null;

  return (
    <div className={styles.root} tabIndex={0}>
      {/* Cabeçalho estilo Windows 11 Calculadora */}
      <div className={styles.topHeader}>
        <div className={styles.topLeft}>
          <button type="button" className={styles.iconBtn} title={t('Standard mode', 'Modo Padrão')}>
            <Navigation20Regular />
          </button>
          <span className={styles.modeTitle}>{t('Standard', 'Padrão')}</span>
          <button
            type="button"
            className={styles.iconBtn}
            title={t('Keep on top', 'Manter na parte superior')}
            disabled
          >
            <PictureInPicture20Regular />
          </button>
        </div>
        <button
          type="button"
          className={styles.iconBtn}
          title={t('History', 'Histórico')}
          onClick={() => setHistoryOpen((prev) => !prev)}
        >
          <History20Regular />
        </button>
      </div>

      {/* Visor */}
      <div className={styles.displayArea}>
        <div className={styles.expressionText}>{expression}</div>
        <div
          className={styles.mainValueText}
          style={{
            fontSize: display.length > 12 ? '28px' : display.length > 9 ? '34px' : '42px',
          }}
        >
          {formatDisplay(display)}
        </div>
      </div>

      {/* Barra de Memória */}
      <div className={styles.memoryRow}>
        <button
          type="button"
          className={styles.memoryBtn}
          disabled={!hasMemory}
          onClick={() => setMemory(null)}
        >
          MC
        </button>
        <button
          type="button"
          className={styles.memoryBtn}
          disabled={!hasMemory}
          onClick={() => {
            if (memory !== null) {
              setDisplay(String(memory));
              setResetOnNextDigit(true);
            }
          }}
        >
          MR
        </button>
        <button
          type="button"
          className={styles.memoryBtn}
          onClick={() => setMemory((prev) => (prev ?? 0) + parseCurrent())}
        >
          M+
        </button>
        <button
          type="button"
          className={styles.memoryBtn}
          onClick={() => setMemory((prev) => (prev ?? 0) - parseCurrent())}
        >
          M−
        </button>
        <button
          type="button"
          className={styles.memoryBtn}
          onClick={() => setMemory(parseCurrent())}
        >
          MS
        </button>
        <button
          type="button"
          className={styles.memoryBtn}
          disabled={!hasMemory}
          title={hasMemory ? `Memória: ${formatDisplay(String(memory))}` : 'Memória vazia'}
        >
          M▾
        </button>
      </div>

      {/* Teclado 4x6 */}
      <div className={styles.keypadGrid}>
        <button type="button" className={styles.keyBtn} onClick={() => handleUnary('percent')}>
          %
        </button>
        <button type="button" className={styles.keyBtn} onClick={handleClearEntry}>
          CE
        </button>
        <button type="button" className={styles.keyBtn} onClick={handleClearAll}>
          C
        </button>
        <button type="button" className={styles.keyBtn} aria-label="Apagar" onClick={handleBackspace}>
          <Backspace20Regular />
        </button>

        <button type="button" className={styles.keyBtn} onClick={() => handleUnary('reciprocal')}>
          ¹/𝑥
        </button>
        <button type="button" className={styles.keyBtn} onClick={() => handleUnary('square')}>
          𝑥²
        </button>
        <button type="button" className={styles.keyBtn} onClick={() => handleUnary('sqrt')}>
          ²√𝑥
        </button>
        <button type="button" className={styles.keyBtn} onClick={() => handleBinaryOp('/')}>
          ÷
        </button>

        <button
          type="button"
          className={`${styles.keyBtn} ${styles.keyNumber}`}
          onClick={() => inputDigit('7')}
        >
          7
        </button>
        <button
          type="button"
          className={`${styles.keyBtn} ${styles.keyNumber}`}
          onClick={() => inputDigit('8')}
        >
          8
        </button>
        <button
          type="button"
          className={`${styles.keyBtn} ${styles.keyNumber}`}
          onClick={() => inputDigit('9')}
        >
          9
        </button>
        <button type="button" className={styles.keyBtn} onClick={() => handleBinaryOp('*')}>
          ×
        </button>

        <button
          type="button"
          className={`${styles.keyBtn} ${styles.keyNumber}`}
          onClick={() => inputDigit('4')}
        >
          4
        </button>
        <button
          type="button"
          className={`${styles.keyBtn} ${styles.keyNumber}`}
          onClick={() => inputDigit('5')}
        >
          5
        </button>
        <button
          type="button"
          className={`${styles.keyBtn} ${styles.keyNumber}`}
          onClick={() => inputDigit('6')}
        >
          6
        </button>
        <button type="button" className={styles.keyBtn} onClick={() => handleBinaryOp('-')}>
          −
        </button>

        <button
          type="button"
          className={`${styles.keyBtn} ${styles.keyNumber}`}
          onClick={() => inputDigit('1')}
        >
          1
        </button>
        <button
          type="button"
          className={`${styles.keyBtn} ${styles.keyNumber}`}
          onClick={() => inputDigit('2')}
        >
          2
        </button>
        <button
          type="button"
          className={`${styles.keyBtn} ${styles.keyNumber}`}
          onClick={() => inputDigit('3')}
        >
          3
        </button>
        <button type="button" className={styles.keyBtn} onClick={() => handleBinaryOp('+')}>
          +
        </button>

        <button
          type="button"
          className={`${styles.keyBtn} ${styles.keyNumber}`}
          onClick={handleToggleSign}
        >
          +/−
        </button>
        <button
          type="button"
          className={`${styles.keyBtn} ${styles.keyNumber}`}
          onClick={() => inputDigit('0')}
        >
          0
        </button>
        <button
          type="button"
          className={`${styles.keyBtn} ${styles.keyNumber}`}
          onClick={inputDecimal}
        >
          ,
        </button>
        <button
          type="button"
          className={`${styles.keyBtn} ${styles.keyEquals}`}
          onClick={handleEquals}
        >
          =
        </button>
      </div>

      {/* Painel de Histórico em memória */}
      {historyOpen && (
        <div className={styles.historyOverlay}>
          <div className={styles.historyHeader}>
            <span>Histórico</span>
            <button
              type="button"
              className={styles.memoryBtn}
              onClick={() => setHistory([])}
              disabled={history.length === 0}
            >
              Limpar
            </button>
          </div>
          <div className={styles.historyList}>
            {history.length === 0 ? (
              <span style={{ fontSize: '12px', color: '#6B7280' }}>
                Ainda não há histórico.
              </span>
            ) : (
              history.map((item, idx) => (
                <button
                  key={`${item.expression}-${idx}`}
                  type="button"
                  className={styles.historyItem}
                  onClick={() => {
                    setDisplay(item.result);
                    setExpression(item.expression);
                    setResetOnNextDigit(true);
                    setHistoryOpen(false);
                  }}
                >
                  <span style={{ fontSize: '11px', color: '#6B7280' }}>
                    {item.expression}
                  </span>
                  <span style={{ fontSize: '16px', fontWeight: 600, color: '#111827' }}>
                    {formatDisplay(item.result)}
                  </span>
                </button>
              ))
            )}
          </div>
        </div>
      )}
    </div>
  );
}
