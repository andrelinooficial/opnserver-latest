import { useEffect, useState } from 'react';
import {
  Button,
  Dialog,
  DialogBody,
  DialogContent,
  DialogSurface,
  Input,
  MessageBar,
  MessageBarBody,
  Text,
  makeStyles,
} from '@fluentui/react-components';
import { Dismiss20Regular } from '@fluentui/react-icons';
import { Win11FolderIcon } from './Win11FolderIcon';
import { createExplorerFolder } from '../services/explorerService';
import { useI18n } from '../i18n/I18nContext';

interface NewFolderDialogProps {
  open: boolean;
  parentPath: string;
  onClose: () => void;
  onCreated?: (createdPath: string, folderName: string) => void;
}

const useStyles = makeStyles({
  surface: {
    width: 'min(360px, calc(100vw - 32px))',
    padding: '16px 18px',
    borderRadius: '8px',
  },
  header: {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: '12px',
  },
  titleGroup: {
    display: 'flex',
    alignItems: 'center',
    gap: '8px',
  },
  body: {
    display: 'flex',
    flexDirection: 'column',
    gap: '10px',
    padding: 0,
  },
  footer: {
    display: 'flex',
    justifyContent: 'flex-end',
    marginTop: '4px',
  },
});

export function NewFolderDialog({
  open,
  parentPath,
  onClose,
  onCreated,
}: NewFolderDialogProps) {
  const styles = useStyles();
  const { t } = useI18n();
  const [folderName, setFolderName] = useState(() => t('New folder', 'Nova pasta'));
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      setFolderName(t('New folder', 'Nova pasta'));
      setError(null);
      setSubmitting(false);
    }
  }, [open, t]);

  async function handleConfirm() {
    const trimmed = folderName.trim();
    if (!trimmed) {
      setError(t('Enter the folder name.', 'Informe o nome da pasta.'));
      return;
    }
    if (trimmed.includes('/') || trimmed.includes('\\') || trimmed === '..' || trimmed === '.') {
      setError(t('Invalid folder name.', 'Nome de pasta inválido.'));
      return;
    }

    setSubmitting(true);
    setError(null);
    try {
      const res = await createExplorerFolder({
        parentPath,
        folderName: trimmed,
      });
      onCreated?.(res.path, res.name);
      onClose();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : t('Could not create folder.', 'Não foi possível criar a pasta.')
      );
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(_e, data) => {
        if (!data.open && !submitting) {
          onClose();
        }
      }}
    >
      <DialogSurface
        className={styles.surface}
        onClick={(e) => e.stopPropagation()}
      >
        <DialogBody style={{ display: 'block' }}>
          <div className={styles.header}>
            <div className={styles.titleGroup}>
              <Win11FolderIcon size={20} />
              <Text size={300} weight="semibold">
                {t('Create new folder', 'Criar nova pasta')}
              </Text>
            </div>
            <Button
              appearance="subtle"
              size="small"
              icon={<Dismiss20Regular />}
              aria-label={t('Close', 'Fechar')}
              disabled={submitting}
              onClick={onClose}
            />
          </div>

          <DialogContent className={styles.body}>
            <Input
              autoFocus
              value={folderName}
              placeholder={t('Folder name', 'Nome da pasta')}
              disabled={submitting}
              onChange={(_e, data) => setFolderName(data.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  void handleConfirm();
                }
              }}
            />

            {error && (
              <MessageBar intent="error">
                <MessageBarBody>{error}</MessageBarBody>
              </MessageBar>
            )}

            <div className={styles.footer}>
              <Button
                appearance="primary"
                disabled={submitting || !folderName.trim()}
                onClick={() => void handleConfirm()}
              >
                OK
              </Button>
            </div>
          </DialogContent>
        </DialogBody>
      </DialogSurface>
    </Dialog>
  );
}
