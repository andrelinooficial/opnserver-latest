import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Button,
  Checkbox,
  Dialog,
  DialogActions,
  DialogBody,
  DialogContent,
  DialogSurface,
  DialogTitle,
  Divider,
  Menu,
  MenuDivider,
  MenuItem,
  MenuItemCheckbox,
  MenuItemRadio,
  MenuList,
  MenuPopover,
  MenuTrigger,
  MessageBar,
  MessageBarBody,
  Spinner,
  Table,
  TableBody,
  TableCell,
  TableHeader,
  TableHeaderCell,
  TableRow,
  Text,
  makeStyles,
  tokens,
} from '@fluentui/react-components';
import {
  AddCircle20Regular,
  ArrowClockwise20Regular,
  ArrowLeft20Regular,
  ArrowRight20Regular,
  ArrowSort20Regular,
  ArrowUp20Regular,
  ChevronDown16Regular,
  ChevronRight16Regular,
  ClipboardPaste20Regular,
  Copy20Regular,
  Cut20Regular,
  Delete20Regular,
  Desktop20Regular,
  Folder20Regular,
  Grid20Regular,
  LayoutRowTwo20Regular,
  List20Regular,
  MoreHorizontal20Regular,
  PanelRight20Regular,
  Rename20Regular,
  Search20Regular,
  Server20Filled,
  Server20Regular,
  Share20Regular,
} from '@fluentui/react-icons';
import { Win11FolderIcon } from '../../components/Win11FolderIcon';
import { WinTrashIcon } from '../../components/WinTrashIcon';
import { ModuleIcon } from '../../components/ModuleIcon';
import { useAuth } from '../../hooks/useAuth';
import { useDesktopState } from '../../hooks/useDesktopState';
import { useI18n } from '../../i18n/I18nContext';
import {
  OPN_MODULES,
  getModuleTitle,
  type OpnModuleDefinition,
  type OpnModuleId,
} from '../registry';
import {
  cancelTransfer,
  createExplorerFolder,
  deleteExplorerEntry,
  deleteTrashEntry,
  emptyTrash,
  fetchExplorerDirectory,
  fetchFileServerOverview,
  fetchLinuxDisks,
  fetchTransferStatus,
  fetchUserFolder,
  listTrashEntries,
  renameExplorerEntry,
  restoreTrashEntries,
  startExplorerTransfer,
  togglePauseTransfer,
  type ExplorerClipboardOperation,
  type ExplorerEntry,
  type FileServerOverviewResponse,
  type LinuxDiskInfo,
  type SmbShareInfo,
  type TransferJobStatus,
  type TrashEntry,
  type UserFolderKey,
} from '../../services/explorerService';
import { saveServerTextFile } from '../../services/notepadService';
import { Win11TextFileIcon } from '../../components/Win11TextFileIcon';
import { WindowsConfirmWindow } from '../../components/WindowsConfirmWindow';
import { FileTransferWindow } from '../../components/FileTransferWindow';
import { EntryPropertiesWindow } from '../../components/EntryPropertiesWindow';

export type ExplorerSection =
  | 'this-pc'
  | 'desktop'
  | 'directory'
  | 'fileserver'
  | 'trash';
export type ExplorerViewMode = 'details' | 'large-icons';

const EXPLORER_VIEW_MODE_STORAGE_KEY = 'opnserver.explorer.viewMode.v1';
const EXPLORER_MEDIA_FOLDERS_STORAGE_KEY = 'opnserver.explorer.showMediaUserFolders.v1';
const HIDDEN_MEDIA_USER_FOLDER_NAMES = new Set([
  'downloads',
  'imagens',
  'pictures',
  'vídeos',
  'videos',
]);

function loadStoredExplorerViewMode(): ExplorerViewMode {
  try {
    const saved = window.localStorage.getItem(EXPLORER_VIEW_MODE_STORAGE_KEY);
    return saved === 'large-icons' || saved === 'details' ? saved : 'details';
  } catch {
    return 'details';
  }
}

function loadStoredShowMediaUserFolders(): boolean {
  try {
    return window.localStorage.getItem(EXPLORER_MEDIA_FOLDERS_STORAGE_KEY) === 'true';
  } catch {
    return false;
  }
}

interface ExplorerViewProps {
  initialSection?: 'this-pc' | 'fileserver';
  launchSection?: {
    section: ExplorerSection;
    path?: string;
    nonce: number;
  } | null;
  onOpenModule?: (
    moduleId: OpnModuleId,
    launchParams?: { filePath?: string }
  ) => void;
  onLocationChange?: (label: string) => void;
}

const TEXT_EDITABLE_EXTENSIONS = new Set([
  'txt',
  'log',
  'conf',
  'cfg',
  'ini',
  'md',
  'json',
  'yml',
  'yaml',
  'sh',
  'env',
  'csv',
  'xml',
  'service',
  'toml',
]);

function isTextEditableFile(fileName: string): boolean {
  const dotIdx = fileName.lastIndexOf('.');
  if (dotIdx <= 0 || dotIdx === fileName.length - 1) {
    return false;
  }
  const ext = fileName.slice(dotIdx + 1).toLowerCase();
  return TEXT_EDITABLE_EXTENSIONS.has(ext);
}

const useStyles = makeStyles({
  root: {
    display: 'flex',
    flexDirection: 'column',
    height: '100%',
    minHeight: 0,
    backgroundColor: tokens.colorNeutralBackground1,
  },
  addressRow: {
    display: 'flex',
    alignItems: 'center',
    gap: '8px',
    padding: '8px 12px',
    backgroundColor: '#F3F3F3',
    borderBottom: '1px solid #E5E5E5',
  },
  navButtons: {
    display: 'flex',
    alignItems: 'center',
    gap: '2px',
    flexShrink: 0,
  },
  addressBar: {
    position: 'relative',
    flex: 1,
    minWidth: 0,
    height: '34px',
    display: 'flex',
    alignItems: 'center',
    gap: '6px',
    padding: '0 10px',
    backgroundColor: '#FFFFFF',
    border: '1px solid #E0E0E0',
    borderRadius: '6px',
    overflow: 'hidden',
  },
  addressProgressFill: {
    position: 'absolute',
    left: 0,
    top: 0,
    bottom: 0,
    backgroundColor: 'rgba(134, 239, 172, 0.45)',
    borderBottom: '2px solid #22C55E',
    pointerEvents: 'none',
    transitionProperty: 'width',
    transitionDuration: '140ms',
    transitionTimingFunction: 'ease-out',
    zIndex: 0,
  },
  addressBarContent: {
    position: 'relative',
    zIndex: 1,
    display: 'flex',
    alignItems: 'center',
    gap: '6px',
    minWidth: 0,
    flex: 1,
  },
  addressSeparator: {
    color: '#6B7280',
    display: 'inline-flex',
    alignItems: 'center',
    flexShrink: 0,
  },
  addressCrumb: {
    display: 'inline-flex',
    alignItems: 'center',
    height: '24px',
    padding: '0 6px',
    border: 'none',
    borderRadius: '4px',
    backgroundColor: 'transparent',
    cursor: 'pointer',
    fontSize: '12px',
    fontFamily: tokens.fontFamilyBase,
    color: tokens.colorNeutralForeground1,
    whiteSpace: 'nowrap',
    ':hover': {
      backgroundColor: '#F3F4F6',
    },
  },
  addressCrumbCurrent: {
    fontWeight: 600,
  },
  searchBox: {
    width: '270px',
    height: '34px',
    display: 'flex',
    alignItems: 'center',
    gap: '6px',
    padding: '0 10px',
    backgroundColor: '#FFFFFF',
    border: '1px solid #E0E0E0',
    borderRadius: '6px',
    flexShrink: 0,
    ':focus-within': {
      border: '1px solid #0078D4',
    },
  },
  searchNativeInput: {
    flex: 1,
    minWidth: 0,
    border: 'none',
    outline: 'none',
    backgroundColor: 'transparent',
    fontSize: '13px',
    color: tokens.colorNeutralForeground1,
    fontFamily: tokens.fontFamilyBase,
  },
  searchIcon: {
    color: '#6B7280',
    display: 'inline-flex',
    alignItems: 'center',
    flexShrink: 0,
  },
  commandBar: {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between',
    padding: '8px 16px',
    minHeight: '46px',
    backgroundColor: '#FFFFFF',
    borderBottom: '1px solid #E5E5E5',
    gap: '12px',
  },
  commandGroup: {
    display: 'flex',
    alignItems: 'center',
    gap: '8px',
    flexWrap: 'wrap',
  },
  commandIconButton: {
    minWidth: '34px',
    height: '32px',
    paddingLeft: '8px',
    paddingRight: '8px',
  },
  commandActionButton: {
    height: '32px',
    paddingLeft: '10px',
    paddingRight: '10px',
  },
  commandLabelWithChevron: {
    display: 'inline-flex',
    alignItems: 'center',
    gap: '6px',
  },
  body: {
    flex: 1,
    display: 'flex',
    minHeight: 0,
    overflow: 'hidden',
  },
  sidebar: {
    display: 'flex',
    flexDirection: 'column',
    gap: '2px',
    padding: '10px 8px',
    backgroundColor: tokens.colorNeutralBackground2,
    overflowY: 'auto',
    flexShrink: 0,
  },
  resizeHandle: {
    width: '5px',
    cursor: 'col-resize',
    backgroundColor: 'transparent',
    borderLeft: `1px solid ${tokens.colorNeutralStroke2}`,
    flexShrink: 0,
    touchAction: 'none',
    ':hover': {
      backgroundColor: tokens.colorBrandStroke2,
    },
  },
  sidebarItem: {
    display: 'flex',
    alignItems: 'center',
    gap: '8px',
    padding: '6px 10px',
    borderRadius: tokens.borderRadiusMedium,
    border: 'none',
    backgroundColor: 'transparent',
    cursor: 'pointer',
    textAlign: 'left',
    color: tokens.colorNeutralForeground1,
    ':hover': {
      backgroundColor: tokens.colorNeutralBackground1Hover,
    },
  },
  sidebarSubItem: {
    paddingLeft: '24px',
  },
  sidebarDivider: {
    height: '1px',
    backgroundColor: tokens.colorNeutralStroke2,
    margin: '4px 8px',
    flexShrink: 0,
  },
  sidebarFooter: {
    marginTop: 'auto',
    display: 'flex',
    flexDirection: 'column',
    gap: '2px',
    paddingTop: '8px',
  },
  sidebarChevron: {
    color: tokens.colorNeutralForeground3,
    display: 'inline-flex',
    alignItems: 'center',
    justifyContent: 'center',
    width: '18px',
    height: '18px',
    borderRadius: '4px',
    flexShrink: 0,
    ':hover': {
      backgroundColor: tokens.colorNeutralBackground1Pressed,
      color: tokens.colorNeutralForeground1,
    },
  },
  sidebarItemActive: {
    backgroundColor: tokens.colorNeutralBackground1,
    fontWeight: tokens.fontWeightSemibold,
    boxShadow: tokens.shadow2,
  },
  content: {
    position: 'relative',
    flex: 1,
    display: 'flex',
    flexDirection: 'column',
    padding: '14px 18px',
    gap: '14px',
    overflowY: 'auto',
    minWidth: 0,
    userSelect: 'none',
  },
  selectionBox: {
    position: 'absolute',
    backgroundColor: 'rgba(0, 120, 212, 0.16)',
    border: '1px dashed rgba(0, 120, 212, 0.85)',
    pointerEvents: 'none',
    zIndex: 50,
  },
  sectionTitleRow: {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  disksGrid: {
    display: 'grid',
    gridTemplateColumns: 'repeat(auto-fill, minmax(260px, 285px))',
    gap: '8px',
  },
  diskCard: {
    display: 'flex',
    alignItems: 'center',
    gap: '10px',
    padding: '6px 10px',
    borderRadius: '2px',
    border: '1px solid transparent',
    backgroundColor: 'transparent',
    cursor: 'pointer',
    textAlign: 'left',
    ':hover': {
      backgroundColor: '#E5F3FF',
      borderTopColor: '#CCE8FF',
      borderRightColor: '#CCE8FF',
      borderBottomColor: '#CCE8FF',
      borderLeftColor: '#CCE8FF',
    },
  },
  diskCardSelected: {
    backgroundColor: '#CCE8FF',
    borderTopColor: '#99D1FF',
    borderRightColor: '#99D1FF',
    borderBottomColor: '#99D1FF',
    borderLeftColor: '#99D1FF',
    ':hover': {
      backgroundColor: '#CCE8FF',
    },
  },
  diskIconWrap: {
    width: '44px',
    height: '44px',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  diskInfo: {
    flex: 1,
    minWidth: 0,
    display: 'flex',
    flexDirection: 'column',
    gap: '3px',
  },
  diskTitle: {
    fontSize: '13px',
    lineHeight: '16px',
    fontWeight: 400,
    color: '#111827',
    whiteSpace: 'nowrap',
    overflow: 'hidden',
    textOverflow: 'ellipsis',
  },
  diskBarTrack: {
    width: '100%',
    height: '14px',
    backgroundColor: '#E6E6E6',
    border: '1px solid #BCBCBC',
    boxSizing: 'border-box',
    overflow: 'hidden',
  },
  diskBarFill: {
    height: '100%',
  },
  diskSubtext: {
    fontSize: '12px',
    lineHeight: '15px',
    color: '#595959',
    whiteSpace: 'nowrap',
    overflow: 'hidden',
    textOverflow: 'ellipsis',
  },
  emptyState: {
    padding: '28px 16px',
    display: 'flex',
    flexDirection: 'column',
    alignItems: 'center',
    justifyContent: 'center',
    gap: '8px',
    border: `1px dashed ${tokens.colorNeutralStroke1}`,
    borderRadius: tokens.borderRadiusMedium,
    color: tokens.colorNeutralForeground3,
    textAlign: 'center',
  },
  largeIconsGrid: {
    display: 'grid',
    gridTemplateColumns: 'repeat(auto-fill, minmax(112px, 1fr))',
    gap: '10px',
    alignContent: 'start',
  },
  largeIconTile: {
    display: 'flex',
    flexDirection: 'column',
    alignItems: 'center',
    justifyContent: 'flex-start',
    gap: '6px',
    padding: '10px 6px',
    borderRadius: '4px',
    border: '1px solid transparent',
    backgroundColor: 'transparent',
    cursor: 'default',
    textAlign: 'center',
    minWidth: 0,
    color: tokens.colorNeutralForeground1,
    ':hover': {
      backgroundColor: '#EEF5FC',
      border: '1px solid #CCE4F7',
    },
  },
  largeIconTileSelected: {
    backgroundColor: '#CCE4F7',
    border: '1px solid #0078D4',
    ':hover': {
      backgroundColor: '#CCE4F7',
      border: '1px solid #0078D4',
    },
  },
  largeIconLabel: {
    fontSize: '12px',
    lineHeight: '1.3',
    wordBreak: 'break-word',
    display: '-webkit-box',
    WebkitLineClamp: 2,
    WebkitBoxOrient: 'vertical',
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    maxWidth: '100%',
  },
  statusBar: {
    height: '26px',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between',
    padding: '0 12px',
    backgroundColor: tokens.colorNeutralBackground2,
    borderTop: `1px solid ${tokens.colorNeutralStroke2}`,
    color: tokens.colorNeutralForeground3,
    flexShrink: 0,
  },
  contextMenu: {
    position: 'fixed',
    zIndex: 9999,
    minWidth: '210px',
    backgroundColor: '#F9F9F9',
    border: '1px solid #D4D4D4',
    borderRadius: '4px',
    boxShadow: '0 4px 16px rgba(0, 0, 0, 0.14)',
    padding: '4px 0',
    display: 'flex',
    flexDirection: 'column',
  },
  contextMenuItem: {
    display: 'flex',
    alignItems: 'center',
    gap: '10px',
    padding: '5px 16px 5px 28px',
    margin: '0 4px',
    borderRadius: '3px',
    border: 'none',
    backgroundColor: 'transparent',
    textAlign: 'left',
    fontSize: '12.5px',
    color: '#1F1F1F',
    cursor: 'pointer',
    fontFamily: "'Segoe UI', system-ui, -apple-system, sans-serif",
    ':hover': {
      backgroundColor: '#EAEAEA',
    },
  },
  contextMenuItemPrimary: {
    fontWeight: 600,
  },
  contextMenuItemWithIcon: {
    paddingLeft: '8px',
  },
  winPropsWindow: {
    position: 'fixed',
    width: '390px',
    backgroundColor: '#F0F0F0',
    border: '1px solid #B6B6B6',
    borderRadius: '6px',
    boxShadow: '0 12px 32px rgba(0, 0, 0, 0.22)',
    overflow: 'hidden',
    zIndex: 1250,
    fontFamily: 'Segoe UI, Tahoma, sans-serif',
  },
  winPropsTitleBar: {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between',
    height: '32px',
    padding: '0 8px 0 12px',
    backgroundColor: '#FFFFFF',
    borderBottom: '1px solid #E5E5E5',
    fontSize: '12px',
    color: '#1F2937',
    userSelect: 'none',
    touchAction: 'none',
  },
  winPropsCloseBtn: {
    width: '28px',
    height: '24px',
    border: 'none',
    backgroundColor: 'transparent',
    cursor: 'pointer',
    fontSize: '14px',
    color: '#4B5563',
    borderRadius: '4px',
    display: 'inline-flex',
    alignItems: 'center',
    justifyContent: 'center',
    ':hover': {
      backgroundColor: '#E81123',
      color: '#FFFFFF',
    },
  },
  winPropsBody: {
    padding: '10px 12px 12px',
    display: 'flex',
    flexDirection: 'column',
  },
  winPropsTabRow: {
    display: 'flex',
    alignItems: 'flex-end',
    marginBottom: '-1px',
    zIndex: 1,
  },
  winPropsTab: {
    padding: '4px 10px',
    fontSize: '12px',
    border: '1px solid #D0D0D0',
    borderBottom: 'none',
    backgroundColor: '#E5E5E5',
    color: '#374151',
    cursor: 'pointer',
    marginRight: '2px',
  },
  winPropsTabActive: {
    backgroundColor: '#FFFFFF',
    color: '#111827',
    paddingTop: '5px',
    paddingBottom: '5px',
    borderTopColor: '#C4C4C4',
    borderRightColor: '#C4C4C4',
    borderLeftColor: '#C4C4C4',
  },
  winPropsPanel: {
    backgroundColor: '#FFFFFF',
    border: '1px solid #C4C4C4',
    padding: '14px 14px',
    display: 'flex',
    flexDirection: 'column',
    gap: '10px',
    fontSize: '12px',
    color: '#111827',
  },
  winPropsDivider: {
    height: '1px',
    backgroundColor: '#DCDCDC',
  },
  winPropsBtn: {
    minWidth: '76px',
    height: '24px',
    padding: '0 12px',
    fontSize: '12px',
    fontFamily: 'Segoe UI, Tahoma, sans-serif',
    backgroundColor: '#FDFDFD',
    border: '1px solid #ADADAD',
    borderRadius: '2px',
    color: '#111827',
    cursor: 'pointer',
    ':hover': {
      backgroundColor: '#E5F1FB',
      borderTopColor: '#0078D7',
      borderRightColor: '#0078D7',
      borderBottomColor: '#0078D7',
      borderLeftColor: '#0078D7',
    },
    ':disabled': {
      backgroundColor: '#F3F3F3',
      borderTopColor: '#D4D4D4',
      borderRightColor: '#D4D4D4',
      borderBottomColor: '#D4D4D4',
      borderLeftColor: '#D4D4D4',
      color: '#9CA3AF',
      cursor: 'default',
    },
  },
  detailsTable: {
    borderCollapse: 'collapse',
    width: '100%',
  },
  detailsHeaderRow: {
    borderBottom: '1px solid #E5E7EB',
  },
  detailsHeaderCell: {
    fontWeight: '400',
    fontSize: '12px',
    color: '#4B5563',
    paddingTop: '4px',
    paddingBottom: '4px',
    borderBottom: '1px solid #E5E7EB',
    borderRight: '1px solid #E5E7EB',
    whiteSpace: 'nowrap',
    userSelect: 'none',
    '&:last-child': {
      borderRight: 'none',
    },
  },
  detailsRow: {
    borderBottom: 'none',
    cursor: 'default',
    height: '26px',
    ':hover': {
      backgroundColor: '#F3F6FA',
    },
  },
  detailsCell: {
    borderBottom: 'none',
    paddingTop: '2px',
    paddingBottom: '2px',
    fontSize: '12.5px',
    color: '#1F2937',
    whiteSpace: 'nowrap',
    overflow: 'hidden',
    textOverflow: 'ellipsis',
  },
  detailsCellMuted: {
    borderBottom: 'none',
    paddingTop: '2px',
    paddingBottom: '2px',
    fontSize: '12.5px',
    color: '#4B5563',
    whiteSpace: 'nowrap',
    overflow: 'hidden',
    textOverflow: 'ellipsis',
  },
  detailsCellSize: {
    borderBottom: 'none',
    paddingTop: '2px',
    paddingBottom: '2px',
    fontSize: '12.5px',
    color: '#4B5563',
    textAlign: 'right',
    whiteSpace: 'nowrap',
    fontVariantNumeric: 'tabular-nums',
  },
  inlineRenameInput: {
    fontSize: '12.5px',
    fontFamily: 'inherit',
    color: '#111827',
    backgroundColor: '#FFFFFF',
    border: '1px solid #0078D4',
    borderRadius: '2px',
    padding: '1px 4px',
    outline: 'none',
    boxShadow: '0 0 0 1px #0078D4',
    minWidth: '160px',
    maxWidth: '320px',
    lineHeight: '18px',
    '::selection': {
      backgroundColor: '#0078D4',
      color: '#FFFFFF',
    },
  },
  inlineRenameInputLarge: {
    width: '100%',
    minWidth: '0',
    maxWidth: '100%',
    boxSizing: 'border-box',
    fontSize: '12px',
    fontFamily: 'inherit',
    color: '#111827',
    backgroundColor: '#FFFFFF',
    border: '1px solid #0078D4',
    borderRadius: '2px',
    padding: '1px 3px',
    outline: 'none',
    boxShadow: '0 0 0 1px #0078D4',
    textAlign: 'center',
    lineHeight: '1.3',
    resize: 'none',
    overflow: 'hidden',
    wordBreak: 'break-word',
    overflowWrap: 'anywhere',
    display: 'block',
    '::selection': {
      backgroundColor: '#0078D4',
      color: '#FFFFFF',
    },
  },
});

const FILE_TYPE_LABELS: Record<string, string> = {
  exe: 'Aplicativo',
  msi: 'Aplicativo',
  appimage: 'Aplicativo',
  bin: 'Aplicativo',
  run: 'Aplicativo',
  sh: 'Aplicativo',
  bat: 'Aplicativo',
  cmd: 'Aplicativo',
  ps1: 'Aplicativo',
  pst: 'Arquivo de Dados',
  ost: 'Arquivo de Dados',
  db: 'Arquivo de Dados',
  sqlite: 'Arquivo de Dados',
  sqlite3: 'Arquivo de Dados',
  dat: 'Arquivo de Dados',
  mdb: 'Arquivo de Dados',
  accdb: 'Arquivo de Dados',
  bak: 'Arquivo de Dados',
  csv: 'Arquivo de Dados',
  tsv: 'Arquivo de Dados',
  json: 'Arquivo de Dados',
  xml: 'Arquivo de Dados',
  sql: 'Arquivo de Dados',
  txt: 'Documento de Texto',
  log: 'Documento de Texto',
  md: 'Documento de Texto',
  pdf: 'Documento PDF',
  doc: 'Documento do Word',
  docx: 'Documento do Word',
  xls: 'Planilha do Excel',
  xlsx: 'Planilha do Excel',
  ppt: 'Apresentação',
  pptx: 'Apresentação',
  conf: 'Arquivo de Configuração',
  cfg: 'Arquivo de Configuração',
  ini: 'Arquivo de Configuração',
  yaml: 'Arquivo de Configuração',
  yml: 'Arquivo de Configuração',
  toml: 'Arquivo de Configuração',
  env: 'Arquivo de Configuração',
  zip: 'Pasta Compactada',
  tar: 'Pasta Compactada',
  gz: 'Pasta Compactada',
  tgz: 'Pasta Compactada',
  '7z': 'Pasta Compactada',
  rar: 'Pasta Compactada',
  bz2: 'Pasta Compactada',
  xz: 'Pasta Compactada',
  png: 'Arquivo de Imagem',
  jpg: 'Arquivo de Imagem',
  jpeg: 'Arquivo de Imagem',
  gif: 'Arquivo de Imagem',
  webp: 'Arquivo de Imagem',
  svg: 'Arquivo de Imagem',
  bmp: 'Arquivo de Imagem',
  ico: 'Arquivo de Imagem',
  mp4: 'Arquivo de Vídeo',
  mkv: 'Arquivo de Vídeo',
  avi: 'Arquivo de Vídeo',
  mov: 'Arquivo de Vídeo',
  webm: 'Arquivo de Vídeo',
  mp3: 'Arquivo de Áudio',
  wav: 'Arquivo de Áudio',
  ogg: 'Arquivo de Áudio',
  flac: 'Arquivo de Áudio',
  iso: 'Imagem de Disco',
  img: 'Imagem de Disco',
  rdp: 'Conexão de Área de Trabalho Remota',
};

function formatModifiedDate(isoDate?: string): string {
  if (!isoDate) {
    return '';
  }
  const date = new Date(isoDate);
  if (Number.isNaN(date.getTime())) {
    return '';
  }
  return new Intl.DateTimeFormat('pt-BR', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  })
    .format(date)
    .replace(',', '');
}

function getEntryTypeLabel(entry: ExplorerEntry): string {
  if (entry.isDirectory) {
    return 'Pasta de arquivos';
  }
  const lastDot = entry.name.lastIndexOf('.');
  if (lastDot <= 0 || lastDot === entry.name.length - 1) {
    return 'Desconhecido';
  }
  const ext = entry.name.slice(lastDot + 1).toLowerCase();
  return FILE_TYPE_LABELS[ext] ?? 'Desconhecido';
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) {
    return `${bytes} B`;
  }
  const kb = bytes / 1024;
  if (kb < 1024) {
    return `${kb.toFixed(1)} KB`;
  }
  const mb = kb / 1024;
  if (mb < 1024) {
    return `${mb.toFixed(1)} MB`;
  }
  return `${(mb / 1024).toFixed(1)} GB`;
}

function WinDesktopIcon() {
  return (
    <svg width="20" height="20" viewBox="0 0 20 20" fill="none" style={{ flexShrink: 0 }}>
      <rect x="2" y="3" width="16" height="11" rx="2" fill="#1890F1" />
      <path d="M2 5C2 3.89543 2.89543 3 4 3H16C17.1046 3 18 3.89543 18 5V9.5C14 8.5 11 11.5 6 10.5C4 10.1 2.8 10.8 2 11.5V5Z" fill="#50C8FF" />
      <rect x="7" y="15" width="6" height="1.5" rx="0.75" fill="#7A869A" />
      <rect x="9" y="14" width="2" height="1.5" fill="#7A869A" />
    </svg>
  );
}

function WinDocumentsIcon() {
  return (
    <svg width="20" height="20" viewBox="0 0 20 20" fill="none" style={{ flexShrink: 0 }}>
      <path d="M4 2.5C4 1.94772 4.44772 1.5 5 1.5H12L16 5.5V17.5C16 18.0523 15.5523 18.5 15 18.5H5C4.44772 18.5 4 18.0523 4 17.5V2.5Z" fill="#7C94B8" />
      <path d="M12 1.5L16 5.5H13C12.4477 5.5 12 5.05228 12 4.5V1.5Z" fill="#B6C6DE" />
      <rect x="6.5" y="8" width="7" height="1.4" rx="0.7" fill="#FFFFFF" />
      <rect x="6.5" y="11" width="7" height="1.4" rx="0.7" fill="#FFFFFF" />
      <rect x="6.5" y="14" width="4.5" height="1.4" rx="0.7" fill="#FFFFFF" />
    </svg>
  );
}

function WinDownloadsIcon() {
  return (
    <svg width="20" height="20" viewBox="0 0 20 20" fill="none" style={{ flexShrink: 0 }}>
      <path d="M10 2.5V13.5M10 13.5L5.5 9M10 13.5L14.5 9" stroke="#109E6B" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M4 16.5H16" stroke="#109E6B" strokeWidth="2.2" strokeLinecap="round" />
    </svg>
  );
}

function WinPicturesIcon() {
  return (
    <svg width="20" height="20" viewBox="0 0 20 20" fill="none" style={{ flexShrink: 0 }}>
      <rect x="2" y="3" width="16" height="14" rx="2" fill="#0078D4" />
      <circle cx="7" cy="7.5" r="1.5" fill="#FFFFFF" />
      <path d="M3.5 15L8 10L11 13L13.5 10.5L16.5 15H3.5Z" fill="#E6F4FF" />
    </svg>
  );
}

function WinVideosIcon() {
  return (
    <svg width="20" height="20" viewBox="0 0 20 20" fill="none" style={{ flexShrink: 0 }}>
      <rect x="2" y="3.5" width="16" height="13" rx="2" fill="#6D4AFF" />
      <path d="M8 7L13.5 10L8 13V7Z" fill="#FFFFFF" />
      <rect x="3.5" y="5" width="1.5" height="2" rx="0.4" fill="#C4B5FD" />
      <rect x="3.5" y="9" width="1.5" height="2" rx="0.4" fill="#C4B5FD" />
      <rect x="3.5" y="13" width="1.5" height="2" rx="0.4" fill="#C4B5FD" />
      <rect x="15" y="5" width="1.5" height="2" rx="0.4" fill="#C4B5FD" />
      <rect x="15" y="9" width="1.5" height="2" rx="0.4" fill="#C4B5FD" />
      <rect x="15" y="13" width="1.5" height="2" rx="0.4" fill="#C4B5FD" />
    </svg>
  );
}

function WinThisPcIcon() {
  return (
    <svg width="20" height="20" viewBox="0 0 20 20" fill="none" style={{ flexShrink: 0 }}>
      <rect x="2" y="3" width="16" height="11" rx="1.8" fill="#0078D4" />
      <rect x="3.5" y="4.5" width="13" height="8" rx="0.8" fill="#46B8FF" />
      <rect x="8.5" y="14" width="3" height="2" fill="#8A94A6" />
      <rect x="6" y="16" width="8" height="1.5" rx="0.75" fill="#8A94A6" />
    </svg>
  );
}

function WinDriveIcon() {
  return (
    <svg width="20" height="20" viewBox="0 0 20 20" fill="none" style={{ flexShrink: 0 }}>
      <rect x="2.5" y="11" width="15" height="5" rx="1.2" fill="#AEB6C2" />
      <rect x="3.5" y="12.5" width="9" height="2" rx="0.5" fill="#4A5568" />
      <circle cx="15" cy="13.5" r="1" fill="#22C55E" />
      <rect x="4" y="4.5" width="3" height="3" fill="#0078D4" />
      <rect x="7.8" y="4.5" width="3" height="3" fill="#28A0F5" />
      <rect x="4" y="8.2" width="3" height="2" fill="#0078D4" />
      <rect x="7.8" y="8.2" width="3" height="2" fill="#28A0F5" />
    </svg>
  );
}

interface HistoryLocation {
  section: ExplorerSection;
  path: string;
}

interface ExplorerClipboardState {
  operation: ExplorerClipboardOperation;
  entries: ExplorerEntry[];
}

interface SelectionBoxState {
  startX: number;
  startY: number;
  currentX: number;
  currentY: number;
}

type ExplorerContextMenuState =
  | { kind: 'this-pc'; x: number; y: number }
  | { kind: 'disk'; x: number; y: number; mountpoint: string; label: string }
  | { kind: 'entry'; x: number; y: number; entry: ExplorerEntry }
  | { kind: 'directory-empty'; x: number; y: number }
  | { kind: 'trash-entry'; x: number; y: number; entry: TrashEntry }
  | { kind: 'trash-empty'; x: number; y: number }
  | { kind: 'fileserver-share'; x: number; y: number; share: SmbShareInfo }
  | { kind: 'fileserver-empty'; x: number; y: number };

export function ExplorerView({
  initialSection = 'this-pc',
  launchSection,
  onOpenModule,
  onLocationChange,
}: ExplorerViewProps) {
  const styles = useStyles();
  const { session } = useAuth();
  const { desktopShortcutIds, refreshDesktopState } = useDesktopState();
  const [section, setSection] = useState<ExplorerSection>(initialSection);
  const [currentPath, setCurrentPath] = useState<string>('');
  const [userFolderNotice, setUserFolderNotice] = useState<string | null>(null);
  const [history, setHistory] = useState<HistoryLocation[]>([
    { section: initialSection, path: '' },
  ]);
  const { isPt, language, t } = useI18n();
  const [historyIndex, setHistoryIndex] = useState(0);
  const [disks, setDisks] = useState<LinuxDiskInfo[]>([]);
  const [entries, setEntries] = useState<ExplorerEntry[]>([]);
  const [expandedTreePaths, setExpandedTreePaths] = useState<Record<string, boolean>>({});
  const [treeChildrenByPath, setTreeChildrenByPath] = useState<
    Record<string, ExplorerEntry[]>
  >({});
  const [fileServer, setFileServer] = useState<FileServerOverviewResponse | null>(
    null
  );
  const [selectedItemNames, setSelectedItemNames] = useState<string[]>([]);
  const [pendingNewFolderParent, setPendingNewFolderParent] = useState<
    string | null
  >(null);
  const [pendingNewFolderInput, setPendingNewFolderInput] = useState('');
  const pendingNewFolderRef = useRef<
    HTMLInputElement | HTMLTextAreaElement | null
  >(null);
  const pendingNewFolderLockRef = useRef(false);
  const selectedItemName = selectedItemNames[0] ?? null;
  const contentRef = useRef<HTMLElement | null>(null);
  const [selectionBox, setSelectionBox] = useState<SelectionBoxState | null>(null);
  const [viewMode, setViewMode] = useState<ExplorerViewMode>(
    loadStoredExplorerViewMode
  );
  const [showHiddenFiles, setShowHiddenFiles] = useState(false);
  const [showMediaUserFolders, setShowMediaUserFolders] = useState<boolean>(
    loadStoredShowMediaUserFolders
  );
  const [userFoldersDialogOpen, setUserFoldersDialogOpen] = useState(false);
  const [draftShowMediaFolders, setDraftShowMediaFolders] = useState(false);
  const [deleteWarningMsg, setDeleteWarningMsg] = useState<string | null>(null);
  const [search, setSearch] = useState('');

  useEffect(() => {
    const syncMediaFolders = () => {
      setShowMediaUserFolders(loadStoredShowMediaUserFolders());
    };
    window.addEventListener('opnserver:explorer-user-folders-changed', syncMediaFolders);
    return () =>
      window.removeEventListener('opnserver:explorer-user-folders-changed', syncMediaFolders);
  }, []);

  useEffect(() => {
    try {
      window.localStorage.setItem(EXPLORER_VIEW_MODE_STORAGE_KEY, viewMode);
    } catch {
      // Ignore storage quota errors
    }
  }, [viewMode]);
  const [loading, setLoading] = useState(false);
  const [showAddressProgress, setShowAddressProgress] = useState(false);
  const [addressProgressPct, setAddressProgressPct] = useState(0);
  const loadSeqRef = useRef(0);
  const [error, setError] = useState<string | null>(null);
  const [resolvedDirectoryPath, setResolvedDirectoryPath] = useState('');
  const [trashItems, setTrashItems] = useState<TrashEntry[]>([]);
  const [confirmEmptyTrashOpen, setConfirmEmptyTrashOpen] = useState(false);
  const [emptyingTrash, setEmptyingTrash] = useState(false);
  const [confirmDeleteTrashIds, setConfirmDeleteTrashIds] = useState<string[] | null>(null);
  const [deletingTrashItems, setDeletingTrashItems] = useState(false);
  const [transferJob, setTransferJob] = useState<TransferJobStatus | null>(null);
  const [transferWindowVisible, setTransferWindowVisible] = useState(false);
  const [entryPropertiesPath, setEntryPropertiesPath] = useState<string | null>(null);
  const transferPollRef = useRef<number | null>(null);
  const transferShowTimerRef = useRef<number | null>(null);
  const [restoreConflict, setRestoreConflict] = useState<{
    ids: string[];
    message: string;
  } | null>(null);
  const [restoringOverwrite, setRestoringOverwrite] = useState(false);
  const [renameTarget, setRenameTarget] = useState<ExplorerEntry | null>(null);
  const [renameInput, setRenameInput] = useState('');
  const [renaming, setRenaming] = useState(false);
  const renameInputRef = useRef<HTMLInputElement | HTMLTextAreaElement | null>(
    null
  );
  const renameCommitLockRef = useRef(false);

  const startInlineRename = useCallback((entry: ExplorerEntry) => {
    if (entry.protected) return;
    renameCommitLockRef.current = false;
    setSelectedItemNames([entry.name]);
    setRenameTarget(entry);
    setRenameInput(entry.name);
  }, []);

  const cancelInlineRename = useCallback(() => {
    renameCommitLockRef.current = true;
    setRenameTarget(null);
  }, []);

  useEffect(() => {
    if (!renameTarget) return;
    const timer = window.setTimeout(() => {
      const input = renameInputRef.current;
      if (!input) return;
      if (input instanceof HTMLTextAreaElement) {
        input.style.height = 'auto';
        input.style.height = `${input.scrollHeight}px`;
      }
      input.focus();
      if (!renameTarget.isDirectory) {
        const lastDot = renameTarget.name.lastIndexOf('.');
        if (lastDot > 0) {
          input.setSelectionRange(0, lastDot);
          return;
        }
      }
      input.select();
    }, 0);
    return () => window.clearTimeout(timer);
  }, [renameTarget]);

  useEffect(() => {
    const input = renameInputRef.current;
    if (input instanceof HTMLTextAreaElement) {
      input.style.height = 'auto';
      input.style.height = `${input.scrollHeight}px`;
    }
  }, [renameInput]);
  const [clipboard, setClipboard] = useState<ExplorerClipboardState | null>(null);
  const [clipboardFeedback, setClipboardFeedback] = useState<string | null>(null);
  const [explorerContextMenu, setExplorerContextMenu] =
    useState<ExplorerContextMenuState | null>(null);
  const contextMenuRef = useRef<HTMLDivElement | null>(null);
  const [diskPropertiesTarget, setDiskPropertiesTarget] =
    useState<LinuxDiskInfo | null>(null);
  const [diskPropsTab, setDiskPropsTab] = useState<
    'general' | 'tools' | 'hardware' | 'sharing' | 'security' | 'snapshots'
  >('general');
  const [diskPropsPos, setDiskPropsPos] = useState<{ x: number; y: number } | null>(
    null
  );
  const [diskPropsDragging, setDiskPropsDragging] = useState<{
    startX: number;
    startY: number;
    originX: number;
    originY: number;
  } | null>(null);
  const [thisPcExpanded, setThisPcExpanded] = useState(true);
  const [sidebarWidth, setSidebarWidth] = useState(220);
  const [resizingSidebar, setResizingSidebar] = useState<{
    startX: number;
    startWidth: number;
  } | null>(null);

  useEffect(() => {
    if (!explorerContextMenu) {
      return;
    }
    const handleOutsidePointerDown = (event: PointerEvent) => {
      if (
        contextMenuRef.current &&
        contextMenuRef.current.contains(event.target as Node)
      ) {
        return;
      }
      setExplorerContextMenu(null);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setExplorerContextMenu(null);
      }
    };
    window.addEventListener('pointerdown', handleOutsidePointerDown, true);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('pointerdown', handleOutsidePointerDown, true);
      window.removeEventListener('keydown', onKey);
    };
  }, [explorerContextMenu]);

  useEffect(() => {
    if (!diskPropsDragging) {
      return;
    }
    function handleMove(event: PointerEvent) {
      setDiskPropsDragging((prev) => {
        if (!prev) {
          return null;
        }
        const nextX = Math.max(
          8,
          Math.min(window.innerWidth - 398, prev.originX + (event.clientX - prev.startX))
        );
        const nextY = Math.max(
          8,
          Math.min(window.innerHeight - 100, prev.originY + (event.clientY - prev.startY))
        );
        setDiskPropsPos({ x: nextX, y: nextY });
        return prev;
      });
    }
    function handleUp() {
      setDiskPropsDragging(null);
    }
    window.addEventListener('pointermove', handleMove);
    window.addEventListener('pointerup', handleUp);
    window.addEventListener('pointercancel', handleUp);
    return () => {
      window.removeEventListener('pointermove', handleMove);
      window.removeEventListener('pointerup', handleUp);
      window.removeEventListener('pointercancel', handleUp);
    };
  }, [diskPropsDragging !== null]);

  function openDiskProperties(mountpoint: string) {
    const found =
      disks.find((d) => d.mountpoint === mountpoint) ?? {
        device: '/dev/root',
        mountpoint,
        filesystem: 'ext4',
        usedGb: 0,
        totalGb: 0,
        freeGb: 0,
        usagePercent: 0,
      };
    setDiskPropertiesTarget(found);
    setDiskPropsTab('general');
    setDiskPropsPos({
      x: Math.max(16, Math.round((window.innerWidth - 390) / 2)),
      y: Math.max(24, Math.round((window.innerHeight - 500) / 2)),
    });
  }

  useEffect(() => {
    if (!resizingSidebar) {
      return;
    }

    function handlePointerMove(event: PointerEvent) {
      setResizingSidebar((prev) => {
        if (!prev) {
          return null;
        }
        const next = prev.startWidth + (event.clientX - prev.startX);
        setSidebarWidth(Math.min(340, Math.max(165, next)));
        return prev;
      });
    }

    function handlePointerUp() {
      setResizingSidebar(null);
    }

    window.addEventListener('pointermove', handlePointerMove);
    window.addEventListener('pointerup', handlePointerUp);
    window.addEventListener('pointercancel', handlePointerUp);
    return () => {
      window.removeEventListener('pointermove', handlePointerMove);
      window.removeEventListener('pointerup', handlePointerUp);
      window.removeEventListener('pointercancel', handlePointerUp);
    };
  }, [resizingSidebar !== null]);

  const USER_FOLDER_PREFIX = 'user-folder:';
  const USER_FOLDER_LABELS: Record<UserFolderKey, string> = {
    desktop: t('Desktop', 'Área de Trabalho'),
    documents: t('Documents', 'Documentos'),
    downloads: 'Downloads',
    pictures: t('Pictures', 'Imagens'),
    videos: t('Videos', 'Vídeos'),
  };

  function getDisplayEntryName(entry: ExplorerEntry): string {
    if (!isPt && entry.protected) {
      if (entry.name === 'Área de Trabalho') return 'Desktop';
      if (entry.name === 'Documentos') return 'Documents';
      if (entry.name === 'Imagens') return 'Pictures';
      if (entry.name === 'Vídeos') return 'Videos';
    }
    return entry.name;
  }

  const loadSectionData = useCallback(
    async (targetSection: ExplorerSection, targetPath = '', silent = false) => {
      const reqId = ++loadSeqRef.current;
      if (!silent) {
        setLoading(true);
        setSelectedItemNames([]);
        setUserFolderNotice(null);
        setEntries([]);
        setResolvedDirectoryPath('');
      }
      try {
        if (targetSection === 'desktop') {
          const [, desktopRes] = await Promise.all([
            refreshDesktopState(),
            fetchUserFolder('desktop', session?.username).catch(() => null),
          ]);
          if (loadSeqRef.current !== reqId) return;
          if (desktopRes) {
            setEntries(desktopRes.entries);
            setResolvedDirectoryPath(desktopRes.currentPath);
          } else {
            setEntries([]);
            setResolvedDirectoryPath('');
          }
          setError(null);
          return;
        }
        if (targetSection === 'trash') {
          const trashRes = await listTrashEntries();
          if (loadSeqRef.current !== reqId) return;
          setTrashItems(trashRes.items);
          window.dispatchEvent(
            new CustomEvent('opnserver:trash-changed', {
              detail: { count: trashRes.items.length, source: 'explorer-load' },
            })
          );
          setResolvedDirectoryPath('');
          setError(null);
          return;
        }
        if (targetSection === 'this-pc') {
          const diskList = await fetchLinuxDisks();
          if (loadSeqRef.current !== reqId) return;
          setDisks(diskList);
          setResolvedDirectoryPath('');
          setError(null);
        } else if (targetSection === 'directory') {
          if (targetPath.startsWith(USER_FOLDER_PREFIX)) {
            const folderKey = targetPath.slice(
              USER_FOLDER_PREFIX.length
            ) as UserFolderKey;
            const res = await fetchUserFolder(folderKey, session?.username);
            if (loadSeqRef.current !== reqId) return;
            setEntries(res.entries);
            setResolvedDirectoryPath(res.currentPath);
            if (!res.provisioned) {
              setUserFolderNotice(
                t(
                  `Personal folder "${res.label}" (${res.currentPath}) is not provisioned on Linux yet.`,
                  `Pasta pessoal "${res.label}" (${res.currentPath}) ainda não provisionada no Linux.`
                )
              );
            }
            setError(null);
          } else {
            const res = await fetchExplorerDirectory(targetPath || '/');
            if (loadSeqRef.current !== reqId) return;
            setEntries(res.entries);
            setResolvedDirectoryPath(res.currentPath);
            setError(null);
          }
        } else {
          const fsOverview = await fetchFileServerOverview();
          if (loadSeqRef.current !== reqId) return;
          setFileServer(fsOverview);
          setResolvedDirectoryPath('');
          setError(null);
        }
      } catch (err) {
        if (loadSeqRef.current !== reqId || silent) return;
        setError(
          err instanceof Error
            ? err.message
            : t(
                'Could not query data from the backend.',
                'Não foi possível consultar os dados reais no backend.'
              )
        );
      } finally {
        if (loadSeqRef.current === reqId && !silent) {
          setLoading(false);
        }
      }
    },
    [session?.username, refreshDesktopState, t]
  );

  useEffect(() => {
    if (!loading || section !== 'directory') {
      if (!showAddressProgress) {
        return;
      }
      setAddressProgressPct(100);
      const hideTimer = window.setTimeout(() => {
        setShowAddressProgress(false);
        setAddressProgressPct(0);
      }, 160);
      return () => window.clearTimeout(hideTimer);
    }

    const delayTimer = window.setTimeout(() => {
      setShowAddressProgress(true);
      setAddressProgressPct(18);
    }, 150);

    return () => window.clearTimeout(delayTimer);
  }, [loading, section, showAddressProgress]);

  useEffect(() => {
    if (!loading || section !== 'directory' || !showAddressProgress) {
      return;
    }
    const tickTimer = window.setInterval(() => {
      setAddressProgressPct((prev) => {
        if (prev >= 90) return prev;
        return Math.min(90, prev + Math.max(2, (90 - prev) * 0.2));
      });
    }, 120);
    return () => window.clearInterval(tickTimer);
  }, [loading, showAddressProgress]);

  useEffect(() => {
    void loadSectionData(section, currentPath);
  }, [section, currentPath, loadSectionData]);

  useEffect(() => {
    const activeDir = (resolvedDirectoryPath || currentPath || '').replace(/\/+$/, '');
    const isShareScope =
      section === 'fileserver' ||
      (section === 'directory' &&
        (activeDir === '/srv/shares' || activeDir.startsWith('/srv/shares/')));
    if (!isShareScope) return;

    const triggerSilentRefresh = () => {
      if (document.visibilityState !== 'visible') return;
      if (pendingNewFolderParent || entryPropertiesPath) return;
      void loadSectionData(section, currentPath, true);
    };

    const handleVisibility = () => {
      if (!document.hidden) {
        triggerSilentRefresh();
      }
    };

    window.addEventListener('focus', triggerSilentRefresh);
    document.addEventListener('visibilitychange', handleVisibility);
    const timer = window.setInterval(triggerSilentRefresh, 6000);
    return () => {
      window.removeEventListener('focus', triggerSilentRefresh);
      document.removeEventListener('visibilitychange', handleVisibility);
      window.clearInterval(timer);
    };
  }, [
    currentPath,
    entryPropertiesPath,
    loadSectionData,
    pendingNewFolderParent,
    resolvedDirectoryPath,
    section,
  ]);

  const refreshTrashCount = useCallback(async () => {
    try {
      const res = await listTrashEntries();
      setTrashItems(res.items);
      window.dispatchEvent(
        new CustomEvent('opnserver:trash-changed', {
          detail: { count: res.items.length },
        })
      );
    } catch {
      // Ignore background trash count errors
    }
  }, []);

  useEffect(() => {
    void refreshTrashCount();
  }, [refreshTrashCount]);

  useEffect(() => {
    const handleExternalTrashChange = (event: Event) => {
      const detail = (event as CustomEvent<{ source?: string }>).detail;
      if (detail?.source === 'explorer-load') {
        return;
      }
      if (section === 'trash') {
        void loadSectionData('trash');
      } else {
        void listTrashEntries()
          .then((res) => setTrashItems(res.items))
          .catch(() => {});
      }
    };
    window.addEventListener('opnserver:trash-changed', handleExternalTrashChange);
    return () =>
      window.removeEventListener(
        'opnserver:trash-changed',
        handleExternalTrashChange
      );
  }, [loadSectionData, section]);

  useEffect(() => {
    if (!launchSection) return;
    const nextPath = launchSection.path ?? '';
    setSection(launchSection.section);
    setCurrentPath(nextPath);
    setHistory((prev) => [
      ...prev.slice(0, historyIndex + 1),
      { section: launchSection.section, path: nextPath },
    ]);
    setHistoryIndex((prev) => prev + 1);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [launchSection?.nonce]);

  useEffect(() => {
    const handleDesktopFsChanged = () => {
      if (section === 'directory' || section === 'desktop') {
        void loadSectionData(section, currentPath);
      }
    };
    window.addEventListener('opnserver:desktop-fs-changed', handleDesktopFsChanged);
    return () =>
      window.removeEventListener(
        'opnserver:desktop-fs-changed',
        handleDesktopFsChanged
      );
  }, [currentPath, loadSectionData, section]);

  useEffect(() => {
    if (!onLocationChange) return;
    if (section === 'this-pc') {
      onLocationChange(t('This PC', 'Este Computador'));
      return;
    }
    if (section === 'trash') {
      onLocationChange(t('Recycle Bin', 'Lixeira'));
      return;
    }
    if (section === 'desktop') {
      onLocationChange(t('Desktop', 'Área de Trabalho'));
      return;
    }
    if (section === 'fileserver') {
      onLocationChange('File Server');
      return;
    }
    const raw = (resolvedDirectoryPath || currentPath || '').replace(/\/+$/, '');
    if (!raw || raw === '/') {
      onLocationChange('/');
      return;
    }
    const base = raw.split('/').filter(Boolean).pop() ?? raw;
    onLocationChange(base);
  }, [currentPath, onLocationChange, resolvedDirectoryPath, section, t]);

  useEffect(() => {
    if (!pendingNewFolderParent) return;
    const timer = window.setTimeout(() => {
      const input = pendingNewFolderRef.current;
      if (!input) return;
      if (input instanceof HTMLTextAreaElement) {
        input.style.height = 'auto';
        input.style.height = `${input.scrollHeight}px`;
      }
      input.focus();
      input.select();
    }, 0);
    return () => window.clearTimeout(timer);
  }, [pendingNewFolderParent]);

  useEffect(() => {
    const input = pendingNewFolderRef.current;
    if (input instanceof HTMLTextAreaElement) {
      input.style.height = 'auto';
      input.style.height = `${input.scrollHeight}px`;
    }
  }, [pendingNewFolderInput]);

  const startInlineNewFolder = useCallback((parentOverride?: string) => {
    const parent =
      parentOverride || resolvedDirectoryPath || currentPath || '/home/opnserver';
    const existingNames = new Set(entries.map((e) => e.name.toLowerCase()));
    const baseFolderName = t('New folder', 'Nova pasta');
    let defaultName = baseFolderName;
    let counter = 2;
    while (existingNames.has(defaultName.toLowerCase())) {
      defaultName = `${baseFolderName} (${counter})`;
      counter += 1;
    }
    pendingNewFolderLockRef.current = false;
    setSelectedItemNames([]);
    setPendingNewFolderParent(parent);
    setPendingNewFolderInput(defaultName);
  }, [currentPath, entries, resolvedDirectoryPath, t]);

  const commitInlineNewFolder = useCallback(async () => {
    if (pendingNewFolderLockRef.current || !pendingNewFolderParent) return;
    pendingNewFolderLockRef.current = true;
    const trimmed = pendingNewFolderInput.trim();
    if (!trimmed) {
      setPendingNewFolderParent(null);
      return;
    }
    try {
      await createExplorerFolder({
        parentPath: pendingNewFolderParent,
        folderName: trimmed,
      });
      setClipboardFeedback(t(`Folder "${trimmed}" created.`, `Pasta "${trimmed}" criada.`));
      setPendingNewFolderParent(null);
      setSelectedItemNames([trimmed]);
      await loadSectionData(section, currentPath);
      window.dispatchEvent(new CustomEvent('opnserver:desktop-fs-changed'));
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : t('Could not create folder.', 'Não foi possível criar a pasta.');
      setError(msg);
      setClipboardFeedback(msg);
      setPendingNewFolderParent(null);
    }
  }, [
    currentPath,
    loadSectionData,
    pendingNewFolderInput,
    pendingNewFolderParent,
    section,
    t,
  ]);

  const createNewTextFile = useCallback(async (parentOverride?: string) => {
    const parent =
      parentOverride || resolvedDirectoryPath || currentPath || '/home/opnserver';
    const existingNames = new Set(entries.map((e) => e.name.toLowerCase()));
    const baseFileName = t('New Text Document', 'Novo Documento de Texto');
    let fileName = `${baseFileName}.txt`;
    let counter = 2;
    while (existingNames.has(fileName.toLowerCase())) {
      fileName = `${baseFileName} (${counter}).txt`;
      counter += 1;
    }
    const sep = parent.endsWith('/') ? '' : '/';
    try {
      await saveServerTextFile({
        path: `${parent}${sep}${fileName}`,
        content: '',
        lineEnding: 'LF',
      });
      setClipboardFeedback(t(`File "${fileName}" created.`, `Arquivo "${fileName}" criado.`));
      setSelectedItemNames([fileName]);
      await loadSectionData(section, currentPath);
      window.dispatchEvent(new CustomEvent('opnserver:desktop-fs-changed'));
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : t('Could not create text file.', 'Não foi possível criar o arquivo de texto.');
      setError(msg);
      setClipboardFeedback(msg);
    }
  }, [currentPath, entries, loadSectionData, resolvedDirectoryPath, section, t]);

  const handleMoveToTrash = useCallback(
    async (targets: ExplorerEntry[]) => {
      const movable = targets.filter((e) => !e.protected);
      if (movable.length === 0) return;
      try {
        for (const target of movable) {
          await deleteExplorerEntry(target.path, false);
        }
        setClipboardFeedback(
          movable.length === 1
            ? t(
                `"${movable[0].name}" moved to Recycle Bin.`,
                `"${movable[0].name}" movido para a Lixeira.`
              )
            : t(
                `${movable.length} items moved to Recycle Bin.`,
                `${movable.length} itens movidos para a Lixeira.`
              )
        );
        await loadSectionData(section, currentPath);
        void refreshTrashCount();
        window.dispatchEvent(new CustomEvent('opnserver:desktop-fs-changed'));
      } catch (err) {
        const msg =
          err instanceof Error
            ? err.message
            : t(
                'Could not move to Recycle Bin.',
                'Não foi possível mover para a Lixeira.'
              );
        setDeleteWarningMsg(msg);
      }
    },
    [currentPath, loadSectionData, refreshTrashCount, section, t]
  );

  const handleRestoreTrashItems = useCallback(
    async (ids: string[], overwrite = false) => {
      if (ids.length === 0) return;
      try {
        const res = await restoreTrashEntries(ids, overwrite);
        setRestoreConflict(null);
        setClipboardFeedback(
          res.restored.length === 1
            ? 'Item restaurado para o local original.'
            : `${res.restored.length} itens restaurados.`
        );
        await loadSectionData('trash');
        window.dispatchEvent(new CustomEvent('opnserver:desktop-fs-changed'));
      } catch (err) {
        const msg =
          err instanceof Error
            ? err.message
            : 'Não foi possível restaurar da Lixeira.';
        if (!overwrite && msg.includes('Já existe um item')) {
          setRestoreConflict({ ids, message: msg });
          return;
        }
        setError(msg);
        setClipboardFeedback(msg);
      }
    },
    [loadSectionData]
  );

  const handleDeleteTrashItems = useCallback(
    async (ids: string[]) => {
      if (ids.length === 0) return;
      setDeletingTrashItems(true);
      try {
        for (const id of ids) {
          await deleteTrashEntry(id);
        }
        setClipboardFeedback(
          ids.length === 1
            ? 'Item excluído permanentemente.'
            : `${ids.length} itens excluídos permanentemente.`
        );
        setConfirmDeleteTrashIds(null);
        await loadSectionData('trash');
        window.dispatchEvent(new CustomEvent('opnserver:desktop-fs-changed'));
      } catch (err) {
        setClipboardFeedback(
          err instanceof Error
            ? err.message
            : 'Não foi possível excluir permanentemente.'
        );
      } finally {
        setDeletingTrashItems(false);
      }
    },
    [loadSectionData]
  );

  const handleEmptyTrash = useCallback(async () => {
    setEmptyingTrash(true);
    try {
      await emptyTrash();
      setClipboardFeedback('Lixeira esvaziada.');
      setConfirmEmptyTrashOpen(false);
      await loadSectionData('trash');
    } catch (err) {
      setClipboardFeedback(
        err instanceof Error ? err.message : 'Não foi possível esvaziar a Lixeira.'
      );
      setConfirmEmptyTrashOpen(false);
    } finally {
      setEmptyingTrash(false);
    }
  }, [loadSectionData]);

  const commitInlineRename = useCallback(async () => {
    if (renameCommitLockRef.current || !renameTarget) return;
    renameCommitLockRef.current = true;
    const trimmed = renameInput.trim();
    if (!trimmed || trimmed === renameTarget.name) {
      setRenameTarget(null);
      return;
    }
    setRenaming(true);
    try {
      await renameExplorerEntry(renameTarget.path, trimmed);
      setClipboardFeedback(`Renomeado para "${trimmed}".`);
      setRenameTarget(null);
      setSelectedItemNames([trimmed]);
      await loadSectionData(section, currentPath);
      window.dispatchEvent(new CustomEvent('opnserver:desktop-fs-changed'));
    } catch (err) {
      setClipboardFeedback(
        err instanceof Error ? err.message : 'Não foi possível renomear.'
      );
      setRenameTarget(null);
    } finally {
      setRenaming(false);
    }
  }, [currentPath, loadSectionData, renameInput, renameTarget, section]);

  const query = search.trim().toLowerCase();

  const rootDisk = useMemo(
    () => disks.find((d) => d.mountpoint === '/') ?? null,
    [disks]
  );

  const fileServerDisk = useMemo(
    () => disks.find((d) => d.mountpoint === '/srv/shares') ?? rootDisk,
    [disks, rootDisk]
  );

  const otherFilteredDisks = useMemo(() => {
    const others = disks.filter((d) => d.mountpoint !== '/' && d.mountpoint !== '/srv/shares');
    if (!query) {
      return others;
    }
    return others.filter(
      (d) =>
        d.device.toLowerCase().includes(query) ||
        d.mountpoint.toLowerCase().includes(query)
    );
  }, [disks, query]);

  const showFileServerDiskCard =
    !query ||
    '/srv/shares'.includes(query) ||
    'fileserver'.includes(query) ||
    'file server'.includes(query) ||
    'shares'.includes(query);

  const showRootDiskCard =
    !query ||
    '/'.includes(query) ||
    'disco raiz (/)'.includes(query) ||
    'sistema (/)'.includes(query) ||
    'raiz'.includes(query) ||
    Boolean(rootDisk?.device.toLowerCase().includes(query));

  const desktopPrograms = useMemo(() => {
    return desktopShortcutIds
      .map((id) => OPN_MODULES.find((mod) => mod.id === id))
      .filter((mod): mod is OpnModuleDefinition => Boolean(mod));
  }, [desktopShortcutIds]);

  const filteredDesktopPrograms = useMemo(() => {
    if (!query) {
      return desktopPrograms;
    }
    return desktopPrograms.filter(
      (mod) =>
        mod.title.toLowerCase().includes(query) ||
        mod.description.toLowerCase().includes(query)
    );
  }, [desktopPrograms, query]);

  const filteredEntries = useMemo(() => {
    const activeDir = (resolvedDirectoryPath || currentPath || '').replace(/\/+$/, '');
    const isUserHomeDir = /^\/home\/[^/]+$/.test(activeDir);
    const visible = entries.filter((entry) => {
      if (!showHiddenFiles && entry.name.startsWith('.')) {
        return false;
      }
      if (
        !showMediaUserFolders &&
        isUserHomeDir &&
        entry.isDirectory &&
        HIDDEN_MEDIA_USER_FOLDER_NAMES.has(entry.name.toLowerCase())
      ) {
        return false;
      }
      return true;
    });
    if (!query) {
      return visible;
    }
    return visible.filter((e) => e.name.toLowerCase().includes(query));
  }, [currentPath, entries, query, resolvedDirectoryPath, showHiddenFiles, showMediaUserFolders]);

  const filteredShares = useMemo(() => {
    const shares = fileServer?.shares ?? [];
    if (!query) {
      return shares;
    }
    return shares.filter(
      (s) =>
        s.name.toLowerCase().includes(query) ||
        s.path.toLowerCase().includes(query)
    );
  }, [fileServer, query]);

  const filteredTrashItems = useMemo(() => {
    if (!query) {
      return trashItems;
    }
    return trashItems.filter(
      (item) =>
        item.name.toLowerCase().includes(query) ||
        item.originalParent.toLowerCase().includes(query)
    );
  }, [trashItems, query]);

  const itemCount =
    section === 'this-pc'
      ? (showRootDiskCard ? 1 : 0) + otherFilteredDisks.length
      : section === 'desktop'
        ? filteredDesktopPrograms.length + filteredEntries.length
        : section === 'directory'
          ? filteredEntries.length
          : section === 'trash'
            ? filteredTrashItems.length
            : filteredShares.length;

  useEffect(() => {
    if (!selectionBox) {
      return;
    }

    function handlePointerMove(event: PointerEvent) {
      const container = contentRef.current;
      if (!container) {
        return;
      }
      const rect = container.getBoundingClientRect();
      const currentX = event.clientX - rect.left + container.scrollLeft;
      const currentY = event.clientY - rect.top + container.scrollTop;

      setSelectionBox((prev) => {
        if (!prev) {
          return null;
        }
        const nextBox = { ...prev, currentX, currentY };
        const minX = Math.min(nextBox.startX, nextBox.currentX);
        const maxX = Math.max(nextBox.startX, nextBox.currentX);
        const minY = Math.min(nextBox.startY, nextBox.currentY);
        const maxY = Math.max(nextBox.startY, nextBox.currentY);

        if (maxX - minX > 3 || maxY - minY > 3) {
          const itemNodes = container.querySelectorAll<HTMLElement>('[data-explorer-item]');
          const hitNames: string[] = [];
          itemNodes.forEach((node) => {
            const itemRect = node.getBoundingClientRect();
            const relLeft = itemRect.left - rect.left + container.scrollLeft;
            const relTop = itemRect.top - rect.top + container.scrollTop;
            const relRight = relLeft + itemRect.width;
            const relBottom = relTop + itemRect.height;

            const intersects =
              relLeft <= maxX &&
              relRight >= minX &&
              relTop <= maxY &&
              relBottom >= minY;
            const name = node.dataset.explorerItem;
            if (intersects && name) {
              hitNames.push(name);
            }
          });
          setSelectedItemNames(hitNames);
        }
        return nextBox;
      });
    }

    function handlePointerUp() {
      setSelectionBox(null);
    }

    window.addEventListener('pointermove', handlePointerMove);
    window.addEventListener('pointerup', handlePointerUp);
    window.addEventListener('pointercancel', handlePointerUp);
    return () => {
      window.removeEventListener('pointermove', handlePointerMove);
      window.removeEventListener('pointerup', handlePointerUp);
      window.removeEventListener('pointercancel', handlePointerUp);
    };
  }, [selectionBox !== null]);

  const selectedEntries = useMemo(() => {
    if (
      (section !== 'directory' && section !== 'desktop') ||
      selectedItemNames.length === 0
    ) {
      return [];
    }
    const nameSet = new Set(selectedItemNames);
    return entries.filter((e) => nameSet.has(e.name));
  }, [section, selectedItemNames, entries]);

  function handleSelectSingleOrToggle(name: string, ctrlOrMeta: boolean) {
    if (ctrlOrMeta) {
      setSelectedItemNames((prev) =>
        prev.includes(name) ? prev.filter((n) => n !== name) : [...prev, name]
      );
    } else {
      setSelectedItemNames([name]);
    }
  }

  function handleCopyEntries(targetEntries: ExplorerEntry[]) {
    if (targetEntries.length === 0) {
      return;
    }
    setClipboard({ operation: 'copy', entries: targetEntries });
    setClipboardFeedback(
      targetEntries.length === 1
        ? `Copiado: "${targetEntries[0].name}"`
        : `Copiados: ${targetEntries.length} itens`
    );
  }

  function handleCutEntries(targetEntries: ExplorerEntry[]) {
    if (targetEntries.length === 0) {
      return;
    }
    setClipboard({ operation: 'cut', entries: targetEntries });
    setClipboardFeedback(
      targetEntries.length === 1
        ? `Recortado: "${targetEntries[0].name}"`
        : `Recortados: ${targetEntries.length} itens`
    );
  }

  const stopTransferPolling = useCallback(() => {
    if (transferPollRef.current !== null) {
      window.clearInterval(transferPollRef.current);
      transferPollRef.current = null;
    }
    if (transferShowTimerRef.current !== null) {
      window.clearTimeout(transferShowTimerRef.current);
      transferShowTimerRef.current = null;
    }
  }, []);

  useEffect(() => {
    return () => {
      stopTransferPolling();
    };
  }, [stopTransferPolling]);

  async function handlePaste(destinationOverride?: string) {
    if (!clipboard || clipboard.entries.length === 0) {
      return;
    }
    const destinationDir =
      destinationOverride ?? (resolvedDirectoryPath || currentPath);
    if (!destinationDir) {
      return;
    }
    const opType = clipboard.operation;
    const opLabel = opType === 'copy' ? t('Copied', 'Copiado') : t('Moved', 'Movido');
    try {
      stopTransferPolling();
      const started = await startExplorerTransfer({
        operation: opType,
        sourcePaths: clipboard.entries.map((e) => e.path),
        destinationDir,
      });

      const initialStatus = await fetchTransferStatus(started.jobId);
      setTransferJob(initialStatus);

      if (initialStatus.status === 'completed') {
        setTransferWindowVisible(false);
        setTransferJob(null);
        setClipboardFeedback(
          t(
            `${initialStatus.totalItems} item(s) processed in ${destinationDir}.`,
            `${initialStatus.totalItems} item(ns) processado(s) em ${destinationDir}.`
          )
        );
        if (opType === 'cut') {
          setClipboard(null);
        }
        await loadSectionData(section, currentPath);
        window.dispatchEvent(new CustomEvent('opnserver:desktop-fs-changed'));
        return;
      }

      if (started.totalBytes >= 5 * 1024 * 1024) {
        setTransferWindowVisible(true);
      } else {
        transferShowTimerRef.current = window.setTimeout(() => {
          setTransferWindowVisible(true);
        }, 350);
      }

      transferPollRef.current = window.setInterval(() => {
        void fetchTransferStatus(started.jobId)
          .then(async (statusRes) => {
            setTransferJob(statusRes);
            if (
              statusRes.status === 'completed' ||
              statusRes.status === 'cancelled' ||
              statusRes.status === 'error'
            ) {
              stopTransferPolling();
              setTransferWindowVisible(false);
              setTransferJob(null);
              if (statusRes.status === 'completed') {
                setClipboardFeedback(
                  t(
                    `${statusRes.totalItems} item(s) processed in ${destinationDir}.`,
                    `${statusRes.totalItems} item(ns) processado(s) em ${destinationDir}.`
                  )
                );
                if (opType === 'cut') {
                  setClipboard(null);
                }
              } else if (statusRes.status === 'cancelled') {
                setClipboardFeedback(
                  t('Transfer cancelled.', 'Transferência cancelada.')
                );
              } else if (statusRes.error) {
                setClipboardFeedback(statusRes.error);
              }
              await loadSectionData(section, currentPath);
              window.dispatchEvent(new CustomEvent('opnserver:desktop-fs-changed'));
            }
          })
          .catch(() => {
            stopTransferPolling();
            setTransferWindowVisible(false);
          });
      }, 220);
    } catch (err) {
      stopTransferPolling();
      setTransferWindowVisible(false);
      setTransferJob(null);
      const summary =
        clipboard.entries.length === 1
          ? `"${clipboard.entries[0].name}"`
          : `${clipboard.entries.length} ${t('items', 'itens')}`;
      const detail =
        err instanceof Error
          ? err.message
          : `${opLabel}: ${summary} -> "${destinationDir}".`;
      setClipboardFeedback(detail);
    }
  }

  function navigateToSection(next: ExplorerSection, path = '') {
    if (next === section && path === currentPath) {
      return;
    }
    const nextHistory = history.slice(0, historyIndex + 1);
    nextHistory.push({ section: next, path });
    setHistory(nextHistory);
    setHistoryIndex(nextHistory.length - 1);
    setSection(next);
    setCurrentPath(path);
  }

  const canGoBack = historyIndex > 0;
  const canGoForward = historyIndex < history.length - 1;
  const canGoUp =
    section === 'directory' || section === 'fileserver' || section === 'trash';

  function handleGoBack() {
    if (!canGoBack) {
      return;
    }
    const nextIdx = historyIndex - 1;
    const target = history[nextIdx];
    setHistoryIndex(nextIdx);
    setSection(target.section);
    setCurrentPath(target.path);
  }

  function handleGoForward() {
    if (!canGoForward) {
      return;
    }
    const nextIdx = historyIndex + 1;
    const target = history[nextIdx];
    setHistoryIndex(nextIdx);
    setSection(target.section);
    setCurrentPath(target.path);
  }

  function handleGoUp() {
    if (section === 'fileserver' || section === 'trash') {
      navigateToSection('this-pc');
      return;
    }
    if (section !== 'directory') {
      return;
    }
    if (!currentPath || currentPath === '/' || !currentPath.startsWith('/')) {
      navigateToSection('this-pc');
      return;
    }
    const lastSlash = currentPath.lastIndexOf('/');
    const parentPath = lastSlash <= 0 ? '/' : currentPath.slice(0, lastSlash);
    navigateToSection('directory', parentPath);
  }

  async function toggleTreeNode(nodePath: string) {
    const isCurrentlyExpanded = Boolean(expandedTreePaths[nodePath]);
    setExpandedTreePaths((prev) => ({
      ...prev,
      [nodePath]: !isCurrentlyExpanded,
    }));

    if (!isCurrentlyExpanded && !treeChildrenByPath[nodePath]) {
      try {
        const res = await fetchExplorerDirectory(nodePath);
        setTreeChildrenByPath((prev) => ({
          ...prev,
          [nodePath]: res.entries.filter((e) => e.isDirectory),
        }));
      } catch {
        setTreeChildrenByPath((prev) => ({
          ...prev,
          [nodePath]: [],
        }));
      }
    }
  }

  function renderTreeBranch(
    nodePath: string,
    label: string,
    depth: number,
    isDrive = false
  ) {
    const isExpanded = Boolean(expandedTreePaths[nodePath]);
    const children = treeChildrenByPath[nodePath] ?? [];
    const isActive = section === 'directory' && currentPath === nodePath;

    return (
      <div key={nodePath} style={{ display: 'flex', flexDirection: 'column', gap: '2px' }}>
        <button
          type="button"
          className={`${styles.sidebarItem} ${
            isActive ? styles.sidebarItemActive : ''
          }`}
          style={{ paddingLeft: `${10 + depth * 14}px` }}
          onClick={() => navigateToSection('directory', nodePath)}
        >
          <span
            role="button"
            tabIndex={-1}
            aria-label={
              isExpanded
                ? t(`Collapse ${label}`, `Recolher ${label}`)
                : t(`Expand ${label}`, `Expandir ${label}`)
            }
            className={styles.sidebarChevron}
            onClick={(event) => {
              event.stopPropagation();
              void toggleTreeNode(nodePath);
            }}
          >
            {isExpanded ? <ChevronDown16Regular /> : <ChevronRight16Regular />}
          </span>
          {isDrive ? (
            <WinDriveIcon />
          ) : (
            <Win11FolderIcon size={18} />
          )}
          <Text
            size={200}
            style={{
              overflow: 'hidden',
              textOverflow: 'ellipsis',
              whiteSpace: 'nowrap',
            }}
          >
            {label}
          </Text>
        </button>

        {isExpanded &&
          children.map((child) =>
            renderTreeBranch(child.path, getDisplayEntryName(child), depth + 1, false)
          )}
      </div>
    );
  }

  const directoryBreadcrumbs = useMemo(() => {
    if (section !== 'directory' || !currentPath) {
      return [];
    }
    if (currentPath.startsWith(USER_FOLDER_PREFIX)) {
      const folderKey = currentPath.slice(
        USER_FOLDER_PREFIX.length
      ) as UserFolderKey;
      return [
        {
          label: USER_FOLDER_LABELS[folderKey] ?? folderKey,
          path: currentPath,
        },
      ];
    }
    if (!currentPath.startsWith('/')) {
      return [{ label: currentPath, path: currentPath }];
    }
    const segments = currentPath.split('/').filter(Boolean);
    const crumbs: { label: string; path: string }[] = [
      { label: t('System (/)', 'Sistema (/)'), path: '/' },
    ];
    const segmentTranslations: Record<string, string> = {
      'Área de Trabalho': 'Desktop',
      Documentos: 'Documents',
      Imagens: 'Pictures',
      'Vídeos': 'Videos',
    };
    segments.forEach((seg, index) => {
      const displaySeg = !isPt && segmentTranslations[seg] ? segmentTranslations[seg] : seg;
      crumbs.push({
        label: displaySeg,
        path: `/${segments.slice(0, index + 1).join('/')}`,
      });
    });
    return crumbs;
  }, [section, currentPath, isPt, t]);

  return (
    <div
      className={styles.root}
      tabIndex={-1}
      onKeyDown={(event) => {
        const target = event.target as HTMLElement | null;
        if (
          target &&
          (target.tagName === 'INPUT' ||
            target.tagName === 'TEXTAREA' ||
            target.isContentEditable)
        ) {
          return;
        }
        if (event.key === 'Delete') {
          if (section === 'trash') {
            const targetIds = trashItems
              .filter((item) => selectedItemNames.includes(item.id))
              .map((item) => item.id);
            if (targetIds.length > 0) {
              event.preventDefault();
              setConfirmDeleteTrashIds(targetIds);
            }
          } else if (section === 'directory' || section === 'desktop') {
            const movable = selectedEntries.filter((e) => !e.protected);
            if (movable.length > 0) {
              event.preventDefault();
              void handleMoveToTrash(movable);
            }
          }
        }
      }}
    >
      {/* Barra superior de endereço e busca estilo Windows Explorer */}
      <div className={styles.addressRow}>
        <div className={styles.navButtons}>
          <Button
            size="small"
            appearance="subtle"
            icon={<ArrowLeft20Regular />}
            aria-label={t('Back', 'Voltar')}
            title={t('Back', 'Voltar')}
            disabled={!canGoBack}
            onClick={handleGoBack}
          />
          <Button
            size="small"
            appearance="subtle"
            icon={<ArrowRight20Regular />}
            aria-label={t('Forward', 'Avançar')}
            title={t('Forward', 'Avançar')}
            disabled={!canGoForward}
            onClick={handleGoForward}
          />
          <Button
            size="small"
            appearance="subtle"
            icon={<ArrowUp20Regular />}
            aria-label={t('Up', 'Acima')}
            title={t('Up one level', 'Subir um nível')}
            disabled={!canGoUp}
            onClick={handleGoUp}
          />
          <Button
            size="small"
            appearance="subtle"
            icon={
              loading ? <Spinner size="tiny" /> : <ArrowClockwise20Regular />
            }
            aria-label={t('Refresh', 'Atualizar')}
            title={t('Refresh', 'Atualizar')}
            onClick={() => void loadSectionData(section, currentPath)}
          />
        </div>

        <div className={styles.addressBar}>
          {showAddressProgress && (
            <div
              className={styles.addressProgressFill}
              style={{ width: `${addressProgressPct}%` }}
            />
          )}
          <div className={styles.addressBarContent}>
          {section === 'this-pc' && <Desktop20Regular />}
          {section === 'desktop' && <WinDesktopIcon />}
          {section === 'directory' && <Folder20Regular />}
          {section === 'fileserver' && <Server20Regular />}
          {section === 'trash' && (
            <WinTrashIcon hasItems={trashItems.length > 0} />
          )}

          {section === 'this-pc' && (
            <button
              type="button"
              className={`${styles.addressCrumb} ${styles.addressCrumbCurrent}`}
              onClick={() => navigateToSection('this-pc')}
            >
              {t('This PC', 'Este Computador')}
            </button>
          )}

          {section === 'trash' && (
            <button
              type="button"
              className={`${styles.addressCrumb} ${styles.addressCrumbCurrent}`}
              onClick={() => navigateToSection('trash')}
            >
              {t('Recycle Bin', 'Lixeira')}
            </button>
          )}

          {section === 'desktop' && (
            <button
              type="button"
              className={`${styles.addressCrumb} ${styles.addressCrumbCurrent}`}
              onClick={() => navigateToSection('desktop')}
            >
              {t('Desktop', 'Área de Trabalho')}
            </button>
          )}

          {section === 'trash' &&
            (viewMode === 'large-icons' ? (
              filteredTrashItems.length > 0 ? (
                <div
                  className={styles.largeIconsGrid}
                  onContextMenu={(event) => {
                    event.preventDefault();
                    setExplorerContextMenu({
                      kind: 'trash-empty',
                      x: event.clientX,
                      y: event.clientY,
                    });
                  }}
                >
                  {filteredTrashItems.map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      data-explorer-item={item.id}
                      className={`${styles.largeIconTile} ${
                        selectedItemNames.includes(item.id)
                          ? styles.largeIconTileSelected
                          : ''
                      }`}
                      onClick={(event) =>
                        handleSelectSingleOrToggle(
                          item.id,
                          event.ctrlKey || event.metaKey
                        )
                      }
                      onContextMenu={(event) => {
                        event.preventDefault();
                        event.stopPropagation();
                        if (!selectedItemNames.includes(item.id)) {
                          setSelectedItemNames([item.id]);
                        }
                        setExplorerContextMenu({
                          kind: 'trash-entry',
                          x: event.clientX,
                          y: event.clientY,
                          entry: item,
                        });
                      }}
                    >
                      {item.isDirectory ? (
                        <Win11FolderIcon size={48} />
                      ) : (
                        <Win11TextFileIcon size={48} />
                      )}
                      <span className={styles.largeIconLabel}>{item.name}</span>
                    </button>
                  ))}
                </div>
              ) : (
                <div
                  className={styles.emptyState}
                  onContextMenu={(event) => {
                    event.preventDefault();
                    setExplorerContextMenu({
                      kind: 'trash-empty',
                      x: event.clientX,
                      y: event.clientY,
                    });
                  }}
                >
                  <Text size={200}>{t('Recycle Bin is empty.', 'A Lixeira está vazia.')}</Text>
                </div>
              )
            ) : filteredTrashItems.length > 0 ? (
              <Table
                size="small"
                className={styles.detailsTable}
                onContextMenu={(event) => {
                  event.preventDefault();
                  setExplorerContextMenu({
                    kind: 'trash-empty',
                    x: event.clientX,
                    y: event.clientY,
                  });
                }}
              >
                <TableHeader>
                  <TableRow className={styles.detailsHeaderRow}>
                    <TableHeaderCell className={styles.detailsHeaderCell}>
                      {t('Name', 'Nome')}
                    </TableHeaderCell>
                    <TableHeaderCell className={styles.detailsHeaderCell}>
                      {t('Original Location', 'Local original')}
                    </TableHeaderCell>
                    <TableHeaderCell className={styles.detailsHeaderCell}>
                      {t('Date Deleted', 'Data da exclusão')}
                    </TableHeaderCell>
                    <TableHeaderCell className={styles.detailsHeaderCell}>
                      {t('Type', 'Tipo')}
                    </TableHeaderCell>
                    <TableHeaderCell className={styles.detailsHeaderCell}>
                      {t('Size', 'Tamanho')}
                    </TableHeaderCell>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {filteredTrashItems.map((item) => (
                    <TableRow
                      key={item.id}
                      data-explorer-item={item.id}
                      className={styles.detailsRow}
                      style={{
                        backgroundColor: selectedItemNames.includes(item.id)
                          ? '#E5F1FB'
                          : undefined,
                      }}
                      onClick={(event) =>
                        handleSelectSingleOrToggle(
                          item.id,
                          event.ctrlKey || event.metaKey
                        )
                      }
                      onContextMenu={(event) => {
                        event.preventDefault();
                        event.stopPropagation();
                        if (!selectedItemNames.includes(item.id)) {
                          setSelectedItemNames([item.id]);
                        }
                        setExplorerContextMenu({
                          kind: 'trash-entry',
                          x: event.clientX,
                          y: event.clientY,
                          entry: item,
                        });
                      }}
                    >
                      <TableCell className={styles.detailsCell}>
                        <span
                          style={{
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: '6px',
                          }}
                        >
                          {item.isDirectory ? (
                            <Win11FolderIcon size={18} />
                          ) : (
                            <Win11TextFileIcon size={18} />
                          )}
                          {item.name}
                        </span>
                      </TableCell>
                      <TableCell className={styles.detailsCellMuted}>
                        {item.originalParent}
                      </TableCell>
                      <TableCell className={styles.detailsCellMuted}>
                        {formatModifiedDate(item.deletedAt)}
                      </TableCell>
                      <TableCell className={styles.detailsCellMuted}>
                        {getEntryTypeLabel({
                          name: item.name,
                          path: item.originalPath,
                          isDirectory: item.isDirectory,
                          sizeBytes: item.sizeBytes,
                          owner: '',
                          group: '',
                          permissions: '',
                          modifiedAt: item.deletedAt,
                        })}
                      </TableCell>
                      <TableCell className={styles.detailsCellSize}>
                        {item.isDirectory ? '' : formatBytes(item.sizeBytes)}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            ) : (
              <div
                className={styles.emptyState}
                onContextMenu={(event) => {
                  event.preventDefault();
                  setExplorerContextMenu({
                    kind: 'trash-empty',
                    x: event.clientX,
                    y: event.clientY,
                  });
                }}
              >
                <Text size={200}>{t('Recycle Bin is empty.', 'A Lixeira está vazia.')}</Text>
              </div>
            ))}

          {section === 'fileserver' && (
            <>
              <button
                type="button"
                className={styles.addressCrumb}
                onClick={() => navigateToSection('this-pc')}
              >
                {t('This PC', 'Este Computador')}
              </button>
              <span className={styles.addressSeparator}>
                <ChevronRight16Regular />
              </span>
              <button
                type="button"
                className={`${styles.addressCrumb} ${styles.addressCrumbCurrent}`}
                onClick={() => navigateToSection('fileserver')}
              >
                {t('File Server (SMB Shares)', 'File Server (Compartilhamentos SMB)')}
              </button>
            </>
          )}

          {section === 'directory' && (
            <>
              <button
                type="button"
                className={styles.addressCrumb}
                onClick={() => navigateToSection('this-pc')}
              >
                {t('This PC', 'Este Computador')}
              </button>
              {directoryBreadcrumbs.map((crumb, index) => {
                const isLast = index === directoryBreadcrumbs.length - 1;
                return (
                  <span
                    key={crumb.path}
                    style={{ display: 'inline-flex', alignItems: 'center' }}
                  >
                    <span className={styles.addressSeparator}>
                      <ChevronRight16Regular />
                    </span>
                    <button
                      type="button"
                      className={`${styles.addressCrumb} ${
                        isLast ? styles.addressCrumbCurrent : ''
                      }`}
                      onClick={() => navigateToSection('directory', crumb.path)}
                    >
                      {crumb.label}
                    </button>
                  </span>
                );
              })}
            </>
          )}
          </div>
        </div>

        <div className={styles.searchBox}>
          <input
            type="text"
            className={styles.searchNativeInput}
            placeholder={`${t('Search', 'Pesquisar em')} ${
              section === 'this-pc'
                ? t('This PC', 'Este Computador')
                : section === 'desktop'
                  ? t('Desktop', 'Área de Trabalho')
                  : section === 'fileserver'
                    ? 'File Server'
                    : currentPath || t('Directories', 'Diretórios')
            }`}
            aria-label={t('Search File Explorer', 'Pesquisar no Explorer')}
            value={search}
            onChange={(event) => setSearch(event.target.value)}
          />
          <span className={styles.searchIcon}>
            <Search20Regular />
          </span>
        </div>
      </div>

      {/* Barra superior de ações estilo Windows 11 Explorer */}
      <div className={styles.commandBar}>
        <div className={styles.commandGroup}>
          <Button
            size="small"
            appearance="subtle"
            className={styles.commandActionButton}
            icon={<AddCircle20Regular style={{ color: '#0078D4' }} />}
            disabled={section === 'this-pc'}
            title={
              section === 'fileserver'
                ? t('New share', 'Novo compartilhamento')
                : t('New folder', 'Nova pasta')
            }
            onClick={() => {
              if (
                (section === 'directory' && currentPath) ||
                (section === 'desktop' && resolvedDirectoryPath)
              ) {
                startInlineNewFolder();
              }
            }}
          >
            <span className={styles.commandLabelWithChevron}>
              <span>{t('New', 'Novo')}</span>
              <ChevronDown16Regular />
            </span>
          </Button>
          <Divider vertical style={{ height: '20px', margin: '0 6px' }} />
          <Button
            size="small"
            appearance="subtle"
            className={styles.commandIconButton}
            icon={<Cut20Regular />}
            aria-label={t('Cut', 'Recortar')}
            title={t('Cut', 'Recortar')}
            disabled={
              selectedEntries.length === 0 ||
              (section !== 'directory' && section !== 'desktop')
            }
            onClick={() => handleCutEntries(selectedEntries)}
          />
          <Button
            size="small"
            appearance="subtle"
            className={styles.commandIconButton}
            icon={<Copy20Regular />}
            aria-label={t('Copy', 'Copiar')}
            title={t('Copy', 'Copiar')}
            disabled={
              selectedEntries.length === 0 ||
              (section !== 'directory' && section !== 'desktop')
            }
            onClick={() => handleCopyEntries(selectedEntries)}
          />
          <Button
            size="small"
            appearance="subtle"
            className={styles.commandIconButton}
            icon={<ClipboardPaste20Regular />}
            aria-label={t('Paste', 'Colar')}
            title={
              clipboard
                ? `${t('Paste', 'Colar')} (${clipboard.entries.length} ${
                    clipboard.entries.length === 1 ? 'item' : t('items', 'itens')
                  })`
                : t('Clipboard empty', 'Área de transferência vazia')
            }
            disabled={!clipboard || (section !== 'directory' && section !== 'desktop')}
            onClick={() => void handlePaste()}
          />
          <Button
            size="small"
            appearance="subtle"
            className={styles.commandIconButton}
            icon={<Rename20Regular />}
            aria-label={t('Rename', 'Renomear')}
            title={t('Rename', 'Renomear')}
            disabled={
              !selectedItemName ||
              section === 'this-pc' ||
              Boolean(
                entries.find((e) => e.name === selectedItemName)?.protected
              )
            }
            onClick={() => {
              const target = entries.find((e) => e.name === selectedItemName);
              if (target && !target.protected) {
                startInlineRename(target);
              }
            }}
          />
          <Button
            size="small"
            appearance="subtle"
            className={styles.commandIconButton}
            icon={<Share20Regular />}
            aria-label={t('Share', 'Compartilhar')}
            title={t('Share', 'Compartilhar')}
            disabled={!selectedItemName || section === 'this-pc'}
          />
          <Button
            size="small"
            appearance="subtle"
            className={styles.commandIconButton}
            icon={<Delete20Regular />}
            aria-label={t('Delete', 'Excluir')}
            title={
              section === 'trash'
                ? t('Delete permanently', 'Excluir permanentemente')
                : t('Move to Recycle Bin', 'Mover para a Lixeira')
            }
            disabled={
              section === 'trash'
                ? selectedItemNames.length === 0
                : selectedEntries.filter((e) => !e.protected).length === 0
            }
            onClick={() => {
              if (section === 'trash') {
                const targetIds = trashItems
                  .filter((item) => selectedItemNames.includes(item.id))
                  .map((item) => item.id);
                if (targetIds.length > 0) {
                  setConfirmDeleteTrashIds(targetIds);
                }
                return;
              }
              const targets =
                selectedEntries.length > 0
                  ? selectedEntries
                  : entries.filter((e) => e.name === selectedItemName);
              void handleMoveToTrash(targets);
            }}
          />
          {section === 'trash' && (
            <>
              <Divider vertical style={{ height: '20px', margin: '0 6px' }} />
              <Button
                size="small"
                appearance="subtle"
                className={styles.commandActionButton}
                icon={<ArrowClockwise20Regular style={{ color: '#0078D4' }} />}
                disabled={selectedItemNames.length === 0}
                onClick={() => {
                  const targetIds = trashItems
                    .filter((item) => selectedItemNames.includes(item.id))
                    .map((item) => item.id);
                  void handleRestoreTrashItems(targetIds);
                }}
              >
                {t('Restore', 'Restaurar')}
              </Button>
              <Button
                size="small"
                appearance="subtle"
                className={styles.commandActionButton}
                icon={<Delete20Regular style={{ color: '#DC2626' }} />}
                disabled={trashItems.length === 0}
                onClick={() => setConfirmEmptyTrashOpen(true)}
              >
                {t('Empty Recycle Bin', 'Esvaziar Lixeira')}
              </Button>
            </>
          )}
          <Divider vertical style={{ height: '20px', margin: '0 6px' }} />
          <Button
            size="small"
            appearance="subtle"
            className={styles.commandActionButton}
            icon={<ArrowSort20Regular style={{ color: '#0078D4' }} />}
          >
            <span className={styles.commandLabelWithChevron}>
              <span>{t('Sort', 'Classificar')}</span>
              <ChevronDown16Regular />
            </span>
          </Button>
          <Menu
            checkedValues={{ viewMode: [viewMode] }}
            onCheckedValueChange={(_, data) => {
              const selected = data.checkedItems[0];
              if (selected === 'details' || selected === 'large-icons') {
                setViewMode(selected);
              }
            }}
          >
            <MenuTrigger disableButtonEnhancement>
              <Button
                size="small"
                appearance="subtle"
                className={styles.commandActionButton}
                icon={
                  viewMode === 'large-icons' ? (
                    <Grid20Regular style={{ color: '#0078D4' }} />
                  ) : (
                    <LayoutRowTwo20Regular />
                  )
                }
              >
                <span className={styles.commandLabelWithChevron}>
                  <span>{t('View', 'Visualizar')}</span>
                  <ChevronDown16Regular />
                </span>
              </Button>
            </MenuTrigger>
            <MenuPopover className="opn-mmc-menu-popover">
              <MenuList>
                <MenuItemRadio
                  name="viewMode"
                  value="large-icons"
                  icon={<Grid20Regular />}
                >
                  {t('Large icons', 'Ícones grandes')}
                </MenuItemRadio>
                <MenuItemRadio
                  name="viewMode"
                  value="details"
                  icon={<List20Regular />}
                >
                  {t('Details', 'Detalhes')}
                </MenuItemRadio>
              </MenuList>
            </MenuPopover>
          </Menu>
          <Menu
            checkedValues={{ showHidden: showHiddenFiles ? ['showHidden'] : [] }}
            onCheckedValueChange={(_, data) => {
              setShowHiddenFiles(data.checkedItems.includes('showHidden'));
            }}
          >
            <MenuTrigger disableButtonEnhancement>
              <Button
                size="small"
                appearance="subtle"
                className={styles.commandIconButton}
                icon={<MoreHorizontal20Regular />}
                aria-label={t('More options', 'Mais opções')}
                title={t('More options', 'Mais opções')}
              />
            </MenuTrigger>
            <MenuPopover className="opn-mmc-menu-popover">
              <MenuList>
                <MenuItemCheckbox name="showHidden" value="showHidden">
                  {t('Show hidden files', 'Visualizar arquivos ocultos')}
                </MenuItemCheckbox>
                <MenuDivider />
                <MenuItem
                  onClick={() => {
                    setDraftShowMediaFolders(showMediaUserFolders);
                    setUserFoldersDialogOpen(true);
                  }}
                >
                  {t('Enable user folders', 'Habilitar pastas do usuário')}
                </MenuItem>
              </MenuList>
            </MenuPopover>
          </Menu>
        </div>

        <div className={styles.commandGroup}>
          <Button
            size="small"
            appearance="subtle"
            className={styles.commandActionButton}
            icon={<PanelRight20Regular style={{ color: '#0078D4' }} />}
          >
            {t('Details', 'Detalhes')}
          </Button>
        </div>
      </div>

      {/* Corpo com navegação lateral esquerda e área principal */}
      <div className={styles.body}>
        <aside
          className={styles.sidebar}
          style={{ width: `${sidebarWidth}px` }}
        >
          <button
            type="button"
            className={`${styles.sidebarItem} ${
              section === 'directory' && currentPath === '/home/opnserver'
                ? styles.sidebarItemActive
                : ''
            }`}
            onClick={() =>
              navigateToSection('directory', '/home/opnserver')
            }
          >
            <Win11FolderIcon size={18} />
            <Text size={200}>{t('User folder', 'Pasta do usuário')}</Text>
          </button>

          <button
            type="button"
            className={`${styles.sidebarItem} ${
              section === 'desktop' ? styles.sidebarItemActive : ''
            }`}
            onClick={() => navigateToSection('desktop')}
          >
            <WinDesktopIcon />
            <Text size={200}>{t('Desktop', 'Área de Trabalho')}</Text>
          </button>

          <button
            type="button"
            className={`${styles.sidebarItem} ${
              section === 'directory' &&
              currentPath === `${USER_FOLDER_PREFIX}documents`
                ? styles.sidebarItemActive
                : ''
            }`}
            onClick={() =>
              navigateToSection('directory', `${USER_FOLDER_PREFIX}documents`)
            }
          >
            <WinDocumentsIcon />
            <Text size={200}>{t('Documents', 'Documentos')}</Text>
          </button>

          {showMediaUserFolders && (
            <>
              <button
                type="button"
                className={`${styles.sidebarItem} ${
                  section === 'directory' &&
                  currentPath === `${USER_FOLDER_PREFIX}downloads`
                    ? styles.sidebarItemActive
                    : ''
                }`}
                onClick={() =>
                  navigateToSection('directory', `${USER_FOLDER_PREFIX}downloads`)
                }
              >
                <WinDownloadsIcon />
                <Text size={200}>Downloads</Text>
              </button>

              <button
                type="button"
                className={`${styles.sidebarItem} ${
                  section === 'directory' &&
                  currentPath === `${USER_FOLDER_PREFIX}pictures`
                    ? styles.sidebarItemActive
                    : ''
                }`}
                onClick={() =>
                  navigateToSection('directory', `${USER_FOLDER_PREFIX}pictures`)
                }
              >
                <WinPicturesIcon />
                <Text size={200}>{t('Pictures', 'Imagens')}</Text>
              </button>

              <button
                type="button"
                className={`${styles.sidebarItem} ${
                  section === 'directory' &&
                  currentPath === `${USER_FOLDER_PREFIX}videos`
                    ? styles.sidebarItemActive
                    : ''
                }`}
                onClick={() =>
                  navigateToSection('directory', `${USER_FOLDER_PREFIX}videos`)
                }
              >
                <WinVideosIcon />
                <Text size={200}>{t('Videos', 'Vídeos')}</Text>
              </button>
            </>
          )}

          <div className={styles.sidebarDivider} />

          <button
            type="button"
            className={`${styles.sidebarItem} ${
              section === 'this-pc' ? styles.sidebarItemActive : ''
            }`}
            onClick={() => navigateToSection('this-pc')}
            onContextMenu={(event) => {
              event.preventDefault();
              event.stopPropagation();
              setExplorerContextMenu({
                kind: 'this-pc',
                x: event.clientX,
                y: event.clientY,
              });
            }}
          >
            <span
              role="button"
              tabIndex={-1}
              aria-label={
                thisPcExpanded
                  ? t('Collapse This PC', 'Recolher Este Computador')
                  : t('Expand This PC', 'Expandir Este Computador')
              }
              className={styles.sidebarChevron}
              onClick={(event) => {
                event.stopPropagation();
                setThisPcExpanded((prev) => !prev);
              }}
            >
              {thisPcExpanded ? (
                <ChevronDown16Regular />
              ) : (
                <ChevronRight16Regular />
              )}
            </span>
            <WinThisPcIcon />
            <Text size={200}>{t('This PC', 'Este Computador')}</Text>
          </button>

          {thisPcExpanded && renderTreeBranch('/', t('System (/)', 'Sistema (/)'), 1, true)}

          {thisPcExpanded &&
            disks
              .filter((disk) => disk.mountpoint !== '/')
              .map((disk) =>
                renderTreeBranch(disk.mountpoint, disk.mountpoint, 1, true)
              )}

          <div className={styles.sidebarFooter}>
            <div className={styles.sidebarDivider} />

            <button
              type="button"
              className={`${styles.sidebarItem} ${
                section === 'fileserver' ||
                (section === 'directory' && currentPath.startsWith('/srv/shares'))
                  ? styles.sidebarItemActive
                  : ''
              }`}
              onClick={() => navigateToSection('directory', '/srv/shares')}
            >
              <Server20Filled style={{ color: '#038387', flexShrink: 0 }} />
              <Text size={200}>File Server (SMB)</Text>
            </button>
          </div>
        </aside>

        <div
          role="separator"
          aria-orientation="vertical"
          aria-label="Redimensionar painel lateral"
          className={styles.resizeHandle}
          onPointerDown={(event) => {
            event.preventDefault();
            setResizingSidebar({
              startX: event.clientX,
              startWidth: sidebarWidth,
            });
          }}
        />

        <main
          ref={contentRef}
          className={styles.content}
          onPointerDown={(event) => {
            if (event.button !== 0) {
              return;
            }
            if ((event.target as HTMLElement).closest('[data-explorer-item]')) {
              return;
            }
            const rect = event.currentTarget.getBoundingClientRect();
            const startX = event.clientX - rect.left + event.currentTarget.scrollLeft;
            const startY = event.clientY - rect.top + event.currentTarget.scrollTop;
            setSelectedItemNames([]);
            setSelectionBox({
              startX,
              startY,
              currentX: startX,
              currentY: startY,
            });
          }}
          onContextMenu={(event) => {
            event.preventDefault();
            setExplorerContextMenu({
              kind: section === 'fileserver' ? 'fileserver-empty' : 'directory-empty',
              x: event.clientX,
              y: event.clientY,
            });
          }}
        >
          {selectionBox && (
            <div
              className={styles.selectionBox}
              style={{
                left: `${Math.min(selectionBox.startX, selectionBox.currentX)}px`,
                top: `${Math.min(selectionBox.startY, selectionBox.currentY)}px`,
                width: `${Math.abs(selectionBox.currentX - selectionBox.startX)}px`,
                height: `${Math.abs(selectionBox.currentY - selectionBox.startY)}px`,
              }}
            />
          )}
          {error && (
            <MessageBar intent="warning">
              <MessageBarBody>
                {t(
                  'Waiting for FastAPI backend integration:',
                  'Aguardando integração com o backend FastAPI:'
                )}{' '}
                {error}
              </MessageBarBody>
            </MessageBar>
          )}

          {section === 'this-pc' && (
            <>
              <div className={styles.sectionTitleRow}>
                <Text weight="semibold" size={300}>
                  {t('Devices and drives', 'Dispositivos e unidades')}
                </Text>
              </div>

              <div className={styles.disksGrid}>
                {showRootDiskCard && (
                  <button
                    type="button"
                    data-explorer-item={t('Root Disk (/)', 'Disco Raiz (/)')}
                    className={`${styles.diskCard} ${
                      selectedItemNames.includes(t('Root Disk (/)', 'Disco Raiz (/)'))
                        ? styles.diskCardSelected
                        : ''
                    }`}
                    onClick={(event) =>
                      handleSelectSingleOrToggle(
                        t('Root Disk (/)', 'Disco Raiz (/)'),
                        event.ctrlKey || event.metaKey
                      )
                    }
                    onDoubleClick={() => navigateToSection('directory', '/')}
                    onContextMenu={(event) => {
                      event.preventDefault();
                      event.stopPropagation();
                      const rootLabel = t('Root Disk (/)', 'Disco Raiz (/)');
                      setSelectedItemNames([rootLabel]);
                      setExplorerContextMenu({
                        kind: 'disk',
                        x: event.clientX,
                        y: event.clientY,
                        mountpoint: '/',
                        label: rootLabel,
                      });
                    }}
                  >
                    <div className={styles.diskIconWrap}>
                      <div style={{ transform: 'scale(1.85)' }}>
                        <WinDriveIcon />
                      </div>
                    </div>
                    <div className={styles.diskInfo}>
                      <span className={styles.diskTitle}>
                        {t('Root Disk (/)', 'Disco Raiz (/)')}
                      </span>
                      <div className={styles.diskBarTrack}>
                        <div
                          className={styles.diskBarFill}
                          style={{
                            width: `${Math.min(
                              100,
                              Math.max(0, rootDisk ? rootDisk.usagePercent : 0)
                            )}%`,
                            backgroundColor:
                              rootDisk && rootDisk.usagePercent >= 90
                                ? '#C42B1C'
                                : '#0070C0',
                          }}
                        />
                      </div>
                      <span className={styles.diskSubtext}>
                        {rootDisk
                          ? `${rootDisk.freeGb
                              .toFixed(1)
                              .replace('.', isPt ? ',' : '.')} GB ${t('free of', 'livre(s) de')} ${rootDisk.totalGb
                              .toFixed(1)
                              .replace('.', isPt ? ',' : '.')} GB`
                          : t('Waiting for /api/explorer/disks', 'Aguardando /api/explorer/disks')}
                      </span>
                    </div>
                  </button>
                )}

                {otherFilteredDisks.map((disk) => (
                  <button
                    key={disk.mountpoint}
                    type="button"
                    data-explorer-item={disk.mountpoint}
                    className={`${styles.diskCard} ${
                      selectedItemNames.includes(disk.mountpoint)
                        ? styles.diskCardSelected
                        : ''
                    }`}
                    onClick={(event) =>
                      handleSelectSingleOrToggle(
                        disk.mountpoint,
                        event.ctrlKey || event.metaKey
                      )
                    }
                    onDoubleClick={() =>
                      navigateToSection('directory', disk.mountpoint)
                    }
                    onContextMenu={(event) => {
                      event.preventDefault();
                      event.stopPropagation();
                      setSelectedItemNames([disk.mountpoint]);
                      setExplorerContextMenu({
                        kind: 'disk',
                        x: event.clientX,
                        y: event.clientY,
                        mountpoint: disk.mountpoint,
                        label: `${t('Disk', 'Disco')} (${disk.mountpoint})`,
                      });
                    }}
                  >
                    <div className={styles.diskIconWrap}>
                      <div style={{ transform: 'scale(1.85)' }}>
                        <WinDriveIcon />
                      </div>
                    </div>
                    <div className={styles.diskInfo}>
                      <span className={styles.diskTitle}>
                        {t('Disk', 'Disco')} ({disk.mountpoint})
                      </span>
                      <div className={styles.diskBarTrack}>
                        <div
                          className={styles.diskBarFill}
                          style={{
                            width: `${Math.min(
                              100,
                              Math.max(0, disk.usagePercent)
                            )}%`,
                            backgroundColor:
                              disk.usagePercent >= 90 ? '#C42B1C' : '#0070C0',
                          }}
                        />
                      </div>
                      <span className={styles.diskSubtext}>
                        {disk.freeGb.toFixed(1).replace('.', isPt ? ',' : '.')} GB{' '}
                        {t('free of', 'livre(s) de')}{' '}
                        {disk.totalGb.toFixed(1).replace('.', ',')} GB
                      </span>
                    </div>
                  </button>
                ))}

                {showFileServerDiskCard && (
                  <button
                    key="/srv/shares"
                    type="button"
                    data-explorer-item="/srv/shares"
                    className={`${styles.diskCard} ${
                      selectedItemNames.includes('/srv/shares')
                        ? styles.diskCardSelected
                        : ''
                    }`}
                    onClick={(event) =>
                      handleSelectSingleOrToggle(
                        '/srv/shares',
                        event.ctrlKey || event.metaKey
                      )
                    }
                    onDoubleClick={() =>
                      navigateToSection('directory', '/srv/shares')
                    }
                    onContextMenu={(event) => {
                      event.preventDefault();
                      event.stopPropagation();
                      setSelectedItemNames(['/srv/shares']);
                      setExplorerContextMenu({
                        kind: 'disk',
                        x: event.clientX,
                        y: event.clientY,
                        mountpoint: '/srv/shares',
                        label: 'File Server (/srv/shares)',
                      });
                    }}
                  >
                    <div className={styles.diskIconWrap}>
                      <div style={{ transform: 'scale(1.85)' }}>
                        <WinDriveIcon />
                      </div>
                    </div>
                    <div className={styles.diskInfo}>
                      <span className={styles.diskTitle}>
                        File Server (/srv/shares)
                      </span>
                      <div className={styles.diskBarTrack}>
                        <div
                          className={styles.diskBarFill}
                          style={{
                            width: `${Math.min(
                              100,
                              Math.max(
                                0,
                                fileServerDisk ? fileServerDisk.usagePercent : 0
                              )
                            )}%`,
                            backgroundColor:
                              fileServerDisk && fileServerDisk.usagePercent >= 90
                                ? '#C42B1C'
                                : '#0070C0',
                          }}
                        />
                      </div>
                      <span className={styles.diskSubtext}>
                        {fileServerDisk
                          ? `${fileServerDisk.freeGb
                              .toFixed(1)
                              .replace('.', isPt ? ',' : '.')} GB ${t('free of', 'livre(s) de')} ${fileServerDisk.totalGb
                              .toFixed(1)
                              .replace('.', isPt ? ',' : '.')} GB`
                          : t('Waiting for /api/explorer/disks', 'Aguardando /api/explorer/disks')}
                      </span>
                    </div>
                  </button>
                )}
              </div>
            </>
          )}

          {section === 'desktop' &&
            (viewMode === 'large-icons' ? (
              filteredDesktopPrograms.length > 0 ||
              filteredEntries.length > 0 ||
              pendingNewFolderParent !== null ? (
                <div className={styles.largeIconsGrid}>
                  {pendingNewFolderParent !== null && (
                    <div
                      className={`${styles.largeIconTile} ${styles.largeIconTileSelected}`}
                      onClick={(event) => event.stopPropagation()}
                    >
                      <Win11FolderIcon size={48} />
                      <textarea
                        ref={(el) => {
                          pendingNewFolderRef.current = el;
                        }}
                        rows={1}
                        value={pendingNewFolderInput}
                        className={styles.inlineRenameInputLarge}
                        onChange={(event) =>
                          setPendingNewFolderInput(
                            event.target.value.replace(/[\r\n]+/g, '')
                          )
                        }
                        onBlur={() => {
                          void commitInlineNewFolder();
                        }}
                        onClick={(event) => event.stopPropagation()}
                        onDoubleClick={(event) => event.stopPropagation()}
                        onMouseDown={(event) => event.stopPropagation()}
                        onContextMenu={(event) => event.stopPropagation()}
                        onKeyDown={(event) => {
                          event.stopPropagation();
                          if (event.key === 'Enter') {
                            event.preventDefault();
                            void commitInlineNewFolder();
                          } else if (event.key === 'Escape') {
                            event.preventDefault();
                            pendingNewFolderLockRef.current = true;
                            setPendingNewFolderParent(null);
                          }
                        }}
                      />
                    </div>
                  )}
                  {filteredDesktopPrograms.map((mod) => (
                    <button
                      key={mod.id}
                      type="button"
                      data-explorer-item={mod.title}
                      className={`${styles.largeIconTile} ${
                        selectedItemNames.includes(mod.title)
                          ? styles.largeIconTileSelected
                          : ''
                      }`}
                      onClick={(event) =>
                        handleSelectSingleOrToggle(
                          mod.title,
                          event.ctrlKey || event.metaKey
                        )
                      }
                      onDoubleClick={() => onOpenModule?.(mod.id)}
                      title={mod.description}
                    >
                      <ModuleIcon module={mod} size={48} />
                      <span className={styles.largeIconLabel}>
                        {getModuleTitle(mod, language)}
                      </span>
                    </button>
                  ))}
                  {filteredEntries.map((entry) => (
                    <button
                      key={entry.path}
                      type="button"
                      data-explorer-item={entry.name}
                      className={`${styles.largeIconTile} ${
                        selectedItemNames.includes(entry.name)
                          ? styles.largeIconTileSelected
                          : ''
                      }`}
                      onClick={(event) =>
                        handleSelectSingleOrToggle(
                          entry.name,
                          event.ctrlKey || event.metaKey
                        )
                      }
                      onDoubleClick={() => {
                        if (entry.isDirectory) {
                          navigateToSection('directory', entry.path);
                        } else {
                          onOpenModule?.('notepad', { filePath: entry.path });
                        }
                      }}
                      onContextMenu={(event) => {
                        event.preventDefault();
                        event.stopPropagation();
                        if (!selectedItemNames.includes(entry.name)) {
                          setSelectedItemNames([entry.name]);
                        }
                        setExplorerContextMenu({
                          kind: 'entry',
                          x: event.clientX,
                          y: event.clientY,
                          entry,
                        });
                      }}
                      title={entry.path}
                    >
                      {entry.isDirectory ? (
                        <Win11FolderIcon size={48} />
                      ) : (
                        <Win11TextFileIcon size={48} />
                      )}
                      {renameTarget?.path === entry.path ? (
                        <textarea
                          ref={(el) => {
                            renameInputRef.current = el;
                          }}
                          rows={1}
                          value={renameInput}
                          disabled={renaming}
                          className={styles.inlineRenameInputLarge}
                          onChange={(event) =>
                            setRenameInput(
                              event.target.value.replace(/[\r\n]+/g, '')
                            )
                          }
                          onBlur={() => {
                            void commitInlineRename();
                          }}
                          onClick={(event) => event.stopPropagation()}
                          onDoubleClick={(event) => event.stopPropagation()}
                          onMouseDown={(event) => event.stopPropagation()}
                          onContextMenu={(event) => event.stopPropagation()}
                          onKeyDown={(event) => {
                            event.stopPropagation();
                            if (event.key === 'Enter') {
                              event.preventDefault();
                              void commitInlineRename();
                            } else if (event.key === 'Escape') {
                              event.preventDefault();
                              cancelInlineRename();
                            }
                          }}
                        />
                      ) : (
                        <span className={styles.largeIconLabel}>{getDisplayEntryName(entry)}</span>
                      )}
                    </button>
                  ))}
                </div>
              ) : (
                <div className={styles.emptyState}>
                  <Text size={200}>
                    {t('No items found on Desktop.', 'Nenhum item encontrado na Área de Trabalho.')}
                  </Text>
                </div>
              )
            ) : (
              <Table
                size="small"
                className={styles.detailsTable}
                aria-label={t('Desktop items', 'Itens da Área de Trabalho')}
              >
                <TableHeader>
                  <TableRow className={styles.detailsHeaderRow}>
                    <TableHeaderCell className={styles.detailsHeaderCell}>
                      {t('Name', 'Nome')}
                    </TableHeaderCell>
                    <TableHeaderCell className={styles.detailsHeaderCell}>
                      {t('Date modified', 'Data')}
                    </TableHeaderCell>
                    <TableHeaderCell className={styles.detailsHeaderCell}>
                      {t('Type', 'Tipo')}
                    </TableHeaderCell>
                    <TableHeaderCell className={styles.detailsHeaderCell}>
                      {t('Size', 'Tamanho')}
                    </TableHeaderCell>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {pendingNewFolderParent !== null && (
                    <TableRow
                      className={styles.detailsRow}
                      style={{ backgroundColor: '#E5F1FB' }}
                    >
                      <TableCell className={styles.detailsCell}>
                        <span
                          style={{
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: '6px',
                          }}
                        >
                          <Win11FolderIcon size={18} />
                          <input
                            ref={(el) => {
                              pendingNewFolderRef.current = el;
                            }}
                            type="text"
                            value={pendingNewFolderInput}
                            className={styles.inlineRenameInput}
                            onChange={(event) =>
                              setPendingNewFolderInput(event.target.value)
                            }
                            onBlur={() => {
                              void commitInlineNewFolder();
                            }}
                            onClick={(event) => event.stopPropagation()}
                            onDoubleClick={(event) => event.stopPropagation()}
                            onMouseDown={(event) => event.stopPropagation()}
                            onContextMenu={(event) => event.stopPropagation()}
                            onKeyDown={(event) => {
                              event.stopPropagation();
                              if (event.key === 'Enter') {
                                event.preventDefault();
                                void commitInlineNewFolder();
                              } else if (event.key === 'Escape') {
                                event.preventDefault();
                                pendingNewFolderLockRef.current = true;
                                setPendingNewFolderParent(null);
                              }
                            }}
                          />
                        </span>
                      </TableCell>
                      <TableCell className={styles.detailsCellMuted} />
                      <TableCell className={styles.detailsCellMuted}>
                        {t('File folder', 'Pasta de arquivos')}
                      </TableCell>
                      <TableCell className={styles.detailsCellSize} />
                    </TableRow>
                  )}
                  {filteredDesktopPrograms.map((mod) => (
                    <TableRow
                      key={mod.id}
                      data-explorer-item={mod.title}
                      className={styles.detailsRow}
                      style={{
                        backgroundColor: selectedItemNames.includes(mod.title)
                          ? '#E5F1FB'
                          : undefined,
                      }}
                      onClick={(event) =>
                        handleSelectSingleOrToggle(
                          mod.title,
                          event.ctrlKey || event.metaKey
                        )
                      }
                      onDoubleClick={() => onOpenModule?.(mod.id)}
                    >
                      <TableCell className={styles.detailsCell}>
                        <span
                          style={{
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: '6px',
                          }}
                        >
                          <ModuleIcon module={mod} size={18} />
                          <span>{getModuleTitle(mod, language)}</span>
                        </span>
                      </TableCell>
                      <TableCell className={styles.detailsCellMuted} />
                      <TableCell className={styles.detailsCellMuted}>
                        {t('Application shortcut', 'Atalho de aplicativo')}
                      </TableCell>
                      <TableCell className={styles.detailsCellSize} />
                    </TableRow>
                  ))}
                  {filteredEntries.map((entry) => (
                    <TableRow
                      key={entry.path}
                      data-explorer-item={entry.name}
                      className={styles.detailsRow}
                      style={{
                        backgroundColor: selectedItemNames.includes(entry.name)
                          ? '#E5F1FB'
                          : undefined,
                      }}
                      onClick={(event) =>
                        handleSelectSingleOrToggle(
                          entry.name,
                          event.ctrlKey || event.metaKey
                        )
                      }
                      onDoubleClick={() => {
                        if (entry.isDirectory) {
                          navigateToSection('directory', entry.path);
                        } else {
                          onOpenModule?.('notepad', { filePath: entry.path });
                        }
                      }}
                      onContextMenu={(event) => {
                        event.preventDefault();
                        event.stopPropagation();
                        if (!selectedItemNames.includes(entry.name)) {
                          setSelectedItemNames([entry.name]);
                        }
                        setExplorerContextMenu({
                          kind: 'entry',
                          x: event.clientX,
                          y: event.clientY,
                          entry,
                        });
                      }}
                    >
                      <TableCell className={styles.detailsCell}>
                        <span
                          style={{
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: '6px',
                          }}
                        >
                          {entry.isDirectory ? (
                            <Win11FolderIcon size={18} />
                          ) : (
                            <Win11TextFileIcon size={18} />
                          )}
                          {renameTarget?.path === entry.path ? (
                            <input
                              ref={(el) => {
                                renameInputRef.current = el;
                              }}
                              type="text"
                              value={renameInput}
                              disabled={renaming}
                              className={styles.inlineRenameInput}
                              onChange={(event) =>
                                setRenameInput(event.target.value)
                              }
                              onBlur={() => {
                                void commitInlineRename();
                              }}
                              onClick={(event) => event.stopPropagation()}
                              onDoubleClick={(event) => event.stopPropagation()}
                              onMouseDown={(event) => event.stopPropagation()}
                              onContextMenu={(event) => event.stopPropagation()}
                              onKeyDown={(event) => {
                                event.stopPropagation();
                                if (event.key === 'Enter') {
                                  event.preventDefault();
                                  void commitInlineRename();
                                } else if (event.key === 'Escape') {
                                  event.preventDefault();
                                  cancelInlineRename();
                                }
                              }}
                            />
                          ) : (
                            <span>{getDisplayEntryName(entry)}</span>
                          )}
                        </span>
                      </TableCell>
                      <TableCell className={styles.detailsCellMuted}>
                        {formatModifiedDate(entry.modifiedAt)}
                      </TableCell>
                      <TableCell className={styles.detailsCellMuted}>
                        {getEntryTypeLabel(entry)}
                      </TableCell>
                      <TableCell className={styles.detailsCellSize}>
                        {entry.isDirectory ? '' : formatBytes(entry.sizeBytes)}
                      </TableCell>
                    </TableRow>
                  ))}
                  {filteredDesktopPrograms.length === 0 &&
                    filteredEntries.length === 0 &&
                    pendingNewFolderParent === null && (
                    <TableRow className={styles.detailsRow}>
                      <TableCell colSpan={4} className={styles.detailsCellMuted}>
                        {t('No items found on Desktop.', 'Nenhum item encontrado na Área de Trabalho.')}
                      </TableCell>
                    </TableRow>
                  )}
                </TableBody>
              </Table>
            ))}

          {section === 'directory' &&
            (viewMode === 'large-icons' ? (
              filteredEntries.length > 0 || pendingNewFolderParent !== null ? (
                <div className={styles.largeIconsGrid}>
                  {pendingNewFolderParent !== null && (
                    <div
                      className={`${styles.largeIconTile} ${styles.largeIconTileSelected}`}
                      onClick={(event) => event.stopPropagation()}
                    >
                      <Win11FolderIcon size={48} />
                      <textarea
                        ref={(el) => {
                          pendingNewFolderRef.current = el;
                        }}
                        rows={1}
                        value={pendingNewFolderInput}
                        className={styles.inlineRenameInputLarge}
                        onChange={(event) =>
                          setPendingNewFolderInput(
                            event.target.value.replace(/[\r\n]+/g, '')
                          )
                        }
                        onBlur={() => {
                          void commitInlineNewFolder();
                        }}
                        onClick={(event) => event.stopPropagation()}
                        onDoubleClick={(event) => event.stopPropagation()}
                        onMouseDown={(event) => event.stopPropagation()}
                        onContextMenu={(event) => event.stopPropagation()}
                        onKeyDown={(event) => {
                          event.stopPropagation();
                          if (event.key === 'Enter') {
                            event.preventDefault();
                            void commitInlineNewFolder();
                          } else if (event.key === 'Escape') {
                            event.preventDefault();
                            pendingNewFolderLockRef.current = true;
                            setPendingNewFolderParent(null);
                          }
                        }}
                      />
                    </div>
                  )}
                  {filteredEntries.map((entry) => (
                    <button
                      key={entry.path}
                      type="button"
                      data-explorer-item={entry.name}
                      className={`${styles.largeIconTile} ${
                        selectedItemNames.includes(entry.name)
                          ? styles.largeIconTileSelected
                          : ''
                      }`}
                      style={{
                        opacity:
                          clipboard?.operation === 'cut' &&
                          clipboard.entries.some((e) => e.path === entry.path)
                            ? 0.55
                            : 1,
                      }}
                      onClick={(event) =>
                        handleSelectSingleOrToggle(
                          entry.name,
                          event.ctrlKey || event.metaKey
                        )
                      }
                      onDoubleClick={() => {
                        if (entry.isDirectory) {
                          navigateToSection('directory', entry.path);
                        } else if (isTextEditableFile(entry.name)) {
                          onOpenModule?.('notepad', { filePath: entry.path });
                        }
                      }}
                      onContextMenu={(event) => {
                        event.preventDefault();
                        event.stopPropagation();
                        if (!selectedItemNames.includes(entry.name)) {
                          setSelectedItemNames([entry.name]);
                        }
                        setExplorerContextMenu({
                          kind: 'entry',
                          x: event.clientX,
                          y: event.clientY,
                          entry,
                        });
                      }}
                    >
                      {entry.isDirectory ? (
                        <Win11FolderIcon size={48} />
                      ) : (
                        <Win11TextFileIcon size={48} />
                      )}
                      {renameTarget?.path === entry.path ? (
                        <textarea
                          ref={(el) => {
                            renameInputRef.current = el;
                          }}
                          rows={1}
                          value={renameInput}
                          disabled={renaming}
                          className={styles.inlineRenameInputLarge}
                          onChange={(event) =>
                            setRenameInput(
                              event.target.value.replace(/[\r\n]+/g, '')
                            )
                          }
                          onBlur={() => {
                            void commitInlineRename();
                          }}
                          onClick={(event) => event.stopPropagation()}
                          onDoubleClick={(event) => event.stopPropagation()}
                          onMouseDown={(event) => event.stopPropagation()}
                          onContextMenu={(event) => event.stopPropagation()}
                          onKeyDown={(event) => {
                            event.stopPropagation();
                            if (event.key === 'Enter') {
                              event.preventDefault();
                              void commitInlineRename();
                            } else if (event.key === 'Escape') {
                              event.preventDefault();
                              cancelInlineRename();
                            }
                          }}
                        />
                      ) : (
                        <span className={styles.largeIconLabel}>{getDisplayEntryName(entry)}</span>
                      )}
                    </button>
                  ))}
                </div>
              ) : (
                <div className={styles.emptyState}>
                  <Text size={200}>
                    {userFolderNotice ??
                      t('This folder is empty.', 'Esta pasta está vazia.')}
                  </Text>
                </div>
              )
            ) : filteredEntries.length > 0 || pendingNewFolderParent !== null ? (
              <Table size="small" className={styles.detailsTable}>
                <TableHeader>
                  <TableRow className={styles.detailsHeaderRow}>
                    <TableHeaderCell className={styles.detailsHeaderCell}>
                      {t('Name', 'Nome')}
                    </TableHeaderCell>
                    <TableHeaderCell className={styles.detailsHeaderCell}>
                      {t('Date modified', 'Data')}
                    </TableHeaderCell>
                    <TableHeaderCell className={styles.detailsHeaderCell}>
                      {t('Type', 'Tipo')}
                    </TableHeaderCell>
                    <TableHeaderCell className={styles.detailsHeaderCell}>
                      {t('Size', 'Tamanho')}
                    </TableHeaderCell>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {pendingNewFolderParent !== null && (
                    <TableRow
                      className={styles.detailsRow}
                      style={{ backgroundColor: '#E5F1FB' }}
                    >
                      <TableCell className={styles.detailsCell}>
                        <span
                          style={{
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: '6px',
                          }}
                        >
                          <Win11FolderIcon size={18} />
                          <input
                            ref={(el) => {
                              pendingNewFolderRef.current = el;
                            }}
                            type="text"
                            value={pendingNewFolderInput}
                            className={styles.inlineRenameInput}
                            onChange={(event) =>
                              setPendingNewFolderInput(event.target.value)
                            }
                            onBlur={() => {
                              void commitInlineNewFolder();
                            }}
                            onClick={(event) => event.stopPropagation()}
                            onDoubleClick={(event) => event.stopPropagation()}
                            onMouseDown={(event) => event.stopPropagation()}
                            onContextMenu={(event) => event.stopPropagation()}
                            onKeyDown={(event) => {
                              event.stopPropagation();
                              if (event.key === 'Enter') {
                                event.preventDefault();
                                void commitInlineNewFolder();
                              } else if (event.key === 'Escape') {
                                event.preventDefault();
                                pendingNewFolderLockRef.current = true;
                                setPendingNewFolderParent(null);
                              }
                            }}
                          />
                        </span>
                      </TableCell>
                      <TableCell className={styles.detailsCellMuted} />
                      <TableCell className={styles.detailsCellMuted}>
                        Pasta de arquivos
                      </TableCell>
                      <TableCell className={styles.detailsCellSize} />
                    </TableRow>
                  )}
                  {filteredEntries.map((entry) => (
                    <TableRow
                      key={entry.path}
                      data-explorer-item={entry.name}
                      className={styles.detailsRow}
                      style={{
                        backgroundColor: selectedItemNames.includes(entry.name)
                          ? '#E5F1FB'
                          : undefined,
                        opacity:
                          clipboard?.operation === 'cut' &&
                          clipboard.entries.some((e) => e.path === entry.path)
                            ? 0.55
                            : 1,
                      }}
                      onClick={(event) =>
                        handleSelectSingleOrToggle(
                          entry.name,
                          event.ctrlKey || event.metaKey
                        )
                      }
                      onDoubleClick={() => {
                        if (entry.isDirectory) {
                          navigateToSection('directory', entry.path);
                        } else if (isTextEditableFile(entry.name)) {
                          onOpenModule?.('notepad', { filePath: entry.path });
                        }
                      }}
                      onContextMenu={(event) => {
                        event.preventDefault();
                        event.stopPropagation();
                        if (!selectedItemNames.includes(entry.name)) {
                          setSelectedItemNames([entry.name]);
                        }
                        setExplorerContextMenu({
                          kind: 'entry',
                          x: event.clientX,
                          y: event.clientY,
                          entry,
                        });
                      }}
                    >
                      <TableCell className={styles.detailsCell}>
                        <span
                          style={{
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: '6px',
                          }}
                        >
                          {entry.isDirectory ? (
                            <Win11FolderIcon size={18} />
                          ) : (
                            <Win11TextFileIcon size={18} />
                          )}
                          {renameTarget?.path === entry.path ? (
                            <input
                              ref={(el) => {
                                renameInputRef.current = el;
                              }}
                              type="text"
                              value={renameInput}
                              disabled={renaming}
                              className={styles.inlineRenameInput}
                              onChange={(event) =>
                                setRenameInput(event.target.value)
                              }
                              onBlur={() => {
                                void commitInlineRename();
                              }}
                              onClick={(event) => event.stopPropagation()}
                              onDoubleClick={(event) => event.stopPropagation()}
                              onMouseDown={(event) => event.stopPropagation()}
                              onContextMenu={(event) => event.stopPropagation()}
                              onKeyDown={(event) => {
                                event.stopPropagation();
                                if (event.key === 'Enter') {
                                  event.preventDefault();
                                  void commitInlineRename();
                                } else if (event.key === 'Escape') {
                                  event.preventDefault();
                                  cancelInlineRename();
                                }
                              }}
                            />
                          ) : (
                            getDisplayEntryName(entry)
                          )}
                        </span>
                      </TableCell>
                      <TableCell className={styles.detailsCellMuted}>
                        {formatModifiedDate(entry.modifiedAt)}
                      </TableCell>
                      <TableCell className={styles.detailsCellMuted}>
                        {getEntryTypeLabel(entry)}
                      </TableCell>
                      <TableCell className={styles.detailsCellSize}>
                        {entry.isDirectory ? '' : formatBytes(entry.sizeBytes)}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            ) : (
              <div className={styles.emptyState}>
                <Text size={200}>
                  {userFolderNotice ?? 'Esta pasta está vazia.'}
                </Text>
              </div>
            ))}

          {section === 'trash' &&
            (viewMode === 'large-icons' ? (
              filteredTrashItems.length > 0 ? (
                <div
                  className={styles.largeIconsGrid}
                  onContextMenu={(event) => {
                    event.preventDefault();
                    setExplorerContextMenu({
                      kind: 'trash-empty',
                      x: event.clientX,
                      y: event.clientY,
                    });
                  }}
                >
                  {filteredTrashItems.map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      data-explorer-item={item.id}
                      className={`${styles.largeIconTile} ${
                        selectedItemNames.includes(item.id)
                          ? styles.largeIconTileSelected
                          : ''
                      }`}
                      onClick={(event) =>
                        handleSelectSingleOrToggle(
                          item.id,
                          event.ctrlKey || event.metaKey
                        )
                      }
                      onContextMenu={(event) => {
                        event.preventDefault();
                        event.stopPropagation();
                        if (!selectedItemNames.includes(item.id)) {
                          setSelectedItemNames([item.id]);
                        }
                        setExplorerContextMenu({
                          kind: 'trash-entry',
                          x: event.clientX,
                          y: event.clientY,
                          entry: item,
                        });
                      }}
                    >
                      {item.isDirectory ? (
                        <Win11FolderIcon size={48} />
                      ) : (
                        <Win11TextFileIcon size={48} />
                      )}
                      <span className={styles.largeIconLabel}>{item.name}</span>
                    </button>
                  ))}
                </div>
              ) : (
                <div
                  className={styles.emptyState}
                  onContextMenu={(event) => {
                    event.preventDefault();
                    setExplorerContextMenu({
                      kind: 'trash-empty',
                      x: event.clientX,
                      y: event.clientY,
                    });
                  }}
                >
                  <Text size={200}>{t('Recycle Bin is empty.', 'A Lixeira está vazia.')}</Text>
                </div>
              )
            ) : filteredTrashItems.length > 0 ? (
              <Table
                size="small"
                className={styles.detailsTable}
                onContextMenu={(event) => {
                  event.preventDefault();
                  setExplorerContextMenu({
                    kind: 'trash-empty',
                    x: event.clientX,
                    y: event.clientY,
                  });
                }}
              >
                <TableHeader>
                  <TableRow className={styles.detailsHeaderRow}>
                    <TableHeaderCell className={styles.detailsHeaderCell}>
                      {t('Name', 'Nome')}
                    </TableHeaderCell>
                    <TableHeaderCell className={styles.detailsHeaderCell}>
                      {t('Original Location', 'Local original')}
                    </TableHeaderCell>
                    <TableHeaderCell className={styles.detailsHeaderCell}>
                      {t('Date Deleted', 'Data da exclusão')}
                    </TableHeaderCell>
                    <TableHeaderCell className={styles.detailsHeaderCell}>
                      {t('Type', 'Tipo')}
                    </TableHeaderCell>
                    <TableHeaderCell className={styles.detailsHeaderCell}>
                      {t('Size', 'Tamanho')}
                    </TableHeaderCell>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {filteredTrashItems.map((item) => (
                    <TableRow
                      key={item.id}
                      data-explorer-item={item.id}
                      className={styles.detailsRow}
                      style={{
                        backgroundColor: selectedItemNames.includes(item.id)
                          ? '#E5F1FB'
                          : undefined,
                      }}
                      onClick={(event) =>
                        handleSelectSingleOrToggle(
                          item.id,
                          event.ctrlKey || event.metaKey
                        )
                      }
                      onContextMenu={(event) => {
                        event.preventDefault();
                        event.stopPropagation();
                        if (!selectedItemNames.includes(item.id)) {
                          setSelectedItemNames([item.id]);
                        }
                        setExplorerContextMenu({
                          kind: 'trash-entry',
                          x: event.clientX,
                          y: event.clientY,
                          entry: item,
                        });
                      }}
                    >
                      <TableCell className={styles.detailsCell}>
                        <span
                          style={{
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: '6px',
                          }}
                        >
                          {item.isDirectory ? (
                            <Win11FolderIcon size={18} />
                          ) : (
                            <Win11TextFileIcon size={18} />
                          )}
                          {item.name}
                        </span>
                      </TableCell>
                      <TableCell className={styles.detailsCellMuted}>
                        {item.originalParent}
                      </TableCell>
                      <TableCell className={styles.detailsCellMuted}>
                        {formatModifiedDate(item.deletedAt)}
                      </TableCell>
                      <TableCell className={styles.detailsCellMuted}>
                        {getEntryTypeLabel({
                          name: item.name,
                          path: item.originalPath,
                          isDirectory: item.isDirectory,
                          sizeBytes: item.sizeBytes,
                          owner: '',
                          group: '',
                          permissions: '',
                          modifiedAt: item.deletedAt,
                        })}
                      </TableCell>
                      <TableCell className={styles.detailsCellSize}>
                        {item.isDirectory ? '' : formatBytes(item.sizeBytes)}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            ) : (
              <div
                className={styles.emptyState}
                onContextMenu={(event) => {
                  event.preventDefault();
                  setExplorerContextMenu({
                    kind: 'trash-empty',
                    x: event.clientX,
                    y: event.clientY,
                  });
                }}
              >
                <Text size={200}>{t('Recycle Bin is empty.', 'A Lixeira está vazia.')}</Text>
              </div>
            ))}

          {section === 'fileserver' &&
            (viewMode === 'large-icons' ? (
              filteredShares.length > 0 ? (
                <div
                  className={styles.largeIconsGrid}
                  onContextMenu={(event) => {
                    event.preventDefault();
                    setExplorerContextMenu({
                      kind: 'fileserver-empty',
                      x: event.clientX,
                      y: event.clientY,
                    });
                  }}
                >
                  {filteredShares.map((share) => {
                    const isSelected = selectedItemNames.includes(share.name);
                    return (
                      <button
                        key={share.name}
                        type="button"
                        data-explorer-item={share.name}
                        className={`${styles.largeIconTile} ${
                          isSelected ? styles.largeIconTileSelected : ''
                        }`}
                        onClick={(event) =>
                          handleSelectSingleOrToggle(
                            share.name,
                            event.ctrlKey || event.metaKey
                          )
                        }
                        onDoubleClick={() => {
                          if (share.path) {
                            navigateToSection('directory', share.path);
                          }
                        }}
                        onContextMenu={(event) => {
                          event.preventDefault();
                          event.stopPropagation();
                          if (!selectedItemNames.includes(share.name)) {
                            setSelectedItemNames([share.name]);
                          }
                          setExplorerContextMenu({
                            kind: 'fileserver-share',
                            x: event.clientX,
                            y: event.clientY,
                            share,
                          });
                        }}
                        title={`${share.name} (${share.path})`}
                      >
                        <Win11FolderIcon size={48} />
                        <span className={styles.largeIconLabel}>{share.name}</span>
                      </button>
                    );
                  })}
                </div>
              ) : (
                <div
                  style={{
                    padding: '16px 8px',
                    color: '#6B7280',
                    fontSize: '12px',
                    minHeight: '140px',
                  }}
                  onContextMenu={(event) => {
                    event.preventDefault();
                    setExplorerContextMenu({
                      kind: 'fileserver-empty',
                      x: event.clientX,
                      y: event.clientY,
                    });
                  }}
                >
                  {t('This folder is empty.', 'Esta pasta está vazia.')}
                </div>
              )
            ) : (
              <Table
                size="small"
                className={styles.detailsTable}
                onContextMenu={(event) => {
                  event.preventDefault();
                  setExplorerContextMenu({
                    kind: 'fileserver-empty',
                    x: event.clientX,
                    y: event.clientY,
                  });
                }}
              >
                <TableHeader>
                  <TableRow className={styles.detailsHeaderRow}>
                    <TableHeaderCell className={styles.detailsHeaderCell} style={{ width: '30%' }}>
                      {t('Name', 'Nome')}
                    </TableHeaderCell>
                    <TableHeaderCell className={styles.detailsHeaderCell} style={{ width: '16%' }}>
                      {t('Date', 'Data')}
                    </TableHeaderCell>
                    <TableHeaderCell className={styles.detailsHeaderCell} style={{ width: '18%' }}>
                      {t('Type', 'Tipo')}
                    </TableHeaderCell>
                    <TableHeaderCell
                      className={styles.detailsHeaderCell}
                      style={{ width: '12%', textAlign: 'right' }}
                    >
                      {t('Size', 'Tamanho')}
                    </TableHeaderCell>
                    <TableHeaderCell className={styles.detailsHeaderCell} style={{ width: '24%' }}>
                      {t('Linux Path', 'Caminho Linux')}
                    </TableHeaderCell>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {filteredShares.map((share) => {
                    const isSelected = selectedItemNames.includes(share.name);
                    return (
                      <TableRow
                        key={share.name}
                        data-explorer-item={share.name}
                        className={styles.detailsRow}
                        style={{
                          backgroundColor: isSelected ? '#E5F1FB' : undefined,
                        }}
                        onClick={(event) =>
                          handleSelectSingleOrToggle(
                            share.name,
                            event.ctrlKey || event.metaKey
                          )
                        }
                        onDoubleClick={() => {
                          if (share.path) {
                            navigateToSection('directory', share.path);
                          }
                        }}
                        onContextMenu={(event) => {
                          event.preventDefault();
                          event.stopPropagation();
                          if (!selectedItemNames.includes(share.name)) {
                            setSelectedItemNames([share.name]);
                          }
                          setExplorerContextMenu({
                            kind: 'fileserver-share',
                            x: event.clientX,
                            y: event.clientY,
                            share,
                          });
                        }}
                      >
                        <TableCell className={styles.detailsCell}>
                          <span
                            style={{
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: '6px',
                            }}
                          >
                            <Win11FolderIcon size={18} />
                            <span>{share.name}</span>
                          </span>
                        </TableCell>
                        <TableCell className={styles.detailsCellMuted}>—</TableCell>
                        <TableCell className={styles.detailsCellMuted}>
                          {t('File folder', 'Pasta de arquivos')}
                        </TableCell>
                        <TableCell className={styles.detailsCellSize} />
                        <TableCell className={styles.detailsCellMuted}>
                          {share.path || '—'}
                        </TableCell>
                      </TableRow>
                    );
                  })}
                  {filteredShares.length === 0 && (
                    <TableRow className={styles.detailsRow}>
                      <TableCell colSpan={5} className={styles.detailsCellMuted}>
                        {t('This folder is empty.', 'Esta pasta está vazia.')}
                      </TableCell>
                    </TableRow>
                  )}
                </TableBody>
              </Table>
            ))}
        </main>
      </div>

      {/* Barra de status inferior */}
      <div className={styles.statusBar}>
        <Text size={100}>
          {itemCount} {itemCount === 1 ? 'item' : 'itens'}
          {selectedItemNames.length > 0
            ? ` • ${selectedItemNames.length} selecionado${
                selectedItemNames.length === 1 ? '' : 's'
              }`
            : ''}
          {clipboard
            ? ` • Área de transferência (${
                clipboard.operation === 'copy' ? 'Copiar' : 'Recortar'
              }): ${
                clipboard.entries.length === 1
                  ? clipboard.entries[0].name
                  : `${clipboard.entries.length} itens`
              }`
            : ''}
        </Text>
        <Text size={100}>
          {clipboardFeedback ??
            (section === 'fileserver'
              ? 'Samba SMB/CIFS'
              : 'Acesso restrito a diretórios autorizados')}
        </Text>
      </div>

      {explorerContextMenu && (
        <div
          ref={contextMenuRef}
          className={styles.contextMenu}
          style={{
            left: `${Math.min(explorerContextMenu.x, window.innerWidth - 230)}px`,
            top: `${Math.min(explorerContextMenu.y, window.innerHeight - 220)}px`,
          }}
          onPointerDown={(event) => event.stopPropagation()}
          onClick={(event) => event.stopPropagation()}
        >
          {explorerContextMenu.kind === 'this-pc' && (
            <>
              <button
                type="button"
                className={`${styles.contextMenuItem} ${styles.contextMenuItemPrimary}`}
                onClick={() => {
                  setExplorerContextMenu(null);
                  setThisPcExpanded(true);
                  navigateToSection('this-pc');
                }}
              >
                <span>{t('Open', 'Abrir')}</span>
              </button>
              <div className={styles.sidebarDivider} />
              <button
                type="button"
                className={styles.contextMenuItem}
                onClick={() => {
                  setExplorerContextMenu(null);
                  onOpenModule?.('system');
                }}
              >
                <span>{t('System settings', 'Configurações do sistema')}</span>
              </button>
            </>
          )}

          {explorerContextMenu.kind === 'disk' && (
            <>
              <button
                type="button"
                className={`${styles.contextMenuItem} ${styles.contextMenuItemPrimary}`}
                onClick={() => {
                  const targetMount = explorerContextMenu.mountpoint;
                  setExplorerContextMenu(null);
                  navigateToSection('directory', targetMount);
                }}
              >
                <span>
                  {t(
                    `Open ${explorerContextMenu.label}`,
                    `Abrir ${explorerContextMenu.label}`
                  )}
                </span>
              </button>
              <button
                type="button"
                className={styles.contextMenuItem}
                onClick={() => {
                  setExplorerContextMenu(null);
                  void loadSectionData(section, currentPath);
                }}
              >
                <span>{t('Refresh', 'Atualizar')}</span>
              </button>
              <div className={styles.sidebarDivider} />
              <button
                type="button"
                className={styles.contextMenuItem}
                onClick={() => {
                  const targetMount = explorerContextMenu.mountpoint;
                  setExplorerContextMenu(null);
                  openDiskProperties(targetMount);
                }}
              >
                <span>{t('Properties', 'Propriedades')}</span>
              </button>
            </>
          )}

          {explorerContextMenu.kind === 'entry' && (
            <>
              {explorerContextMenu.entry.isDirectory && (
                <>
                  <button
                    type="button"
                    className={`${styles.contextMenuItem} ${styles.contextMenuItemPrimary}`}
                    onClick={() => {
                      const targetPath = explorerContextMenu.entry.path;
                      setExplorerContextMenu(null);
                      navigateToSection('directory', targetPath);
                    }}
                  >
                    <span>{t('Open', 'Abrir')}</span>
                  </button>
                  <div className={styles.sidebarDivider} />
                </>
              )}
              <button
                type="button"
                className={styles.contextMenuItem}
                onClick={() => {
                  const targets =
                    selectedEntries.length > 1
                      ? selectedEntries
                      : [explorerContextMenu.entry];
                  setExplorerContextMenu(null);
                  handleCutEntries(targets);
                }}
              >
                <span>{t('Cut', 'Recortar')}</span>
              </button>
              <button
                type="button"
                className={styles.contextMenuItem}
                onClick={() => {
                  const targets =
                    selectedEntries.length > 1
                      ? selectedEntries
                      : [explorerContextMenu.entry];
                  setExplorerContextMenu(null);
                  handleCopyEntries(targets);
                }}
              >
                <span>{t('Copy', 'Copiar')}</span>
              </button>
              {explorerContextMenu.entry.isDirectory && clipboard && (
                <button
                  type="button"
                  className={styles.contextMenuItem}
                  onClick={() => {
                    const targetPath = explorerContextMenu.entry.path;
                    setExplorerContextMenu(null);
                    void handlePaste(targetPath);
                  }}
                >
                  <span>{t('Paste into folder', 'Colar dentro da pasta')}</span>
                </button>
              )}
              <div className={styles.sidebarDivider} />
              {!explorerContextMenu.entry.protected && (
                <button
                  type="button"
                  className={styles.contextMenuItem}
                  onClick={() => {
                    const target = explorerContextMenu.entry;
                    setExplorerContextMenu(null);
                    startInlineRename(target);
                  }}
                >
                  <span>{t('Rename', 'Renomear')}</span>
                </button>
              )}
              <button
                type="button"
                className={styles.contextMenuItem}
                onClick={() => {
                  const targets =
                    selectedEntries.length > 0
                      ? selectedEntries
                      : [explorerContextMenu.entry];
                  setExplorerContextMenu(null);
                  void handleMoveToTrash(targets);
                }}
              >
                <span>
                  {selectedEntries.length > 1
                    ? t(
                        `Delete (${selectedEntries.length})`,
                        `Excluir (${selectedEntries.length})`
                      )
                    : t('Delete', 'Excluir')}
                </span>
              </button>
              <div className={styles.sidebarDivider} />
              <button
                type="button"
                className={styles.contextMenuItem}
                onClick={() => {
                  const targetPath = explorerContextMenu.entry.path;
                  setExplorerContextMenu(null);
                  setEntryPropertiesPath(targetPath);
                }}
              >
                <span>{t('Properties', 'Propriedades')}</span>
              </button>
            </>
          )}

          {explorerContextMenu.kind === 'trash-entry' && (
            <>
              <button
                type="button"
                className={styles.contextMenuItem}
                onClick={() => {
                  const selectedIds = trashItems
                    .filter((item) => selectedItemNames.includes(item.id))
                    .map((item) => item.id);
                  const targetIds =
                    selectedIds.length > 0
                      ? selectedIds
                      : [explorerContextMenu.entry.id];
                  setExplorerContextMenu(null);
                  void handleRestoreTrashItems(targetIds);
                }}
              >
                <ArrowClockwise20Regular />
                <span>{t('Restore', 'Restaurar')}</span>
              </button>
              <div className={styles.sidebarDivider} />
              <button
                type="button"
                className={styles.contextMenuItem}
                onClick={() => {
                  const selectedIds = trashItems
                    .filter((item) => selectedItemNames.includes(item.id))
                    .map((item) => item.id);
                  const targetIds =
                    selectedIds.length > 0
                      ? selectedIds
                      : [explorerContextMenu.entry.id];
                  setExplorerContextMenu(null);
                  setConfirmDeleteTrashIds(targetIds);
                }}
              >
                <Delete20Regular />
                <span>{t('Delete permanently', 'Excluir permanentemente')}</span>
              </button>
            </>
          )}

          {explorerContextMenu.kind === 'trash-empty' && (
            <>
              <button
                type="button"
                className={styles.contextMenuItem}
                onClick={() => {
                  setExplorerContextMenu(null);
                  void loadSectionData('trash');
                }}
              >
                <ArrowClockwise20Regular />
                <span>{t('Refresh', 'Atualizar')}</span>
              </button>
              <button
                type="button"
                className={styles.contextMenuItem}
                disabled={trashItems.length === 0}
                onClick={() => {
                  setExplorerContextMenu(null);
                  setConfirmEmptyTrashOpen(true);
                }}
              >
                <Delete20Regular />
                <span>{t('Empty Recycle Bin', 'Esvaziar Lixeira')}</span>
              </button>
            </>
          )}

          {explorerContextMenu.kind === 'fileserver-share' && (
            <>
              <button
                type="button"
                className={`${styles.contextMenuItem} ${styles.contextMenuItemPrimary}`}
                disabled={!explorerContextMenu.share.path}
                onClick={() => {
                  const targetPath = explorerContextMenu.share.path;
                  setExplorerContextMenu(null);
                  if (targetPath) {
                    navigateToSection('directory', targetPath);
                  }
                }}
              >
                <span>{t('Open', 'Abrir')}</span>
              </button>
              {explorerContextMenu.share.path.startsWith('/srv/shares/') &&
                !explorerContextMenu.share.protected && (
                  <>
                    <div className={styles.sidebarDivider} />
                    <button
                      type="button"
                      className={styles.contextMenuItem}
                      onClick={() => {
                        const s = explorerContextMenu.share;
                        setExplorerContextMenu(null);
                        handleCutEntries([
                          {
                            name: s.name,
                            path: s.path,
                            isDirectory: true,
                            sizeBytes: 0,
                            modifiedAt: '',
                            owner: 'root',
                            group: 'opnadmin',
                            permissions: 'drwxrwx---',
                          },
                        ]);
                      }}
                    >
                      <span>{t('Cut', 'Recortar')}</span>
                    </button>
                    <button
                      type="button"
                      className={styles.contextMenuItem}
                      onClick={() => {
                        const s = explorerContextMenu.share;
                        setExplorerContextMenu(null);
                        handleCopyEntries([
                          {
                            name: s.name,
                            path: s.path,
                            isDirectory: true,
                            sizeBytes: 0,
                            modifiedAt: '',
                            owner: 'root',
                            group: 'opnadmin',
                            permissions: 'drwxrwx---',
                          },
                        ]);
                      }}
                    >
                      <span>{t('Copy', 'Copiar')}</span>
                    </button>
                    {clipboard && (
                      <button
                        type="button"
                        className={styles.contextMenuItem}
                        onClick={() => {
                          const targetPath = explorerContextMenu.share.path;
                          setExplorerContextMenu(null);
                          void handlePaste(targetPath);
                        }}
                      >
                        <span>{t('Paste into folder', 'Colar dentro da pasta')}</span>
                      </button>
                    )}
                    <button
                      type="button"
                      className={styles.contextMenuItem}
                      onClick={() => {
                        const s = explorerContextMenu.share;
                        setExplorerContextMenu(null);
                        void handleMoveToTrash([
                          {
                            name: s.name,
                            path: s.path,
                            isDirectory: true,
                            sizeBytes: 0,
                            modifiedAt: '',
                            owner: 'root',
                            group: 'opnadmin',
                            permissions: 'drwxrwx---',
                          },
                        ]);
                      }}
                    >
                      <span>{t('Delete', 'Excluir')}</span>
                    </button>
                  </>
                )}
              <div className={styles.sidebarDivider} />
              <button
                type="button"
                className={styles.contextMenuItem}
                onClick={() => {
                  setExplorerContextMenu(null);
                  onOpenModule?.('fileserver');
                }}
              >
                <span>{t('Share & Permissions (File Server)...', 'Compartilhamento e Permissões...')}</span>
              </button>
            </>
          )}

          {explorerContextMenu.kind === 'fileserver-empty' && (
            <>
              <button
                type="button"
                className={styles.contextMenuItem}
                onClick={() => {
                  setExplorerContextMenu(null);
                  void loadSectionData('fileserver');
                }}
              >
                <ArrowClockwise20Regular />
                <span>{t('Refresh', 'Atualizar')}</span>
              </button>
              <button
                type="button"
                className={styles.contextMenuItem}
                onClick={() => {
                  setExplorerContextMenu(null);
                  navigateToSection('directory', '/srv/shares');
                  setTimeout(() => startInlineNewFolder('/srv/shares'), 120);
                }}
              >
                <Win11FolderIcon size={18} />
                <span>{t('New folder', 'Criar nova pasta')}</span>
              </button>
              <button
                type="button"
                className={styles.contextMenuItem}
                onClick={() => {
                  setExplorerContextMenu(null);
                  navigateToSection('directory', '/srv/shares');
                  setTimeout(() => void createNewTextFile('/srv/shares'), 120);
                }}
              >
                <Win11TextFileIcon size={18} />
                <span>{t('New text document', 'Novo documento de texto')}</span>
              </button>
              <button
                type="button"
                className={styles.contextMenuItem}
                disabled={!clipboard}
                style={{ opacity: clipboard ? 1 : 0.45 }}
                onClick={() => {
                  setExplorerContextMenu(null);
                  void handlePaste('/srv/shares');
                }}
              >
                <ClipboardPaste20Regular />
                <span>
                  {clipboard
                    ? t(
                        `Paste (${
                          clipboard.entries.length === 1
                            ? clipboard.entries[0].name
                            : `${clipboard.entries.length} items`
                        })`,
                        `Colar (${
                          clipboard.entries.length === 1
                            ? clipboard.entries[0].name
                            : `${clipboard.entries.length} itens`
                        })`
                      )
                    : t('Paste', 'Colar')}
                </span>
              </button>
              <div className={styles.sidebarDivider} />
              <button
                type="button"
                className={styles.contextMenuItem}
                onClick={() => {
                  setExplorerContextMenu(null);
                  navigateToSection('directory', '/srv/shares');
                }}
              >
                <Win11FolderIcon size={18} />
                <span>{t('Open /srv/shares folder', 'Abrir pasta raiz /srv/shares')}</span>
              </button>
              <button
                type="button"
                className={styles.contextMenuItem}
                onClick={() => {
                  setExplorerContextMenu(null);
                  onOpenModule?.('fileserver');
                }}
              >
                <span>{t('Manage Shares (File Server)...', 'Gerenciar Compartilhamentos...')}</span>
              </button>
            </>
          )}

          {explorerContextMenu.kind === 'directory-empty' && (
            <>
              <button
                type="button"
                className={styles.contextMenuItem}
                onClick={() => {
                  setExplorerContextMenu(null);
                  void loadSectionData(section, currentPath);
                }}
              >
                <ArrowClockwise20Regular />
                <span>{t('Refresh', 'Atualizar')}</span>
              </button>
              {(section === 'directory' || section === 'desktop') && (
                <>
                  <button
                    type="button"
                    className={styles.contextMenuItem}
                    onClick={() => {
                      setExplorerContextMenu(null);
                      startInlineNewFolder();
                    }}
                  >
                    <Win11FolderIcon size={18} />
                    <span>{t('New folder', 'Criar nova pasta')}</span>
                  </button>
                  <button
                    type="button"
                    className={styles.contextMenuItem}
                    onClick={() => {
                      setExplorerContextMenu(null);
                      void createNewTextFile();
                    }}
                  >
                    <Win11TextFileIcon size={18} />
                    <span>{t('New text document', 'Novo documento de texto')}</span>
                  </button>
                  <button
                    type="button"
                    className={styles.contextMenuItem}
                    disabled={!clipboard}
                    style={{ opacity: clipboard ? 1 : 0.45 }}
                    onClick={() => {
                      setExplorerContextMenu(null);
                      void handlePaste();
                    }}
                  >
                    <ClipboardPaste20Regular />
                    <span>
                      {clipboard
                        ? t(
                            `Paste (${
                              clipboard.entries.length === 1
                                ? clipboard.entries[0].name
                                : `${clipboard.entries.length} items`
                            })`,
                            `Colar (${
                              clipboard.entries.length === 1
                                ? clipboard.entries[0].name
                                : `${clipboard.entries.length} itens`
                            })`
                          )
                        : t('Paste', 'Colar')}
                    </span>
                  </button>
                </>
              )}
            </>
          )}
        </div>
      )}

      {diskPropertiesTarget && diskPropsPos && (
        <div
          role="dialog"
          aria-label={`Propriedades de ${
            diskPropertiesTarget.mountpoint === '/'
              ? 'Disco Raiz (/)'
              : diskPropertiesTarget.mountpoint
          }`}
          className={styles.winPropsWindow}
          style={{ left: `${diskPropsPos.x}px`, top: `${diskPropsPos.y}px` }}
          onPointerDown={(event) => event.stopPropagation()}
          onClick={(event) => event.stopPropagation()}
        >
          <div
            className={styles.winPropsTitleBar}
            style={{ cursor: diskPropsDragging ? 'grabbing' : 'grab' }}
            onPointerDown={(event) => {
              if (
                event.button !== 0 ||
                (event.target as HTMLElement).closest('button')
              ) {
                return;
              }
              event.preventDefault();
              setDiskPropsDragging({
                startX: event.clientX,
                startY: event.clientY,
                originX: diskPropsPos.x,
                originY: diskPropsPos.y,
              });
            }}
          >
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: '8px' }}>
              <WinDriveIcon />
              <span>
                Propriedades de{' '}
                {diskPropertiesTarget.mountpoint === '/'
                  ? 'Disco Raiz (/)'
                  : `Disco (${diskPropertiesTarget.mountpoint})`}
              </span>
            </span>
            <button
              type="button"
              className={styles.winPropsCloseBtn}
              aria-label="Fechar"
              onClick={() => setDiskPropertiesTarget(null)}
            >
              ×
            </button>
          </div>

          <div className={styles.winPropsBody}>
            {/* Fileira superior de guias adaptadas ao OPNServer */}
            <div className={styles.winPropsTabRow}>
              <button
                type="button"
                className={`${styles.winPropsTab} ${
                  diskPropsTab === 'sharing' ? styles.winPropsTabActive : ''
                }`}
                onClick={() => setDiskPropsTab('sharing')}
              >
                Compartilhamento
              </button>
              <button
                type="button"
                className={`${styles.winPropsTab} ${
                  diskPropsTab === 'security' ? styles.winPropsTabActive : ''
                }`}
                onClick={() => setDiskPropsTab('security')}
              >
                Segurança
              </button>
              <button
                type="button"
                className={`${styles.winPropsTab} ${
                  diskPropsTab === 'snapshots' ? styles.winPropsTabActive : ''
                }`}
                onClick={() => setDiskPropsTab('snapshots')}
              >
                Snapshots
              </button>
            </div>

            {/* Fileira principal de guias */}
            <div className={styles.winPropsTabRow}>
              <button
                type="button"
                className={`${styles.winPropsTab} ${
                  diskPropsTab === 'general' ? styles.winPropsTabActive : ''
                }`}
                onClick={() => setDiskPropsTab('general')}
              >
                Geral
              </button>
              <button
                type="button"
                className={`${styles.winPropsTab} ${
                  diskPropsTab === 'tools' ? styles.winPropsTabActive : ''
                }`}
                onClick={() => setDiskPropsTab('tools')}
              >
                Ferramentas
              </button>
              <button
                type="button"
                className={`${styles.winPropsTab} ${
                  diskPropsTab === 'hardware' ? styles.winPropsTabActive : ''
                }`}
                onClick={() => setDiskPropsTab('hardware')}
              >
                Hardware
              </button>
            </div>

            {diskPropsTab === 'general' && (() => {
              const bytesPerGb = 1024 ** 3;
              const usedBytes = Math.round(diskPropertiesTarget.usedGb * bytesPerGb);
              const freeBytes = Math.round(diskPropertiesTarget.freeGb * bytesPerGb);
              const totalBytes = Math.round(diskPropertiesTarget.totalGb * bytesPerGb);
              const usedPct = Math.min(
                100,
                Math.max(0, diskPropertiesTarget.usagePercent)
              );
              const radius = 32;
              const circumference = 2 * Math.PI * radius;
              const usedStroke = (usedPct / 100) * circumference;

              return (
                <div className={styles.winPropsPanel}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
                    <div style={{ transform: 'scale(1.3)', marginLeft: '4px' }}>
                      <WinDriveIcon />
                    </div>
                    <input
                      type="text"
                      readOnly
                      value={
                        diskPropertiesTarget.mountpoint === '/'
                          ? 'Disco Raiz (/)'
                          : diskPropertiesTarget.mountpoint
                      }
                      style={{
                        flex: 1,
                        height: '24px',
                        padding: '0 8px',
                        border: '1px solid #B6B6B6',
                        fontSize: '12px',
                        color: '#111827',
                        backgroundColor: '#FFFFFF',
                      }}
                    />
                  </div>

                  <div className={styles.winPropsDivider} />

                  <div
                    style={{
                      display: 'grid',
                      gridTemplateColumns: '130px 1fr',
                      rowGap: '6px',
                    }}
                  >
                    <span>Tipo:</span>
                    <span>{t('Linux Disk (Local Volume)', 'Disco Linux (Volume Local)')}</span>
                    <span>Sistema de arquivos:</span>
                    <span>{diskPropertiesTarget.filesystem.toUpperCase()}</span>
                  </div>

                  <div className={styles.winPropsDivider} />

                  <div
                    style={{
                      display: 'grid',
                      gridTemplateColumns: '18px 112px 1fr 64px',
                      alignItems: 'center',
                      rowGap: '6px',
                    }}
                  >
                    <span
                      style={{
                        width: '12px',
                        height: '12px',
                        backgroundColor: '#0070C0',
                        display: 'inline-block',
                      }}
                    />
                    <span>Espaço usado:</span>
                    <span style={{ textAlign: 'right', paddingRight: '10px' }}>
                      {usedBytes.toLocaleString('pt-BR')} bytes
                    </span>
                    <span style={{ textAlign: 'right' }}>
                      {diskPropertiesTarget.usedGb.toFixed(1).replace('.', ',')} GB
                    </span>

                    <span
                      style={{
                        width: '12px',
                        height: '12px',
                        backgroundColor: '#A6A6A6',
                        display: 'inline-block',
                      }}
                    />
                    <span>Espaço livre:</span>
                    <span style={{ textAlign: 'right', paddingRight: '10px' }}>
                      {freeBytes.toLocaleString('pt-BR')} bytes
                    </span>
                    <span style={{ textAlign: 'right' }}>
                      {diskPropertiesTarget.freeGb.toFixed(1).replace('.', ',')} GB
                    </span>
                  </div>

                  <div className={styles.winPropsDivider} />

                  <div
                    style={{
                      display: 'grid',
                      gridTemplateColumns: '130px 1fr 64px',
                      alignItems: 'center',
                    }}
                  >
                    <span style={{ paddingLeft: '18px' }}>Capacidade:</span>
                    <span style={{ textAlign: 'right', paddingRight: '10px' }}>
                      {totalBytes.toLocaleString('pt-BR')} bytes
                    </span>
                    <span style={{ textAlign: 'right' }}>
                      {diskPropertiesTarget.totalGb.toFixed(1).replace('.', ',')} GB
                    </span>
                  </div>

                  <div
                    style={{
                      position: 'relative',
                      display: 'flex',
                      flexDirection: 'column',
                      alignItems: 'center',
                      gap: '6px',
                      paddingTop: '4px',
                    }}
                  >
                    <svg width="86" height="86" viewBox="0 0 86 86">
                      <circle
                        cx="43"
                        cy="43"
                        r={radius}
                        fill="none"
                        stroke="#A6A6A6"
                        strokeWidth="16"
                      />
                      <circle
                        cx="43"
                        cy="43"
                        r={radius}
                        fill="none"
                        stroke={usedPct >= 90 ? '#C42B1C' : '#0070C0'}
                        strokeWidth="16"
                        strokeDasharray={`${usedStroke} ${circumference}`}
                        transform="rotate(-90 43 43)"
                      />
                    </svg>
                    <span>
                      Montagem {diskPropertiesTarget.mountpoint}
                    </span>
                    <button
                      type="button"
                      className={styles.winPropsBtn}
                      style={{ position: 'absolute', right: 0, bottom: '18px' }}
                      onClick={() => setDiskPropsTab('hardware')}
                    >
                      {t('Details', 'Detalhes')}
                    </button>
                  </div>

                  <div className={styles.winPropsDivider} />

                  <label style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                    <input type="checkbox" readOnly checked />
                    <span>
                      Monitorar capacidade e alertas no Gerenciador de Tarefas
                    </span>
                  </label>
                  <label style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                    <input type="checkbox" readOnly checked={false} />
                    <span>
                      Habilitar cotas por usuário Samba AD neste volume
                    </span>
                  </label>
                </div>
              );
            })()}

            {diskPropsTab === 'sharing' && (
              <div className={styles.winPropsPanel}>
                <strong>Compartilhamento Samba SMB/CIFS</strong>
                <span>
                  Volume: <code>{diskPropertiesTarget.mountpoint}</code>
                </span>
                <span>
                  Gerencie compartilhamentos de rede e permissões de grupos do Active Directory no módulo{' '}
                  <strong>File Server (SMB)</strong>.
                </span>
                <div>
                  <button
                    type="button"
                    className={styles.winPropsBtn}
                    onClick={() => {
                      setDiskPropertiesTarget(null);
                      navigateToSection('fileserver');
                    }}
                  >
                    Abrir File Server (SMB)
                  </button>
                </div>
              </div>
            )}

            {diskPropsTab === 'security' && (
              <div className={styles.winPropsPanel}>
                <strong>Segurança e Permissões POSIX / ACL</strong>
                <span>
                  Ponto de montagem: <code>{diskPropertiesTarget.mountpoint}</code>
                </span>
                <span>
                  O acesso web pelo backend roda isolado com usuário{' '}
                  <code>apiopnserver</code> (somente leitura na raiz).
                </span>
              </div>
            )}

            {diskPropsTab === 'snapshots' && (
              <div className={styles.winPropsPanel}>
                <strong>Snapshots e Pontos de Restauração</strong>
                <span>
                  Preparado para futura integração com snapshots LVM / Btrfs / ZFS do servidor Linux.
                </span>
              </div>
            )}

            {diskPropsTab === 'tools' && (
              <div className={styles.winPropsPanel}>
                <strong>Ferramentas de Manutenção Linux</strong>
                <span>
                  Verificação de integridade do sistema de arquivos (<code>fsck</code>) e limpeza de logs do sistema serão integradas via helper privilegiado.
                </span>
              </div>
            )}

            {diskPropsTab === 'hardware' && (
              <div className={styles.winPropsPanel}>
                <strong>Detalhes do Dispositivo de Bloco</strong>
                <span>
                  Dispositivo: <code>{diskPropertiesTarget.device}</code>
                </span>
                <span>
                  Ponto de montagem: <code>{diskPropertiesTarget.mountpoint}</code>
                </span>
                <span>
                  Sistema de arquivos: <code>{diskPropertiesTarget.filesystem}</code>
                </span>
                <span>
                  Uso atual: {diskPropertiesTarget.usagePercent.toFixed(1)}%
                </span>
              </div>
            )}

            <div
              style={{
                display: 'flex',
                justifyContent: 'flex-end',
                gap: '8px',
                marginTop: '12px',
              }}
            >
              <button
                type="button"
                className={styles.winPropsBtn}
                style={{
                  borderColor: '#0078D7',
                  boxShadow: 'inset 0 0 0 1px #0078D7',
                }}
                onClick={() => setDiskPropertiesTarget(null)}
              >
                OK
              </button>
              <button
                type="button"
                className={styles.winPropsBtn}
                onClick={() => setDiskPropertiesTarget(null)}
              >
                Cancelar
              </button>
              <button type="button" className={styles.winPropsBtn} disabled>
                Aplicar
              </button>
            </div>
          </div>
        </div>
      )}

      <Dialog
        open={restoreConflict !== null}
        onOpenChange={(_, data) => {
          if (!data.open && !restoringOverwrite) {
            setRestoreConflict(null);
          }
        }}
      >
        <DialogSurface onClick={(event) => event.stopPropagation()}>
          <DialogBody>
            <DialogTitle>Substituir item existente</DialogTitle>
            <DialogContent>
              {restoreConflict?.message ??
                'Já existe um arquivo ou pasta com esse nome no local de destino.'}{' '}
              Deseja restaurar e substituir?
            </DialogContent>
            <DialogActions>
              <Button
                appearance="secondary"
                disabled={restoringOverwrite}
                onClick={() => setRestoreConflict(null)}
              >
                Cancelar
              </Button>
              <Button
                appearance="primary"
                disabled={restoringOverwrite}
                onClick={async () => {
                  if (!restoreConflict) return;
                  setRestoringOverwrite(true);
                  try {
                    await handleRestoreTrashItems(restoreConflict.ids, true);
                  } finally {
                    setRestoringOverwrite(false);
                  }
                }}
              >
                {restoringOverwrite
                  ? 'Restaurando...'
                  : 'Restaurar e substituir'}
              </Button>
            </DialogActions>
          </DialogBody>
        </DialogSurface>
      </Dialog>

      <Dialog
        open={confirmDeleteTrashIds !== null}
        onOpenChange={(_, data) => {
          if (!data.open && !deletingTrashItems) {
            setConfirmDeleteTrashIds(null);
          }
        }}
      >
        <DialogSurface onClick={(event) => event.stopPropagation()}>
          <DialogBody>
            <DialogTitle>Excluir permanentemente</DialogTitle>
            <DialogContent>
              {confirmDeleteTrashIds && confirmDeleteTrashIds.length > 1
                ? `Tem certeza que deseja excluir permanentemente estes ${confirmDeleteTrashIds.length} itens da Lixeira? Esta ação não pode ser revertida.`
                : 'Tem certeza que deseja excluir permanentemente este item da Lixeira? Esta ação não pode ser revertida.'}
            </DialogContent>
            <DialogActions>
              <Button
                appearance="secondary"
                disabled={deletingTrashItems}
                onClick={() => setConfirmDeleteTrashIds(null)}
              >
                Cancelar
              </Button>
              <Button
                appearance="primary"
                disabled={deletingTrashItems}
                onClick={() => {
                  if (confirmDeleteTrashIds) {
                    void handleDeleteTrashItems(confirmDeleteTrashIds);
                  }
                }}
              >
                {deletingTrashItems ? 'Excluindo...' : 'Excluir permanentemente'}
              </Button>
            </DialogActions>
          </DialogBody>
        </DialogSurface>
      </Dialog>

      <WindowsConfirmWindow
        open={confirmEmptyTrashOpen}
        title={t('Empty Recycle Bin', 'Esvaziar Lixeira')}
        message={t(
          `Are you sure you want to permanently delete all ${trashItems.length} item(s) from the Recycle Bin? This action cannot be undone.`,
          `Deseja excluir permanentemente todos os ${trashItems.length} itens da Lixeira? Esta ação não pode ser desfeita.`
        )}
        confirmLabel={
          emptyingTrash
            ? t('Emptying...', 'Esvaziando...')
            : t('Yes', 'Sim')
        }
        cancelLabel={t('No', 'Não')}
        busy={emptyingTrash}
        onCancel={() => {
          if (!emptyingTrash) setConfirmEmptyTrashOpen(false);
        }}
        onConfirm={() => {
          void handleEmptyTrash();
        }}
      />

      <FileTransferWindow
        job={transferJob}
        visible={transferWindowVisible}
        onTogglePause={() => {
          if (!transferJob) return;
          void togglePauseTransfer(transferJob.jobId)
            .then((next) => setTransferJob(next))
            .catch(() => {});
        }}
        onCancel={() => {
          if (!transferJob) return;
          void cancelTransfer(transferJob.jobId)
            .then(() => {
              stopTransferPolling();
              setTransferWindowVisible(false);
              setTransferJob(null);
              setClipboardFeedback(
                t('Transfer cancelled.', 'Transferência cancelada.')
              );
              void loadSectionData(section, currentPath);
            })
            .catch(() => {});
        }}
      />

      <EntryPropertiesWindow
        targetPath={entryPropertiesPath}
        onClose={() => setEntryPropertiesPath(null)}
      />

      <Dialog
        open={userFoldersDialogOpen}
        onOpenChange={(_, data) => {
          if (!data.open) {
            setUserFoldersDialogOpen(false);
          }
        }}
      >
        <DialogSurface style={{ maxWidth: '420px' }}>
          <DialogBody>
            <DialogTitle>
              {t('Enable user folders', 'Habilitar pastas do usuário')}
            </DialogTitle>
            <DialogContent style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
              <Text size={200} style={{ color: '#4b5563' }}>
                {t(
                  'By default, Pictures, Videos, and Downloads are hidden on the server. Check the option below to display them in Explorer.',
                  'Por padrão, as pastas Imagens, Vídeos e Downloads ficam ocultas no servidor. Marque a opção abaixo para exibi-las no Explorador.'
                )}
              </Text>
              <Checkbox
                checked={draftShowMediaFolders}
                onChange={(_, d) => setDraftShowMediaFolders(Boolean(d.checked))}
                label={t(
                  'Show Pictures, Videos, and Downloads folders',
                  'Exibir pastas Imagens, Vídeos e Downloads'
                )}
              />
            </DialogContent>
            <DialogActions>
              <Button
                appearance="secondary"
                onClick={() => setUserFoldersDialogOpen(false)}
              >
                {t('Cancel', 'Cancelar')}
              </Button>
              <Button
                appearance="primary"
                onClick={() => {
                  try {
                    window.localStorage.setItem(
                      EXPLORER_MEDIA_FOLDERS_STORAGE_KEY,
                      draftShowMediaFolders ? 'true' : 'false'
                    );
                  } catch {
                    // Ignore storage errors
                  }
                  setShowMediaUserFolders(draftShowMediaFolders);
                  window.dispatchEvent(new CustomEvent('opnserver:explorer-user-folders-changed'));
                  setUserFoldersDialogOpen(false);
                }}
              >
                {t('Save', 'Salvar')}
              </Button>
            </DialogActions>
          </DialogBody>
        </DialogSurface>
      </Dialog>

      <Dialog
        open={Boolean(deleteWarningMsg)}
        onOpenChange={(_, data) => {
          if (!data.open) {
            setDeleteWarningMsg(null);
          }
        }}
      >
        <DialogSurface style={{ maxWidth: '420px' }}>
          <DialogBody>
            <DialogTitle>
              {t('Cannot delete folder', 'Não é possível excluir a pasta')}
            </DialogTitle>
            <DialogContent>
              <Text size={300} style={{ color: '#111827' }}>
                {deleteWarningMsg}
              </Text>
            </DialogContent>
            <DialogActions>
              <Button
                appearance="primary"
                onClick={() => setDeleteWarningMsg(null)}
              >
                OK
              </Button>
            </DialogActions>
          </DialogBody>
        </DialogSurface>
      </Dialog>
    </div>
  );
}
