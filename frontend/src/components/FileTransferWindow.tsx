import { useEffect, useState } from 'react';
import { Button, makeStyles } from '@fluentui/react-components';
import {
  ChevronDown16Regular,
  ChevronUp16Regular,
  Dismiss16Regular,
  Pause16Filled,
  Play16Filled,
  Subtract16Regular,
} from '@fluentui/react-icons';
import type { TransferJobStatus } from '../services/explorerService';
import { useI18n } from '../i18n/I18nContext';

interface FileTransferWindowProps {
  job: TransferJobStatus | null;
  visible: boolean;
  onTogglePause: () => void;
  onCancel: () => void;
}

const useStyles = makeStyles({
  window: {
    position: 'fixed',
    zIndex: 940,
    width: 'min(450px, calc(100vw - 32px))',
    display: 'flex',
    flexDirection: 'column',
    backgroundColor: '#ffffff',
    border: '1px solid #9ca3af',
    borderRadius: '8px',
    boxShadow: '0 16px 40px rgba(15, 23, 42, 0.28)',
    overflow: 'hidden',
    fontFamily: "'Segoe UI', system-ui, -apple-system, sans-serif",
  },
  titleBar: {
    height: '30px',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between',
    padding: '0 4px 0 10px',
    backgroundColor: '#f3f3f3',
    borderBottom: '1px solid #e5e7eb',
    userSelect: 'none',
    cursor: 'default',
  },
  titleLeft: {
    display: 'flex',
    alignItems: 'center',
    gap: '8px',
    fontSize: '12px',
    color: '#4b5563',
  },
  titleControls: {
    display: 'flex',
    alignItems: 'center',
    gap: '2px',
  },
  body: {
    padding: '14px 18px 16px',
    display: 'flex',
    flexDirection: 'column',
    gap: '8px',
    backgroundColor: '#ffffff',
  },
  summaryLine: {
    fontSize: '12.5px',
    color: '#1f2937',
    whiteSpace: 'nowrap',
    overflow: 'hidden',
    textOverflow: 'ellipsis',
  },
  linkName: {
    color: '#0067c0',
  },
  percentRow: {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: '12px',
  },
  percentText: {
    fontSize: '19px',
    fontWeight: 400,
    color: '#111827',
    lineHeight: '1.2',
  },
  actionButtons: {
    display: 'flex',
    alignItems: 'center',
    gap: '4px',
  },
  progressTrack: {
    width: '100%',
    height: '15px',
    backgroundColor: '#e6e6e6',
    border: '1px solid #bcbcbc',
    borderRadius: '1px',
    overflow: 'hidden',
    marginTop: '2px',
  },
  progressFill: {
    height: '100%',
    backgroundColor: '#06b025',
    transition: 'width 180ms linear',
  },
  progressFillPaused: {
    backgroundColor: '#d97706',
  },
  footerToggle: {
    display: 'flex',
    flexDirection: 'column',
    backgroundColor: '#f9f9f9',
    borderTop: '1px solid #e5e7eb',
  },
  detailsButton: {
    display: 'flex',
    alignItems: 'center',
    gap: '6px',
    padding: '8px 14px',
    border: 'none',
    backgroundColor: 'transparent',
    color: '#1f2937',
    fontSize: '12px',
    cursor: 'pointer',
    textAlign: 'left',
    ':hover': {
      backgroundColor: '#f0f0f0',
    },
  },
  detailsGrid: {
    padding: '2px 18px 12px',
    display: 'flex',
    flexDirection: 'column',
    gap: '4px',
    fontSize: '12px',
    color: '#374151',
  },
  detailRow: {
    display: 'flex',
    gap: '6px',
    whiteSpace: 'nowrap',
    overflow: 'hidden',
    textOverflow: 'ellipsis',
  },
  detailLabel: {
    color: '#6b7280',
    minWidth: '106px',
  },
});

function formatBytesHuman(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) {
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  }
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

function formatSpeedHuman(bytesPerSec: number): string {
  if (bytesPerSec <= 0) return '0 KB/s';
  if (bytesPerSec < 1024 * 1024) {
    return `${(bytesPerSec / 1024).toFixed(0)} KB/s`;
  }
  return `${(bytesPerSec / (1024 * 1024)).toFixed(1)} MB/s`;
}

export function FileTransferWindow({
  job,
  visible,
  onTogglePause,
  onCancel,
}: FileTransferWindowProps) {
  const styles = useStyles();
  const { t } = useI18n();
  const [detailsOpen, setDetailsOpen] = useState(false);
  const [minimized, setMinimized] = useState(false);
  const [pos, setPos] = useState({ x: 220, y: 160 });
  const [drag, setDrag] = useState<{
    startX: number;
    startY: number;
    origX: number;
    origY: number;
  } | null>(null);

  useEffect(() => {
    if (!visible) return;
    setMinimized(false);
    const baseWidth = Math.min(450, window.innerWidth - 32);
    const baseX = Math.max(16, Math.round((window.innerWidth - baseWidth) / 2));
    const baseY = Math.max(40, Math.round((window.innerHeight - 210) / 2));
    setPos({ x: baseX, y: baseY });
  }, [visible, job?.jobId]);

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

  if (!visible || !job) {
    return null;
  }

  const isPaused = job.status === 'paused';
  const percentText = isPaused
    ? t(`${job.percent}% complete (Paused)`, `${job.percent}% concluído (Pausado)`)
    : t(`${job.percent}% complete`, `${job.percent}% concluído`);

  const actionVerb =
    job.operation === 'cut'
      ? t('Moving', 'Movendo')
      : t('Copying', 'Copiando');

  const itemCountLabel =
    job.totalItems === 1
      ? t('1 item', '1 item')
      : t(`${job.totalItems} items`, `${job.totalItems} itens`);

  const remainingFiles = Math.max(0, job.totalFiles - job.completedFiles);
  const remainingBytes = Math.max(0, job.totalBytes - job.copiedBytes);

  const etaText = (() => {
    if (isPaused) return t('Paused', 'Pausado');
    if (job.etaSeconds <= 1) return t('About 1 second', 'Cerca de 1 segundo');
    if (job.etaSeconds < 60) {
      return t(
        `About ${Math.ceil(job.etaSeconds)} seconds`,
        `Cerca de ${Math.ceil(job.etaSeconds)} segundos`
      );
    }
    const mins = Math.ceil(job.etaSeconds / 60);
    return mins === 1
      ? t('About 1 minute', 'Cerca de 1 minuto')
      : t(`About ${mins} minutes`, `Cerca de ${mins} minutos`);
  })();

  return (
    <div
      role="dialog"
      aria-label={percentText}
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
        <div className={styles.titleLeft}>
          <svg width="15" height="15" viewBox="0 0 16 16" style={{ flexShrink: 0 }}>
            <circle cx="8" cy="8" r="6.8" fill="#ffffff" stroke="#9ca3af" strokeWidth="1" />
            <polyline points="8,4 8,8 10.8,9.5" fill="none" stroke="#4b5563" strokeWidth="1.2" strokeLinecap="round" />
          </svg>
          <span>{percentText}</span>
        </div>
        <div className={styles.titleControls}>
          <Button
            appearance="subtle"
            size="small"
            icon={<Subtract16Regular />}
            aria-label={t('Minimize', 'Minimizar')}
            onPointerDown={(e) => e.stopPropagation()}
            onClick={() => setMinimized((prev) => !prev)}
          />
          <Button
            appearance="subtle"
            size="small"
            icon={<Dismiss16Regular />}
            aria-label={t('Cancel', 'Cancelar')}
            onPointerDown={(e) => e.stopPropagation()}
            onClick={onCancel}
          />
        </div>
      </div>

      {!minimized && (
        <>
          <div className={styles.body}>
            <div className={styles.summaryLine}>
              {actionVerb} {itemCountLabel} {t('from', 'de')}{' '}
              <span className={styles.linkName}>{job.sourceDirName}</span>{' '}
              {t('to', 'para')}{' '}
              <span className={styles.linkName}>{job.destinationDirName}</span>
            </div>

            <div className={styles.percentRow}>
              <span className={styles.percentText}>{percentText}</span>
              <div className={styles.actionButtons}>
                <Button
                  appearance="subtle"
                  size="small"
                  icon={isPaused ? <Play16Filled /> : <Pause16Filled />}
                  title={isPaused ? t('Resume', 'Retomar') : t('Pause', 'Pausar')}
                  aria-label={isPaused ? t('Resume', 'Retomar') : t('Pause', 'Pausar')}
                  onClick={onTogglePause}
                />
                <Button
                  appearance="subtle"
                  size="small"
                  icon={<Dismiss16Regular />}
                  title={t('Cancel', 'Cancelar')}
                  aria-label={t('Cancel', 'Cancelar')}
                  onClick={onCancel}
                />
              </div>
            </div>

            <div className={styles.progressTrack} aria-valuenow={job.percent} aria-valuemin={0} aria-valuemax={100} role="progressbar">
              <div
                className={`${styles.progressFill} ${isPaused ? styles.progressFillPaused : ''}`}
                style={{ width: `${job.percent}%` }}
              />
            </div>
          </div>

          <div className={styles.footerToggle}>
            <button
              type="button"
              className={styles.detailsButton}
              onClick={() => setDetailsOpen((prev) => !prev)}
            >
              {detailsOpen ? <ChevronUp16Regular /> : <ChevronDown16Regular />}
              <span>
                {detailsOpen
                  ? t('Fewer details', 'Menos detalhes')
                  : t('More details', 'Mais detalhes')}
              </span>
            </button>

            {detailsOpen && (
              <div className={styles.detailsGrid}>
                <div className={styles.detailRow}>
                  <span className={styles.detailLabel}>{t('Name:', 'Nome:')}</span>
                  <span>{job.currentItemName}</span>
                </div>
                <div className={styles.detailRow}>
                  <span className={styles.detailLabel}>{t('Speed:', 'Velocidade:')}</span>
                  <span>{formatSpeedHuman(job.speedBytesPerSec)}</span>
                </div>
                <div className={styles.detailRow}>
                  <span className={styles.detailLabel}>{t('Time remaining:', 'Tempo restante:')}</span>
                  <span>{etaText}</span>
                </div>
                <div className={styles.detailRow}>
                  <span className={styles.detailLabel}>{t('Items remaining:', 'Itens restantes:')}</span>
                  <span>
                    {remainingFiles} ({formatBytesHuman(remainingBytes)})
                  </span>
                </div>
              </div>
            )}
          </div>
        </>
      )}
    </div>
  );
}
