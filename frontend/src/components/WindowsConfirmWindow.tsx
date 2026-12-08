import { useEffect, useState, type ReactNode } from 'react';
import { Button, makeStyles } from '@fluentui/react-components';
import { Dismiss16Regular, Warning24Filled } from '@fluentui/react-icons';

interface WindowsConfirmWindowProps {
  open: boolean;
  title: string;
  message: ReactNode;
  confirmLabel: string;
  cancelLabel: string;
  busy?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}

const useStyles = makeStyles({
  window: {
    position: 'fixed',
    zIndex: 950,
    width: 'min(420px, calc(100vw - 32px))',
    display: 'flex',
    flexDirection: 'column',
    backgroundColor: '#ffffff',
    border: '1px solid #9ca3af',
    borderRadius: '6px',
    boxShadow: '0 14px 36px rgba(15, 23, 42, 0.25)',
    overflow: 'hidden',
    fontFamily: "'Segoe UI', system-ui, -apple-system, sans-serif",
  },
  titleBar: {
    height: '30px',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between',
    padding: '0 6px 0 12px',
    backgroundColor: '#ffffff',
    borderBottom: '1px solid #e5e7eb',
    userSelect: 'none',
    cursor: 'default',
  },
  titleText: {
    fontSize: '12px',
    fontWeight: 600,
    color: '#111827',
  },
  body: {
    display: 'flex',
    alignItems: 'flex-start',
    gap: '12px',
    padding: '18px 18px 16px',
    fontSize: '13px',
    lineHeight: '1.45',
    color: '#1f2937',
  },
  footer: {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'flex-end',
    gap: '8px',
    padding: '10px 14px',
    backgroundColor: '#f3f4f6',
    borderTop: '1px solid #e5e7eb',
  },
});

export function WindowsConfirmWindow({
  open,
  title,
  message,
  confirmLabel,
  cancelLabel,
  busy = false,
  onConfirm,
  onCancel,
}: WindowsConfirmWindowProps) {
  const styles = useStyles();
  const [pos, setPos] = useState({ x: 240, y: 180 });
  const [drag, setDrag] = useState<{
    startX: number;
    startY: number;
    origX: number;
    origY: number;
  } | null>(null);

  useEffect(() => {
    if (!open) return;
    const baseWidth = Math.min(420, window.innerWidth - 32);
    const baseX = Math.max(16, Math.round((window.innerWidth - baseWidth) / 2));
    const baseY = Math.max(32, Math.round((window.innerHeight - 190) / 2));
    setPos({ x: baseX, y: baseY });
  }, [open]);

  useEffect(() => {
    if (!drag) return;
    const onMove = (e: PointerEvent) => {
      const nextX = Math.max(
        8,
        Math.min(window.innerWidth - 180, drag.origX + (e.clientX - drag.startX))
      );
      const nextY = Math.max(
        8,
        Math.min(window.innerHeight - 80, drag.origY + (e.clientY - drag.startY))
      );
      setPos({ x: nextX, y: nextY });
    };
    const onUp = () => setDrag(null);
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
    };
  }, [drag]);

  if (!open) {
    return null;
  }

  return (
    <div
      role="dialog"
      aria-label={title}
      className={styles.window}
      style={{ left: `${pos.x}px`, top: `${pos.y}px` }}
      onPointerDown={(e) => e.stopPropagation()}
      onClick={(e) => e.stopPropagation()}
    >
      <div
        className={styles.titleBar}
        onPointerDown={(e) => {
          if (e.button !== 0) return;
          setDrag({
            startX: e.clientX,
            startY: e.clientY,
            origX: pos.x,
            origY: pos.y,
          });
        }}
      >
        <span className={styles.titleText}>{title}</span>
        <Button
          appearance="subtle"
          size="small"
          icon={<Dismiss16Regular />}
          disabled={busy}
          aria-label={cancelLabel}
          onPointerDown={(e) => e.stopPropagation()}
          onClick={onCancel}
        />
      </div>

      <div className={styles.body}>
        <Warning24Filled style={{ color: '#d97706', flexShrink: 0, marginTop: '2px' }} />
        <div>{message}</div>
      </div>

      <div className={styles.footer}>
        <Button
          appearance="primary"
          size="small"
          disabled={busy}
          onClick={onConfirm}
        >
          {confirmLabel}
        </Button>
        <Button
          appearance="secondary"
          size="small"
          disabled={busy}
          onClick={onCancel}
        >
          {cancelLabel}
        </Button>
      </div>
    </div>
  );
}
