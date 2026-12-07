import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Button,
  Dialog,
  DialogActions,
  DialogBody,
  DialogContent,
  DialogSurface,
  DialogTitle,
  Input,
  Menu,
  MenuDivider,
  MenuItem,
  MenuItemCheckbox,
  MenuList,
  MenuPopover,
  MenuTrigger,
  MessageBar,
  MessageBarBody,
  Text,
  Tooltip,
  makeStyles,
  tokens,
} from '@fluentui/react-components';
import {
  ArrowUndo16Regular,
  ClipboardPaste16Regular,
  Copy16Regular,
  Cut16Regular,
  Dismiss16Regular,
  Document16Regular,
  FolderOpen16Regular,
  Save16Regular,
  Search16Regular,
  Settings16Regular,
} from '@fluentui/react-icons';
import {
  readServerTextFile,
  saveServerTextFile,
  type NotepadLineEnding,
} from '../../services/notepadService';

const useStyles = makeStyles({
  root: {
    display: 'flex',
    flexDirection: 'column',
    height: '100%',
    width: '100%',
    backgroundColor: '#ffffff',
    color: '#1b1b1b',
  },
  menuBar: {
    height: '38px',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between',
    padding: '0 8px',
    backgroundColor: '#f8f9fa',
    borderBottom: `1px solid ${tokens.colorNeutralStroke2}`,
    flexShrink: 0,
    userSelect: 'none',
  },
  menuLeft: {
    display: 'flex',
    alignItems: 'center',
    gap: '2px',
  },
  menuRight: {
    display: 'flex',
    alignItems: 'center',
    gap: '6px',
  },
  menuButton: {
    minWidth: 'auto',
    height: '28px',
    padding: '0 10px',
    fontWeight: tokens.fontWeightRegular,
    fontSize: '13px',
    color: '#1b1b1b',
  },
  fileBadge: {
    fontSize: '12px',
    color: tokens.colorNeutralForeground3,
    maxWidth: '240px',
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
  },
  findBar: {
    display: 'flex',
    alignItems: 'center',
    gap: '8px',
    padding: '6px 12px',
    backgroundColor: '#f3f4f6',
    borderBottom: `1px solid ${tokens.colorNeutralStroke2}`,
    flexShrink: 0,
  },
  editorWrapper: {
    flex: 1,
    minHeight: 0,
    display: 'flex',
    backgroundColor: '#ffffff',
  },
  textarea: {
    width: '100%',
    height: '100%',
    border: 'none',
    outline: 'none',
    resize: 'none',
    padding: '14px 18px',
    backgroundColor: '#ffffff',
    color: '#1b1b1b',
    fontFamily: "'Consolas', 'Cascadia Mono', 'Segoe UI', monospace",
    lineHeight: '1.5',
    boxSizing: 'border-box',
  },
  statusBar: {
    height: '26px',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between',
    padding: '0 14px',
    backgroundColor: '#f8f9fa',
    borderTop: `1px solid ${tokens.colorNeutralStroke2}`,
    fontSize: '12px',
    color: '#525252',
    flexShrink: 0,
    userSelect: 'none',
  },
  statusGroup: {
    display: 'flex',
    alignItems: 'center',
    gap: '16px',
  },
  statusDivider: {
    height: '12px',
    width: '1px',
    backgroundColor: tokens.colorNeutralStroke2,
  },
  statusClickable: {
    cursor: 'pointer',
    ':hover': {
      color: '#1b1b1b',
    },
  },
});

function computeCursorPosition(text: string, selectionStart: number) {
  const before = text.slice(0, selectionStart);
  const lines = before.split('\n');
  const line = lines.length;
  const col = (lines[lines.length - 1]?.length ?? 0) + 1;
  return { line, col };
}

export interface NotepadViewProps {
  initialFile?: { path: string; nonce: number } | null;
}

export function NotepadView({ initialFile }: NotepadViewProps) {
  const styles = useStyles();
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [content, setContent] = useState('');
  const [fileName, setFileName] = useState('Sem título');
  const [serverPath, setServerPath] = useState<string | null>(null);
  const [isDirty, setIsDirty] = useState(false);

  const [cursor, setCursor] = useState({ line: 1, col: 1 });
  const [wordWrap, setWordWrap] = useState(true);
  const [showStatusBar, setShowStatusBar] = useState(true);
  const [zoom, setZoom] = useState(100);
  const [lineEnding, setLineEnding] = useState<NotepadLineEnding>('LF');

  const [showFindBar, setShowFindBar] = useState(false);
  const [findQuery, setFindQuery] = useState('');

  const [serverDialogMode, setServerDialogMode] = useState<'open' | 'save' | null>(null);
  const [serverPathInput, setServerPathInput] = useState('/var/lib/opnserver/');
  const [serverBusy, setServerBusy] = useState(false);
  const [feedback, setFeedback] = useState<{
    intent: 'info' | 'success' | 'error';
    text: string;
  } | null>(null);

  const [confirmDiscardOpen, setConfirmDiscardOpen] = useState(false);

  useEffect(() => {
    if (!initialFile?.path) {
      return;
    }
    let cancelled = false;
    async function loadInitialServerFile(filePath: string) {
      setServerBusy(true);
      setFeedback(null);
      try {
        const res = await readServerTextFile(filePath);
        if (cancelled) {
          return;
        }
        setContent(res.content.replace(/\r\n/g, '\n'));
        setFileName(res.name || filePath.split('/').pop() || 'arquivo');
        setServerPath(res.path);
        setLineEnding(res.lineEnding || 'LF');
        setIsDirty(false);
        setCursor({ line: 1, col: 1 });
      } catch (err) {
        if (!cancelled) {
          setFeedback({
            intent: 'error',
            text:
              err instanceof Error
                ? err.message
                : `Não foi possível abrir '${filePath}'.`,
          });
        }
      } finally {
        if (!cancelled) {
          setServerBusy(false);
        }
      }
    }
    void loadInitialServerFile(initialFile.path);
    return () => {
      cancelled = true;
    };
  }, [initialFile?.path, initialFile?.nonce]);

  const updateCursorFromElement = useCallback((el: HTMLTextAreaElement | null, text: string) => {
    if (!el) {
      return;
    }
    setCursor(computeCursorPosition(text, el.selectionStart ?? 0));
  }, []);

  const resetDocument = useCallback(() => {
    setContent('');
    setFileName('Sem título');
    setServerPath(null);
    setIsDirty(false);
    setCursor({ line: 1, col: 1 });
    setFeedback(null);
    setTimeout(() => textareaRef.current?.focus(), 0);
  }, []);

  const handleNewDocument = useCallback(() => {
    if (isDirty) {
      setConfirmDiscardOpen(true);
      return;
    }
    resetDocument();
  }, [isDirty, resetDocument]);

  const handleDownloadLocal = useCallback(() => {
    const normalized =
      lineEnding === 'CRLF'
        ? content.replace(/\r?\n/g, '\r\n')
        : content.replace(/\r\n/g, '\n');
    const blob = new Blob([normalized], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = fileName === 'Sem título' ? 'documento.txt' : fileName;
    link.click();
    URL.revokeObjectURL(url);
    setIsDirty(false);
  }, [content, fileName, lineEnding]);

  const handleOpenLocalFile = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) {
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const raw = typeof reader.result === 'string' ? reader.result : '';
      const detectedCrlf = raw.includes('\r\n');
      const normalized = raw.replace(/\r\n/g, '\n');
      setContent(normalized);
      setFileName(file.name);
      setServerPath(null);
      setLineEnding(detectedCrlf ? 'CRLF' : 'LF');
      setIsDirty(false);
      setCursor({ line: 1, col: 1 });
      setFeedback(null);
    };
    reader.readAsText(file, 'utf-8');
    event.target.value = '';
  };

  const handleServerOpen = async () => {
    const trimmed = serverPathInput.trim();
    if (!trimmed) {
      return;
    }
    setServerBusy(true);
    setFeedback(null);
    try {
      const res = await readServerTextFile(trimmed);
      setContent(res.content.replace(/\r\n/g, '\n'));
      setFileName(res.name || trimmed.split('/').pop() || 'arquivo');
      setServerPath(res.path);
      setLineEnding(res.lineEnding || 'LF');
      setIsDirty(false);
      setCursor({ line: 1, col: 1 });
      setServerDialogMode(null);
    } catch (err) {
      setFeedback({
        intent: 'error',
        text:
          err instanceof Error
            ? err.message
            : 'Falha ao abrir arquivo no servidor Ubuntu.',
      });
    } finally {
      setServerBusy(false);
    }
  };

  const handleServerSave = async (targetPath: string) => {
    const trimmed = targetPath.trim();
    if (!trimmed) {
      return;
    }
    setServerBusy(true);
    setFeedback(null);
    try {
      const res = await saveServerTextFile({
        path: trimmed,
        content,
        lineEnding,
      });
      setServerPath(res.path);
      setFileName(res.path.split('/').pop() || fileName);
      setIsDirty(false);
      setServerDialogMode(null);
      setFeedback({
        intent: 'success',
        text: `Arquivo salvo no servidor: ${res.path}`,
      });
    } catch (err) {
      setFeedback({
        intent: 'error',
        text:
          err instanceof Error
            ? err.message
            : 'Falha ao gravar arquivo no servidor Ubuntu.',
      });
    } finally {
      setServerBusy(false);
    }
  };

  const handleSave = useCallback(() => {
    if (serverPath) {
      void handleServerSave(serverPath);
      return;
    }
    setServerPathInput(
      fileName !== 'Sem título' ? `/var/lib/opnserver/${fileName}` : '/var/lib/opnserver/'
    );
    setServerDialogMode('save');
  }, [serverPath, fileName]);

  const handleInsertDateTime = useCallback(() => {
    const el = textareaRef.current;
    if (!el) {
      return;
    }
    const now = new Date();
    const formatted = `${now.toLocaleTimeString('pt-BR', {
      hour: '2-digit',
      minute: '2-digit',
    })} ${now.toLocaleDateString('pt-BR')}`;
    const start = el.selectionStart ?? content.length;
    const end = el.selectionEnd ?? content.length;
    const next = content.slice(0, start) + formatted + content.slice(end);
    setContent(next);
    setIsDirty(true);
    setTimeout(() => {
      el.focus();
      const pos = start + formatted.length;
      el.setSelectionRange(pos, pos);
      updateCursorFromElement(el, next);
    }, 0);
  }, [content, updateCursorFromElement]);

  const handleFindNext = useCallback(() => {
    const el = textareaRef.current;
    if (!el || !findQuery) {
      return;
    }
    const lowerContent = content.toLowerCase();
    const lowerQuery = findQuery.toLowerCase();
    const startFrom = (el.selectionEnd ?? 0) < content.length ? (el.selectionEnd ?? 0) : 0;
    let index = lowerContent.indexOf(lowerQuery, startFrom);
    if (index === -1 && startFrom > 0) {
      index = lowerContent.indexOf(lowerQuery, 0);
    }
    if (index !== -1) {
      el.focus();
      el.setSelectionRange(index, index + findQuery.length);
      updateCursorFromElement(el, content);
    }
  }, [content, findQuery, updateCursorFromElement]);

  const handleCopy = async () => {
    const el = textareaRef.current;
    if (!el) return;
    const selected = content.slice(el.selectionStart ?? 0, el.selectionEnd ?? 0);
    if (selected && navigator.clipboard) {
      await navigator.clipboard.writeText(selected).catch(() => {});
    }
  };

  const handleCut = async () => {
    const el = textareaRef.current;
    if (!el) return;
    const start = el.selectionStart ?? 0;
    const end = el.selectionEnd ?? 0;
    if (start === end) return;
    const selected = content.slice(start, end);
    if (navigator.clipboard) {
      await navigator.clipboard.writeText(selected).catch(() => {});
    }
    const next = content.slice(0, start) + content.slice(end);
    setContent(next);
    setIsDirty(true);
    setTimeout(() => {
      el.focus();
      el.setSelectionRange(start, start);
      updateCursorFromElement(el, next);
    }, 0);
  };

  const handlePaste = async () => {
    const el = textareaRef.current;
    if (!el || !navigator.clipboard) return;
    const clip = await navigator.clipboard.readText().catch(() => '');
    if (!clip) return;
    const start = el.selectionStart ?? content.length;
    const end = el.selectionEnd ?? content.length;
    const next = content.slice(0, start) + clip + content.slice(end);
    setContent(next);
    setIsDirty(true);
    setTimeout(() => {
      el.focus();
      const pos = start + clip.length;
      el.setSelectionRange(pos, pos);
      updateCursorFromElement(el, next);
    }, 0);
  };

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'f') {
        event.preventDefault();
        setShowFindBar(true);
      } else if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 's') {
        event.preventDefault();
        handleSave();
      } else if (event.key === 'F5') {
        event.preventDefault();
        handleInsertDateTime();
      }
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handleInsertDateTime, handleSave]);

  const charCount = content.length;
  const fontSizePx = Math.round((14 * zoom) / 100);

  return (
    <div className={styles.root}>
      <input
        ref={fileInputRef}
        type="file"
        accept=".txt,.conf,.log,.md,.json,.sh,.yml,.yaml,.ini,.env,text/*"
        style={{ display: 'none' }}
        onChange={handleOpenLocalFile}
      />

      {/* Barra de Menus Estilo Windows Notepad (sem guias) */}
      <div className={styles.menuBar}>
        <div className={styles.menuLeft}>
          <Menu>
            <MenuTrigger disableButtonEnhancement>
              <Button appearance="subtle" className={styles.menuButton}>
                Arquivo
              </Button>
            </MenuTrigger>
            <MenuPopover className="opn-mmc-menu-popover">
              <MenuList>
                <MenuItem icon={<Document16Regular />} onClick={handleNewDocument}>
                  Novo
                </MenuItem>
                <MenuItem
                  icon={<FolderOpen16Regular />}
                  onClick={() => fileInputRef.current?.click()}
                >
                  Abrir arquivo local...
                </MenuItem>
                <MenuItem
                  icon={<FolderOpen16Regular />}
                  onClick={() => {
                    setFeedback(null);
                    setServerDialogMode('open');
                  }}
                >
                  Abrir do servidor (Ubuntu)...
                </MenuItem>
                <MenuDivider />
                <MenuItem icon={<Save16Regular />} onClick={handleSave}>
                  Salvar
                </MenuItem>
                <MenuItem
                  icon={<Save16Regular />}
                  onClick={() => {
                    setFeedback(null);
                    setServerDialogMode('save');
                  }}
                >
                  Salvar no servidor como...
                </MenuItem>
                <MenuItem icon={<Save16Regular />} onClick={handleDownloadLocal}>
                  Baixar cópia (.txt)
                </MenuItem>
              </MenuList>
            </MenuPopover>
          </Menu>

          <Menu>
            <MenuTrigger disableButtonEnhancement>
              <Button appearance="subtle" className={styles.menuButton}>
                Editar
              </Button>
            </MenuTrigger>
            <MenuPopover className="opn-mmc-menu-popover">
              <MenuList>
                <MenuItem
                  icon={<ArrowUndo16Regular />}
                  onClick={() => {
                    textareaRef.current?.focus();
                    document.execCommand('undo');
                  }}
                >
                  Desfazer
                </MenuItem>
                <MenuDivider />
                <MenuItem icon={<Cut16Regular />} onClick={() => void handleCut()}>
                  Recortar
                </MenuItem>
                <MenuItem icon={<Copy16Regular />} onClick={() => void handleCopy()}>
                  Copiar
                </MenuItem>
                <MenuItem icon={<ClipboardPaste16Regular />} onClick={() => void handlePaste()}>
                  Colar
                </MenuItem>
                <MenuDivider />
                <MenuItem
                  icon={<Search16Regular />}
                  onClick={() => setShowFindBar((prev) => !prev)}
                >
                  Localizar (Ctrl+F)
                </MenuItem>
                <MenuItem
                  onClick={() => {
                    textareaRef.current?.focus();
                    textareaRef.current?.select();
                  }}
                >
                  Selecionar tudo
                </MenuItem>
                <MenuItem onClick={handleInsertDateTime}>Hora/Data (F5)</MenuItem>
              </MenuList>
            </MenuPopover>
          </Menu>

          <Menu
            checkedValues={{
              viewOptions: [
                ...(wordWrap ? ['wordWrap'] : []),
                ...(showStatusBar ? ['statusBar'] : []),
              ],
            }}
            onCheckedValueChange={(_e, data) => {
              setWordWrap(data.checkedItems.includes('wordWrap'));
              setShowStatusBar(data.checkedItems.includes('statusBar'));
            }}
          >
            <MenuTrigger disableButtonEnhancement>
              <Button appearance="subtle" className={styles.menuButton}>
                Exibir
              </Button>
            </MenuTrigger>
            <MenuPopover className="opn-mmc-menu-popover">
              <MenuList>
                <MenuItem onClick={() => setZoom((z) => Math.min(200, z + 10))}>
                  Ampliar zoom
                </MenuItem>
                <MenuItem onClick={() => setZoom((z) => Math.max(50, z - 10))}>
                  Reduzir zoom
                </MenuItem>
                <MenuItem onClick={() => setZoom(100)}>
                  Restaurar zoom padrão (100%)
                </MenuItem>
                <MenuDivider />
                <MenuItemCheckbox name="viewOptions" value="wordWrap">
                  Quebra automática de linha
                </MenuItemCheckbox>
                <MenuItemCheckbox name="viewOptions" value="statusBar">
                  Barra de status
                </MenuItemCheckbox>
              </MenuList>
            </MenuPopover>
          </Menu>
        </div>

        <div className={styles.menuRight}>
          <Text className={styles.fileBadge} title={serverPath ?? fileName}>
            {fileName}
            {isDirty ? ' *' : ''}
          </Text>
          <Tooltip content="Salvar (Ctrl+S)" relationship="label">
            <Button
              appearance="subtle"
              size="small"
              icon={<Save16Regular />}
              onClick={handleSave}
              aria-label="Salvar"
            />
          </Tooltip>
          <Tooltip content="Alternar quebra de linha (LF / CRLF)" relationship="label">
            <Button
              appearance="subtle"
              size="small"
              icon={<Settings16Regular />}
              onClick={() =>
                setLineEnding((prev) => (prev === 'LF' ? 'CRLF' : 'LF'))
              }
              aria-label="Configurações de fim de linha"
            />
          </Tooltip>
        </div>
      </div>

      {feedback && (
        <MessageBar intent={feedback.intent}>
          <MessageBarBody>{feedback.text}</MessageBarBody>
        </MessageBar>
      )}

      {showFindBar && (
        <div className={styles.findBar}>
          <Search16Regular />
          <Input
            size="small"
            placeholder="Localizar texto..."
            value={findQuery}
            onChange={(_e, data) => setFindQuery(data.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                handleFindNext();
              }
            }}
          />
          <Button size="small" appearance="primary" onClick={handleFindNext}>
            Localizar próxima
          </Button>
          <Button
            size="small"
            appearance="subtle"
            icon={<Dismiss16Regular />}
            onClick={() => setShowFindBar(false)}
            aria-label="Fechar busca"
          />
        </div>
      )}

      {/* Área de edição de texto */}
      <div className={styles.editorWrapper}>
        <textarea
          ref={textareaRef}
          className={styles.textarea}
          value={content}
          spellCheck={false}
          wrap={wordWrap ? 'soft' : 'off'}
          style={{
            fontSize: `${fontSizePx}px`,
            whiteSpace: wordWrap ? 'pre-wrap' : 'pre',
          }}
          placeholder=""
          onChange={(event) => {
            const next = event.target.value;
            setContent(next);
            setIsDirty(true);
            updateCursorFromElement(event.currentTarget, next);
          }}
          onClick={(event) =>
            updateCursorFromElement(event.currentTarget, content)
          }
          onKeyUp={(event) =>
            updateCursorFromElement(event.currentTarget, content)
          }
        />
      </div>

      {/* Barra de status inferior estilo Windows Notepad */}
      {showStatusBar && (
        <div className={styles.statusBar}>
          <div className={styles.statusGroup}>
            <span>
              Ln {cursor.line}, Col {cursor.col}
            </span>
            <span className={styles.statusDivider} />
            <span>
              {charCount} {charCount === 1 ? 'caractere' : 'caracteres'}
            </span>
          </div>
          <div className={styles.statusGroup}>
            <span>{serverPath ?? 'Texto sem formatação'}</span>
            <span className={styles.statusDivider} />
            <span>{zoom}%</span>
            <span className={styles.statusDivider} />
            <span
              className={styles.statusClickable}
              title="Clique para alternar LF / CRLF"
              onClick={() =>
                setLineEnding((prev) => (prev === 'LF' ? 'CRLF' : 'LF'))
              }
            >
              {lineEnding === 'LF' ? 'Unix (LF)' : 'Windows (CRLF)'}
            </span>
            <span className={styles.statusDivider} />
            <span>UTF-8</span>
          </div>
        </div>
      )}

      {/* Diálogo para Abrir / Salvar arquivo no servidor Ubuntu (futuro equivalente nano) */}
      <Dialog
        open={serverDialogMode !== null}
        onOpenChange={(_e, data) => {
          if (!data.open) setServerDialogMode(null);
        }}
      >
        <DialogSurface>
          <DialogBody>
            <DialogTitle>
              {serverDialogMode === 'open'
                ? 'Abrir arquivo no servidor Ubuntu'
                : 'Salvar arquivo no servidor Ubuntu'}
            </DialogTitle>
            <DialogContent>
              <Text size={200} block style={{ marginBottom: '8px' }}>
                Informe o caminho completo do arquivo no servidor (sujeito às permissões
                de diretórios autorizados do backend):
              </Text>
              <Input
                style={{ width: '100%' }}
                value={serverPathInput}
                onChange={(_e, data) => setServerPathInput(data.value)}
                placeholder="/var/lib/opnserver/exemplo.txt"
              />
            </DialogContent>
            <DialogActions>
              <Button
                appearance="secondary"
                onClick={() => setServerDialogMode(null)}
                disabled={serverBusy}
              >
                Cancelar
              </Button>
              {serverDialogMode === 'save' && (
                <Button appearance="secondary" onClick={handleDownloadLocal}>
                  Baixar local (.txt)
                </Button>
              )}
              <Button
                appearance="primary"
                disabled={serverBusy || !serverPathInput.trim()}
                onClick={() => {
                  if (serverDialogMode === 'open') {
                    void handleServerOpen();
                  } else {
                    void handleServerSave(serverPathInput);
                  }
                }}
              >
                {serverDialogMode === 'open' ? 'Abrir' : 'Salvar'}
              </Button>
            </DialogActions>
          </DialogBody>
        </DialogSurface>
      </Dialog>

      {/* Confirmação ao descartar alterações não salvas */}
      <Dialog
        open={confirmDiscardOpen}
        onOpenChange={(_e, data) => {
          if (!data.open) setConfirmDiscardOpen(false);
        }}
      >
        <DialogSurface>
          <DialogBody>
            <DialogTitle>Descartar alterações?</DialogTitle>
            <DialogContent>
              Existem alterações não salvas em &ldquo;{fileName}&rdquo;. Deseja
              descartar e criar um novo documento?
            </DialogContent>
            <DialogActions>
              <Button
                appearance="secondary"
                onClick={() => setConfirmDiscardOpen(false)}
              >
                Cancelar
              </Button>
              <Button
                appearance="primary"
                onClick={() => {
                  setConfirmDiscardOpen(false);
                  resetDocument();
                }}
              >
                Descartar
              </Button>
            </DialogActions>
          </DialogBody>
        </DialogSurface>
      </Dialog>
    </div>
  );
}
