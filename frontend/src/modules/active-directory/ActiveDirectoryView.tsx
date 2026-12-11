import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import {
  Button,
  Divider,
  Input,
  Menu,
  MenuItem,
  MenuList,
  MenuPopover,
  MenuTrigger,
  MessageBar,
  MessageBarBody,
  Spinner,
  Text,
  makeStyles,
} from '@fluentui/react-components';
import {
  ArrowClockwise20Regular,
  ArrowLeft20Regular,
  ArrowRight20Regular,
  ArrowUp20Regular,
  ChevronDown16Regular,
  ChevronRight16Regular,
  Delete20Regular,
  Document20Regular,
  Filter20Regular,
  FolderAdd20Regular,
  KeyReset20Regular,
  PanelLeft20Regular,
  PeopleAdd20Regular,
  PersonAdd20Regular,
  QuestionCircle20Regular,
  Search20Regular,
} from '@fluentui/react-icons';
import {
  createAdGroup,
  createAdOu,
  createAdUser,
  deleteAdComputer,
  deleteAdGroup,
  deleteAdOu,
  deleteAdUser,
  fetchAdComputerDetails,
  fetchAdGroups,
  fetchAdGroupDetails,
  fetchAdObjects,
  fetchAdOuDetails,
  fetchAdOverview,
  fetchAdPrincipals,
  fetchAdUserDetails,
  moveAdComputer,
  moveAdUser,
  resetAdComputerAccount,
  resetAdUserPassword,
  saveAdViewPreferences,
  setAdComputerStatus,
  setAdOuProtection,
  setAdUserStatus,
  updateAdComputer,
  updateAdGroup,
  updateAdOu,
  updateAdUser,
  type AdComputerDetails,
  type AdContainerNode,
  type AdDirectoryObject,
  type AdGroupDetails,
  type AdGroupItem,
  type AdOuDetails,
  type AdPrincipalItem,
  type AdUserDetails,
  type AdUserGroupMembership,
  type AdObjectType,
} from '../../services/adService';
import { useI18n } from '../../i18n/I18nContext';

const useStyles = makeStyles({
  root: {
    display: 'flex',
    flexDirection: 'column',
    height: '100%',
    minHeight: 0,
    backgroundColor: '#FFFFFF',
    fontFamily: "'Segoe UI', system-ui, -apple-system, sans-serif",
  },
  menuBar: {
    height: '24px',
    display: 'flex',
    alignItems: 'center',
    gap: '2px',
    padding: '0 6px',
    backgroundColor: '#FFFFFF',
    borderBottom: '1px solid #E5E7EB',
    flexShrink: 0,
  },
  menuBarBtn: {
    minWidth: 'auto',
    height: '20px',
    padding: '0 8px',
    fontSize: '12px',
    fontWeight: 400,
    color: '#111827',
    borderRadius: '2px',
  },
  toolbar: {
    height: '30px',
    display: 'flex',
    alignItems: 'center',
    gap: '2px',
    padding: '0 6px',
    backgroundColor: '#F5F6F7',
    borderBottom: '1px solid #D1D5DB',
    flexShrink: 0,
  },
  toolbarBtn: {
    minWidth: '24px',
    width: '24px',
    height: '24px',
    padding: 0,
    borderRadius: '2px',
  },
  body: {
    flex: 1,
    display: 'flex',
    minHeight: 0,
    overflow: 'hidden',
  },
  treePane: {
    width: '250px',
    display: 'flex',
    flexDirection: 'column',
    padding: '4px 2px',
    backgroundColor: '#FFFFFF',
    overflowY: 'auto',
    overflowX: 'auto',
    flexShrink: 0,
  },
  resizeHandle: {
    width: '4px',
    cursor: 'col-resize',
    borderLeft: '1px solid #D1D5DB',
    backgroundColor: '#F3F4F6',
    flexShrink: 0,
    touchAction: 'none',
    ':hover': {
      backgroundColor: '#93C5FD',
    },
  },
  treeRow: {
    display: 'flex',
    alignItems: 'center',
    gap: '4px',
    height: '21px',
    padding: '0 6px',
    borderRadius: '2px',
    border: '1px solid transparent',
    backgroundColor: 'transparent',
    cursor: 'pointer',
    textAlign: 'left',
    width: '100%',
    whiteSpace: 'nowrap',
    fontSize: '12px',
    color: '#111827',
    ':hover': {
      backgroundColor: '#E5F3FF',
    },
  },
  treeRowSelected: {
    backgroundColor: '#CCE8FF',
    border: '1px solid #99D1FF',
    ':hover': {
      backgroundColor: '#CCE8FF',
    },
  },
  treeChildRow: {
    paddingLeft: '18px',
  },
  treeSubChildRow: {
    paddingLeft: '36px',
  },
  contextMenuItem: {
    width: '100%',
    display: 'block',
    padding: '6px 14px',
    border: 'none',
    backgroundColor: 'transparent',
    cursor: 'pointer',
    fontSize: '12px',
    color: '#111827',
    textAlign: 'left',
    ':hover': {
      backgroundColor: '#F3F4F6',
    },
  },
  listPane: {
    flex: 1,
    display: 'flex',
    flexDirection: 'column',
    minWidth: 0,
    overflow: 'hidden',
    backgroundColor: '#FFFFFF',
  },
  filterBar: {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: '8px',
    padding: '4px 10px',
    borderBottom: '1px solid #E5E7EB',
    backgroundColor: '#F9FAFB',
  },
  tableWrap: {
    flex: 1,
    overflowY: 'auto',
    backgroundColor: '#FFFFFF',
  },
  mmcTable: {
    width: '100%',
    borderCollapse: 'collapse',
    fontSize: '12px',
    color: '#111827',
    tableLayout: 'fixed',
  },
  mmcTh: {
    textAlign: 'left',
    fontWeight: 400,
    fontSize: '12px',
    color: '#4B5563',
    padding: '4px 8px',
    borderBottom: '1px solid #E5E7EB',
    borderRight: '1px solid #E5E7EB',
    backgroundColor: '#FFFFFF',
    userSelect: 'none',
    position: 'sticky',
    top: 0,
    zIndex: 1,
  },
  mmcTr: {
    height: '22px',
    cursor: 'default',
    ':hover': {
      backgroundColor: '#E5F3FF',
    },
  },
  mmcTrSelected: {
    backgroundColor: '#CCE8FF',
    ':hover': {
      backgroundColor: '#CCE8FF',
    },
  },
  mmcTd: {
    padding: '2px 8px',
    whiteSpace: 'nowrap',
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    verticalAlign: 'middle',
  },
  statusBar: {
    height: '22px',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between',
    padding: '0 8px',
    backgroundColor: '#F5F6F7',
    borderTop: '1px solid #D1D5DB',
    color: '#4B5563',
    fontSize: '11px',
    flexShrink: 0,
  },
});

function MmcRootIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" style={{ flexShrink: 0 }}>
      <path d="M1.5 3.5h5l1.2 1.5H14.5v8.5h-13z" fill="#F8D787" stroke="#C59B38" strokeWidth="1" />
      <rect x="8.5" y="7" width="6" height="6.5" rx="0.8" fill="#FFFFFF" stroke="#1D4ED8" strokeWidth="1" />
      <circle cx="11.5" cy="9.2" r="1.1" fill="#2563EB" />
      <path d="M9.6 12.4c.3-1 3.5-1 3.8 0" stroke="#2563EB" strokeWidth="1" fill="none" />
    </svg>
  );
}

function MmcSavedQueriesIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" style={{ flexShrink: 0 }}>
      <path d="M1.5 3.5h5l1.2 1.5H14.5v8.5h-13z" fill="#F8D787" stroke="#C59B38" strokeWidth="1" />
      <circle cx="11" cy="10" r="2.2" fill="#FFFFFF" stroke="#374151" strokeWidth="1" />
      <line x1="12.6" y1="11.6" x2="14.5" y2="13.5" stroke="#374151" strokeWidth="1.2" />
    </svg>
  );
}

function MmcDomainIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" style={{ flexShrink: 0 }}>
      <polygon points="8,2 14,12.5 2,12.5" fill="#DBEAFE" stroke="#1D4ED8" strokeWidth="1.1" />
      <circle cx="8" cy="2.5" r="1.5" fill="#2563EB" />
      <circle cx="3" cy="12" r="1.5" fill="#16A34A" />
      <circle cx="13" cy="12" r="1.5" fill="#2563EB" />
    </svg>
  );
}

function DraggableMmcWindow({
  open,
  width,
  onClose,
  children,
}: {
  open: boolean;
  width: string;
  onClose: () => void;
  children: ReactNode;
}) {
  const [offset, setOffset] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const dragRef = useRef<{
    startX: number;
    startY: number;
    origX: number;
    origY: number;
  } | null>(null);

  useEffect(() => {
    if (open) {
      setOffset({ x: 0, y: 0 });
    }
  }, [open]);

  useEffect(() => {
    if (!open) return;
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        onClose();
      }
    }
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [onClose, open]);

  useEffect(() => {
    function handlePointerMove(event: PointerEvent) {
      const drag = dragRef.current;
      if (!drag) return;
      setOffset({
        x: drag.origX + (event.clientX - drag.startX),
        y: drag.origY + (event.clientY - drag.startY),
      });
    }
    function handlePointerUp() {
      dragRef.current = null;
    }
    window.addEventListener('pointermove', handlePointerMove);
    window.addEventListener('pointerup', handlePointerUp);
    window.addEventListener('pointercancel', handlePointerUp);
    return () => {
      window.removeEventListener('pointermove', handlePointerMove);
      window.removeEventListener('pointerup', handlePointerUp);
      window.removeEventListener('pointercancel', handlePointerUp);
    };
  }, []);

  if (!open) return null;

  return (
    <div
      style={{
        position: 'fixed',
        inset: 0,
        pointerEvents: 'none',
        zIndex: 3000,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
      }}
    >
      <div
        role="dialog"
        aria-modal="false"
        onClick={(event) => event.stopPropagation()}
        onPointerDown={(event) => {
          if (event.button !== 0) return;
          const target = event.target as HTMLElement | null;
          if (!target || target.closest('button')) return;
          if (!target.closest('[data-mmc-titlebar="true"]')) return;
          dragRef.current = {
            startX: event.clientX,
            startY: event.clientY,
            origX: offset.x,
            origY: offset.y,
          };
        }}
        style={{
          pointerEvents: 'auto',
          width,
          maxWidth: '94vw',
          borderRadius: 0,
          border: '1px solid #9CA3AF',
          backgroundColor: '#F0F0F0',
          boxShadow: '0 10px 28px rgba(0, 0, 0, 0.24)',
          overflow: 'hidden',
          transform: `translate(${offset.x}px, ${offset.y}px)`,
        }}
      >
        {children}
      </div>
    </div>
  );
}

function MmcFolderIcon({ isOu = false }: { isOu?: boolean }) {
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" style={{ flexShrink: 0 }}>
      <path d="M1.5 3.5h4.8l1.2 1.5H14.5v8h-13z" fill="#F8D787" stroke="#C59B38" strokeWidth="1" />
      <path d="M1.5 5.2h13v7.8h-13z" fill="#F8D787" stroke="#C59B38" strokeWidth="1" />
      {isOu && (
        <>
          <rect x="8.5" y="7.5" width="6" height="5.8" rx="0.6" fill="#FFFFFF" stroke="#1E40AF" strokeWidth="0.9" />
          <line x1="9.8" y1="9.4" x2="13.2" y2="9.4" stroke="#2563EB" strokeWidth="0.9" />
          <line x1="9.8" y1="11.2" x2="13.2" y2="11.2" stroke="#2563EB" strokeWidth="0.9" />
        </>
      )}
    </svg>
  );
}

function MmcComputerIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" style={{ flexShrink: 0 }}>
      <rect x="1.5" y="2.5" width="9.5" height="7" rx="0.8" fill="#E5E7EB" stroke="#374151" strokeWidth="1" />
      <rect x="2.8" y="3.8" width="6.9" height="4.4" fill="#2563EB" />
      <rect x="4.5" y="9.5" width="3.5" height="1.8" fill="#6B7280" />
      <rect x="3" y="11.3" width="6.5" height="1.2" fill="#4B5563" />
      <rect x="11.5" y="4.5" width="3.2" height="8" rx="0.5" fill="#D1D5DB" stroke="#374151" strokeWidth="0.9" />
      <circle cx="13.1" cy="6.3" r="0.6" fill="#22C55E" />
    </svg>
  );
}

function MmcUserIcon({ size = 16 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" style={{ flexShrink: 0 }}>
      <circle cx="8" cy="5.2" r="2.7" fill="#93C5FD" stroke="#1D4ED8" strokeWidth="1" />
      <path d="M3 13.5c.4-2.8 2.4-4.2 5-4.2s4.6 1.4 5 4.2z" fill="#60A5FA" stroke="#1D4ED8" strokeWidth="1" />
    </svg>
  );
}

function MmcGroupIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" style={{ flexShrink: 0 }}>
      <circle cx="6" cy="5.5" r="2.2" fill="#86EFAC" stroke="#15803D" strokeWidth="0.9" />
      <path d="M2 13c.3-2.2 1.8-3.4 4-3.4s3.7 1.2 4 3.4z" fill="#4ADE80" stroke="#15803D" strokeWidth="0.9" />
      <circle cx="10.8" cy="6.2" r="1.9" fill="#93C5FD" stroke="#1D4ED8" strokeWidth="0.9" />
      <path d="M8.5 13c.3-1.8 1.3-2.8 2.8-2.8 1.6 0 2.5 1 2.7 2.8z" fill="#60A5FA" stroke="#1D4ED8" strokeWidth="0.9" />
    </svg>
  );
}

function extractParentDn(dn: string): string {
  for (let i = 0; i < dn.length; i += 1) {
    if (dn[i] === '\\') {
      i += 1;
      continue;
    }
    if (dn[i] === ',') {
      return dn.slice(i + 1).trim();
    }
  }
  return '';
}

function renderAdObjectIcon(type: AdObjectType) {
  if (type === 'Usuário') {
    return <MmcUserIcon />;
  }
  if (type === 'Grupo de Segurança') {
    return <MmcGroupIcon />;
  }
  if (type === 'Computador') {
    return <MmcComputerIcon />;
  }
  return <MmcFolderIcon isOu={type === 'Unidade Organizacional'} />;
}

export function ActiveDirectoryView() {
  const styles = useStyles();
  const { t } = useI18n();
  const [domainName, setDomainName] = useState<string>('');
  const [netbiosName, setNetbiosName] = useState<string>('');
  const [containers, setContainers] = useState<AdContainerNode[]>([]);
  const [selectedNodeDn, setSelectedNodeDn] = useState<string>('');
  const [treeVisible, setTreeVisible] = useState(true);
  const [domainExpanded, setDomainExpanded] = useState(true);
  const [savestatesExpanded, setSavestatesExpanded] = useState(false);
  const [objects, setObjects] = useState<AdDirectoryObject[]>([]);
  const [objectsOwnerDn, setObjectsOwnerDn] = useState<string>('');
  const objectsOwnerDnRef = useRef<string>('');
  const objectsLoadSeqRef = useRef<number>(0);
  const [selectedObjectDn, setSelectedObjectDn] = useState<string | null>(null);
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [treeWidth, setTreeWidth] = useState(250);
  const [resizing, setResizing] = useState<{
    startX: number;
    startWidth: number;
  } | null>(null);
  const [createDialog, setCreateDialog] = useState<
    'user' | 'group' | 'ou' | null
  >(null);
  const [expandedOus, setExpandedOus] = useState<Record<string, boolean>>({});
  const [treeContextMenu, setTreeContextMenu] = useState<{
    x: number;
    y: number;
    dn: string;
    label: string;
  } | null>(null);
  const treeMenuRef = useRef<HTMLDivElement | null>(null);
  const [ouParentDn, setOuParentDn] = useState<string>('domain-root');
  const [ouParentLabel, setOuParentLabel] = useState<string>('');
  const [ouName, setOuName] = useState<string>('');
  const [ouProtectDeletion, setOuProtectDeletion] = useState<boolean>(true);
  const [showProtectionOption, setShowProtectionOption] = useState<boolean>(false);
  const [ouSubmitting, setOuSubmitting] = useState<boolean>(false);
  const [ouError, setOuError] = useState<string | null>(null);
  const [userStep, setUserStep] = useState<1 | 2>(1);
  const [userParentDn, setUserParentDn] = useState<string>('');
  const [userParentLabel, setUserParentLabel] = useState<string>('');
  const [userFirstName, setUserFirstName] = useState<string>('');
  const [userInitials, setUserInitials] = useState<string>('');
  const [userLastName, setUserLastName] = useState<string>('');
  const [userFullName, setUserFullName] = useState<string>('');
  const [userFullNameTouched, setUserFullNameTouched] = useState<boolean>(false);
  const [userLogonName, setUserLogonName] = useState<string>('');
  const [userSamName, setUserSamName] = useState<string>('');
  const [userSamTouched, setUserSamTouched] = useState<boolean>(false);
  const [userPassword, setUserPassword] = useState<string>('');
  const [userConfirmPassword, setUserConfirmPassword] = useState<string>('');
  const [userMustChangePwd, setUserMustChangePwd] = useState<boolean>(true);
  const [userCannotChangePwd, setUserCannotChangePwd] = useState<boolean>(false);
  const [userPwdNeverExpires, setUserPwdNeverExpires] = useState<boolean>(false);
  const [userAccountDisabled, setUserAccountDisabled] = useState<boolean>(false);
  const [userCopyTemplate, setUserCopyTemplate] = useState<{
    dn: string;
    name: string;
    samAccountName: string;
    office: string;
    description: string;
    profilePath: string;
    scriptPath: string;
    homeDirectory: string;
    homeDrive: string;
    logonHours?: boolean[];
    accountExpiresNever: boolean;
    accountExpiresDate: string;
    memberOfDns: string[];
  } | null>(null);
  const [userSubmitting, setUserSubmitting] = useState<boolean>(false);
  const [groupParentDn, setGroupParentDn] = useState<string>('');
  const [groupParentLabel, setGroupParentLabel] = useState<string>('');
  const [groupName, setGroupName] = useState<string>('');
  const [groupSamName, setGroupSamName] = useState<string>('');
  const [groupSamTouched, setGroupSamTouched] = useState<boolean>(false);
  const [groupScope, setGroupScope] = useState<'Global' | 'Domain' | 'Universal'>('Global');
  const [groupType, setGroupType] = useState<'Security' | 'Distribution'>('Security');
  const [groupDescription, setGroupDescription] = useState<string>('');
  const [groupSubmitting, setGroupSubmitting] = useState<boolean>(false);
  const [groupError, setGroupError] = useState<string | null>(null);
  const [groupContextMenu, setGroupContextMenu] = useState<{
    x: number;
    y: number;
    dn: string;
    name: string;
  } | null>(null);
  const [groupPropsOpen, setGroupPropsOpen] = useState<boolean>(false);
  const [groupPropsTab, setGroupPropsTab] = useState<'general' | 'members' | 'memberOf'>('general');
  const [groupPropsLoading, setGroupPropsLoading] = useState<boolean>(false);
  const [groupPropsSaving, setGroupPropsSaving] = useState<boolean>(false);
  const [groupPropsError, setGroupPropsError] = useState<string | null>(null);
  const [groupPropsTargetDn, setGroupPropsTargetDn] = useState<string>('');
  const [groupPropsTitle, setGroupPropsTitle] = useState<string>('');
  const [groupPropsInitial, setGroupPropsInitial] = useState<AdGroupDetails | null>(null);
  const [groupPropsForm, setGroupPropsForm] = useState<{
    name: string;
    samAccountName: string;
    description: string;
    email: string;
    groupScope: 'Global' | 'Domain' | 'Universal';
    groupType: 'Security' | 'Distribution';
    isSystemGroup: boolean;
    members: AdPrincipalItem[];
    memberOfGroups: AdUserGroupMembership[];
  } | null>(null);
  const [selectedGroupMemberDn, setSelectedGroupMemberDn] = useState<string>('');
  const [selectedGroupMemberOfDn, setSelectedGroupMemberOfDn] = useState<string>('');
  const [memberPickerOpen, setMemberPickerOpen] = useState<boolean>(false);
  const [memberPickerLoading, setMemberPickerLoading] = useState<boolean>(false);
  const [memberPickerError, setMemberPickerError] = useState<string | null>(null);
  const [availablePrincipals, setAvailablePrincipals] = useState<AdPrincipalItem[]>([]);
  const [memberPickerSearch, setMemberPickerSearch] = useState<string>('');
  const [memberPickerSelectedDns, setMemberPickerSelectedDns] = useState<string[]>([]);
  const [groupParentPickerMode, setGroupParentPickerMode] = useState<'user' | 'groupMemberOf' | 'computerMemberOf'>('user');
  const [userError, setUserError] = useState<string | null>(null);
  const [passwordAlertMessage, setPasswordAlertMessage] = useState<string | null>(null);
  const [deleteOuTarget, setDeleteOuTarget] = useState<{
    dn: string;
    name: string;
    protected: boolean;
    hasProtectedChild: boolean;
    hasChildren: boolean;
  } | null>(null);
  const [deleteOuSubmitting, setDeleteOuSubmitting] = useState<boolean>(false);
  const [deleteOuError, setDeleteOuError] = useState<string | null>(null);
  const [draggedItem, setDraggedItem] = useState<{
    dn: string;
    name: string;
    kind: 'computer' | 'user';
  } | null>(null);
  const [dropTargetOuDn, setDropTargetOuDn] = useState<string | null>(null);
  const [moveConfirmTarget, setMoveConfirmTarget] = useState<{
    dn: string;
    name: string;
    kind: 'computer' | 'user';
    targetOuDn: string;
    targetOuLabel: string;
  } | null>(null);
  const [movePickerTarget, setMovePickerTarget] = useState<{
    dn: string;
    name: string;
    kind: 'computer' | 'user';
  } | null>(null);
  const [hideSystemUsersAndGroups, setHideSystemUsersAndGroups] = useState<boolean>(() => {
    try {
      const saved = window.localStorage.getItem('opnserver.ad.hideSystemUsersAndGroups');
      return saved === null ? true : saved !== 'false';
    } catch {
      return true;
    }
  });
  const [selectedMoveOuDn, setSelectedMoveOuDn] = useState<string>('');
  const [moveSubmitting, setMoveSubmitting] = useState<boolean>(false);
  const [moveError, setMoveError] = useState<string | null>(null);
  const [computerContextMenu, setComputerContextMenu] = useState<{
    x: number;
    y: number;
    dn: string;
    name: string;
    enabled?: boolean;
  } | null>(null);
  const [resetComputerTarget, setResetComputerTarget] = useState<{
    dn: string;
    name: string;
    isDomainController: boolean;
  } | null>(null);
  const [resetComputerSubmitting, setResetComputerSubmitting] = useState<boolean>(false);
  const [resetComputerError, setResetComputerError] = useState<string | null>(null);
  const [disableComputerTarget, setDisableComputerTarget] = useState<{
    dn: string;
    name: string;
    isDomainController: boolean;
  } | null>(null);
  const [disableComputerSubmitting, setDisableComputerSubmitting] = useState<boolean>(false);
  const [disableComputerError, setDisableComputerError] = useState<string | null>(null);
  const [computerPropsOpen, setComputerPropsOpen] = useState<boolean>(false);
  const [computerPropsTab, setComputerPropsTab] = useState<'general' | 'os' | 'memberOf'>('general');
  const [computerPropsLoading, setComputerPropsLoading] = useState<boolean>(false);
  const [computerPropsSaving, setComputerPropsSaving] = useState<boolean>(false);
  const [computerPropsError, setComputerPropsError] = useState<string | null>(null);
  const [computerPropsTargetDn, setComputerPropsTargetDn] = useState<string>('');
  const [computerPropsTitle, setComputerPropsTitle] = useState<string>('');
  const [computerPropsInitial, setComputerPropsInitial] = useState<AdComputerDetails | null>(null);
  const [computerPropsForm, setComputerPropsForm] = useState<{
    name: string;
    samAccountName: string;
    dnsHostName: string;
    description: string;
    location: string;
    operatingSystem: string;
    operatingSystemVersion: string;
    operatingSystemServicePack: string;
    enabled: boolean;
    isDomainController: boolean;
    primaryGroupId: string;
    memberOfGroups: AdUserGroupMembership[];
    whenCreated: string;
    whenChanged: string;
  } | null>(null);
  const [selectedComputerMemberOfDn, setSelectedComputerMemberOfDn] = useState<string>('');
  const [deleteComputerTarget, setDeleteComputerTarget] = useState<{
    dn: string;
    name: string;
    isDomainController: boolean;
  } | null>(null);
  const [deleteComputerSubmitting, setDeleteComputerSubmitting] = useState<boolean>(false);
  const [deleteComputerError, setDeleteComputerError] = useState<string | null>(null);
  const [userContextMenu, setUserContextMenu] = useState<{
    x: number;
    y: number;
    dn: string;
    name: string;
    enabled?: boolean;
  } | null>(null);
  const [deleteUserTarget, setDeleteUserTarget] = useState<{
    dn: string;
    name: string;
    isProtectedAccount: boolean;
  } | null>(null);
  const [deleteUserSubmitting, setDeleteUserSubmitting] = useState<boolean>(false);
  const [deleteUserError, setDeleteUserError] = useState<string | null>(null);
  const [deleteGroupTarget, setDeleteGroupTarget] = useState<{
    dn: string;
    name: string;
    isProtectedGroup: boolean;
  } | null>(null);
  const [deleteGroupSubmitting, setDeleteGroupSubmitting] = useState<boolean>(false);
  const [deleteGroupError, setDeleteGroupError] = useState<string | null>(null);

  function isProtectedAdGroup(dn: string, name: string): boolean {
    const lowerDn = dn.trim().toLowerCase();
    const lowerName = name.trim().toLowerCase();
    const reserved = new Set([
      'domain admins',
      'enterprise admins',
      'schema admins',
      'administrators',
      'account operators',
      'server operators',
      'backup operators',
      'print operators',
      'replicator',
      'guests',
      'users',
      'krbtgt',
      'dnsadmins',
      'dnsupdateproxy',
      'domain users',
      'domain guests',
      'domain computers',
      'domain controllers',
      'cert publishers',
      'ras and ias servers',
      'group policy creator owners',
      'read-only domain controllers',
      'enterprise read-only domain controllers',
      'allowed rodc password replication group',
      'denied rodc password replication group',
      'cloneable domain controllers',
      'protected users',
      'key admins',
      'enterprise key admins',
    ]);
    return (
      lowerDn.includes(',cn=builtin,') ||
      lowerDn.includes(',ou=domain controllers,') ||
      reserved.has(lowerName)
    );
  }
  const [userPropsOpen, setUserPropsOpen] = useState<boolean>(false);
  const [userPropsTab, setUserPropsTab] = useState<'general' | 'account' | 'profile' | 'memberOf'>('general');
  const [userPropsLoading, setUserPropsLoading] = useState<boolean>(false);
  const [userPropsSaving, setUserPropsSaving] = useState<boolean>(false);
  const [userPropsError, setUserPropsError] = useState<string | null>(null);
  const [userPropsTargetDn, setUserPropsTargetDn] = useState<string>('');
  const [userPropsTitle, setUserPropsTitle] = useState<string>('');
  const [userPropsInitial, setUserPropsInitial] = useState<AdUserDetails | null>(null);
  const [userPropsForm, setUserPropsForm] = useState<{
    firstName: string;
    initials: string;
    lastName: string;
    displayName: string;
    description: string;
    office: string;
    telephone: string;
    email: string;
    webPage: string;
    userLogonName: string;
    samAccountName: string;
    domainName: string;
    netbiosName: string;
    mustChangePassword: boolean;
    cannotChangePassword: boolean;
    passwordNeverExpires: boolean;
    accountDisabled: boolean;
    isLockedOut: boolean;
    unlockAccount: boolean;
    logonHours: boolean[];
    profilePath: string;
    scriptPath: string;
    homeFolderMode: 'local' | 'connect';
    homeDrive: string;
    homeDirectory: string;
    primaryGroupName: string;
    memberOfGroups: AdUserGroupMembership[];
    accountExpiresNever: boolean;
    accountExpiresDate: string;
  } | null>(null);
  const [selectedMemberGroupDn, setSelectedMemberGroupDn] = useState<string>('');
  const [groupPickerOpen, setGroupPickerOpen] = useState<boolean>(false);
  const [groupPickerLoading, setGroupPickerLoading] = useState<boolean>(false);
  const [groupPickerError, setGroupPickerError] = useState<string | null>(null);
  const [availableGroups, setAvailableGroups] = useState<AdGroupItem[]>([]);
  const [groupPickerSearch, setGroupPickerSearch] = useState<string>('');
  const [groupPickerSelectedDns, setGroupPickerSelectedDns] = useState<string[]>([]);
  const [logonHoursOpen, setLogonHoursOpen] = useState<boolean>(false);
  const [logonHoursDraft, setLogonHoursDraft] = useState<boolean[]>(() => Array(168).fill(true));
  const [logonHoursSel, setLogonHoursSel] = useState<{
    startDay: number;
    startHour: number;
    endDay: number;
    endHour: number;
  }>({ startDay: 0, startHour: 0, endDay: 6, endHour: 23 });
  const [logonHoursDragging, setLogonHoursDragging] = useState<boolean>(false);
  const [logonHoursMode, setLogonHoursMode] = useState<'allow' | 'deny'>('allow');
  const [ouPropsOpen, setOuPropsOpen] = useState<boolean>(false);
  const [ouPropsLoading, setOuPropsLoading] = useState<boolean>(false);
  const [ouPropsSaving, setOuPropsSaving] = useState<boolean>(false);
  const [ouPropsError, setOuPropsError] = useState<string | null>(null);
  const [ouPropsTargetDn, setOuPropsTargetDn] = useState<string>('');
  const [ouPropsTitle, setOuPropsTitle] = useState<string>('');
  const [ouPropsInitial, setOuPropsInitial] = useState<AdOuDetails | null>(null);
  const [ouPropsForm, setOuPropsForm] = useState<{
    name: string;
    description: string;
    isDomainControllers: boolean;
  } | null>(null);
  const [resetPwdTarget, setResetPwdTarget] = useState<{
    dn: string;
    name: string;
    isProtected: boolean;
  } | null>(null);
  const [resetPwdValue, setResetPwdValue] = useState<string>('');
  const [resetPwdConfirm, setResetPwdConfirm] = useState<string>('');
  const [resetPwdMustChange, setResetPwdMustChange] = useState<boolean>(false);
  const [resetPwdUnlock, setResetPwdUnlock] = useState<boolean>(false);
  const [resetPwdSubmitting, setResetPwdSubmitting] = useState<boolean>(false);
  const [resetPwdError, setResetPwdError] = useState<string | null>(null);

  function isResetPasswordProtected(dn: string, name: string): boolean {
    const lowerDn = dn.trim().toLowerCase();
    const lowerName = name.trim().toLowerCase();
    return (
      lowerDn.startsWith('cn=krbtgt,') ||
      lowerDn.startsWith('cn=guest,') ||
      lowerDn.includes(',cn=builtin,') ||
      lowerDn.includes(',ou=domain controllers,') ||
      lowerName === 'krbtgt' ||
      lowerName === 'guest' ||
      lowerName.startsWith('dns-')
    );
  }

  function isProtectedAdUser(dn: string, name: string): boolean {
    const lowerDn = dn.trim().toLowerCase();
    const lowerName = name.trim().toLowerCase();
    return (
      lowerDn.startsWith('cn=administrator,') ||
      lowerDn.startsWith('cn=guest,') ||
      lowerDn.startsWith('cn=krbtgt,') ||
      lowerDn.includes(',cn=builtin,') ||
      lowerDn.includes(',ou=domain controllers,') ||
      lowerName === 'administrator' ||
      lowerName === 'guest' ||
      lowerName === 'krbtgt' ||
      lowerName.startsWith('dns-')
    );
  }

  function isOuCreatableDn(dn: string): boolean {
    if (!dn) return false;
    return dn === 'domain-root' || dn.toUpperCase().startsWith('OU=');
  }

  function isUserCreatableDn(dn: string): boolean {
    if (!dn) return false;
    const upper = dn.toUpperCase();
    return isDeletableOuDn(dn) || upper.startsWith('CN=USERS,');
  }

  function resolveUserTargetDn(preferredDn?: string): string {
    const candidate = preferredDn || selectedNodeDn;
    if (isUserCreatableDn(candidate)) {
      return candidate;
    }
    const usersNode = containers.find((c) => c.dn.toUpperCase().startsWith('CN=USERS,'));
    if (usersNode) return usersNode.dn;
    const dcSuffix = domainName
      .split('.')
      .filter(Boolean)
      .map((part) => `DC=${part}`)
      .join(',');
    return dcSuffix ? `CN=Users,${dcSuffix}` : 'CN=Users';
  }

  function composeUserFullName(first: string, initials: string, last: string): string {
    const parts: string[] = [];
    if (first.trim()) parts.push(first.trim());
    if (initials.trim()) parts.push(`${initials.trim().replace(/\.$/, '')}.`);
    if (last.trim()) parts.push(last.trim());
    return parts.join(' ');
  }

  function openCreateUserDialog(preferredDn?: string) {
    setTreeContextMenu(null);
    const targetDn = resolveUserTargetDn(preferredDn);
    setUserParentDn(targetDn);
    setUserParentLabel(formatDnBreadcrumb(targetDn));
    setUserStep(1);
    setUserFirstName('');
    setUserInitials('');
    setUserLastName('');
    setUserFullName('');
    setUserFullNameTouched(false);
    setUserLogonName('');
    setUserSamName('');
    setUserSamTouched(false);
    setUserPassword('');
    setUserConfirmPassword('');
    setUserMustChangePwd(true);
    setUserCannotChangePwd(false);
    setUserPwdNeverExpires(false);
    setUserAccountDisabled(false);
    setUserCopyTemplate(null);
    setUserError(null);
    setCreateDialog('user');
  }

  async function handleCopyUserFromTemplate(dn: string, name: string) {
    setUserContextMenu(null);
    if (isProtectedAdUser(dn, name)) return;
    setError(null);
    try {
      const details = await fetchAdUserDetails(dn);
      const parentDn = extractParentDn(dn) || resolveUserTargetDn();
      const targetDn = resolveUserTargetDn(parentDn);
      const nonPrimaryGroups = (details.memberOfGroups ?? [])
        .filter((g) => !g.isPrimary)
        .map((g) => g.dn);

      setUserParentDn(targetDn);
      setUserParentLabel(formatDnBreadcrumb(targetDn));
      setUserStep(1);
      setUserFirstName('');
      setUserInitials('');
      setUserLastName('');
      setUserFullName('');
      setUserFullNameTouched(false);
      setUserLogonName('');
      setUserSamName('');
      setUserSamTouched(false);
      setUserPassword('');
      setUserConfirmPassword('');
      const cannotChange = Boolean(details.cannotChangePassword);
      const neverExp = Boolean(details.passwordNeverExpires);
      setUserMustChangePwd(!cannotChange && !neverExp ? Boolean(details.mustChangePassword) : false);
      setUserCannotChangePwd(cannotChange);
      setUserPwdNeverExpires(neverExp);
      setUserAccountDisabled(Boolean(details.accountDisabled));
      setUserCopyTemplate({
        dn,
        name: details.displayName || details.cn || name,
        samAccountName: details.samAccountName || '',
        office: details.office ?? '',
        description: details.description ?? '',
        profilePath: details.profilePath ?? '',
        scriptPath: details.scriptPath ?? '',
        homeDirectory: details.homeDirectory ?? '',
        homeDrive: details.homeDrive ?? '',
        logonHours:
          Array.isArray(details.logonHours) && details.logonHours.length === 168
            ? details.logonHours.map(Boolean)
            : undefined,
        accountExpiresNever: details.accountExpiresNever !== false,
        accountExpiresDate: details.accountExpiresDate ?? '',
        memberOfDns: nonPrimaryGroups,
      });
      setUserError(null);
      setCreateDialog('user');
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : t('Could not load template user details.', 'Não foi possível carregar os dados do usuário modelo.')
      );
    }
  }

  async function handleCreateUserSubmit() {
    if (userSubmitting) return;
    if (!userPassword) {
      setUserError(null);
      setPasswordAlertMessage(t('Enter a password for the user.', 'Informe uma senha para o usuário.'));
      return;
    }
    if (userPassword !== userConfirmPassword) {
      setUserError(null);
      setPasswordAlertMessage(t('The passwords do not match.', 'As senhas informadas não conferem.'));
      return;
    }
    setUserSubmitting(true);
    setUserError(null);
    setPasswordAlertMessage(null);
    try {
      const sam = (userSamName.trim() || userLogonName.trim()).slice(0, 20);
      const replaceTemplateSam = (val: string) => {
        if (!val || !userCopyTemplate?.samAccountName) return val;
        const escaped = userCopyTemplate.samAccountName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        return val.replace(new RegExp(escaped, 'gi'), sam);
      };
      await createAdUser({
        parentDn: userParentDn,
        firstName: userFirstName.trim(),
        initials: userInitials.trim(),
        lastName: userLastName.trim(),
        fullName: userFullName.trim() || sam,
        userLogonName: userLogonName.trim() || sam,
        samAccountName: sam,
        password: userPassword,
        mustChangePassword: userMustChangePwd,
        cannotChangePassword: userCannotChangePwd,
        passwordNeverExpires: userPwdNeverExpires,
        accountDisabled: userAccountDisabled,
        ...(userCopyTemplate
          ? {
              templateDn: userCopyTemplate.dn,
              office: userCopyTemplate.office,
              description: userCopyTemplate.description,
              profilePath: replaceTemplateSam(userCopyTemplate.profilePath),
              scriptPath: userCopyTemplate.scriptPath,
              homeDirectory: replaceTemplateSam(userCopyTemplate.homeDirectory),
              homeDrive: userCopyTemplate.homeDrive,
              logonHours: userCopyTemplate.logonHours,
              accountExpiresNever: userCopyTemplate.accountExpiresNever,
              accountExpiresDate: userCopyTemplate.accountExpiresDate,
              memberOfDns: userCopyTemplate.memberOfDns,
            }
          : {}),
      });
      setUserCopyTemplate(null);
      setCreateDialog(null);
      setSelectedNodeDn(userParentDn);
      await loadOverview();
      await loadNodeObjects(userParentDn);
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : t('Could not create user in Active Directory.', 'Não foi possível criar o usuário no Active Directory.');
      const lower = msg.toLowerCase();
      if (
        lower.includes('senha') ||
        lower.includes('password') ||
        lower.includes('0000052d') ||
        lower.includes('complexidade') ||
        lower.includes('check_password_restrictions')
      ) {
        setPasswordAlertMessage(msg);
      } else {
        setUserError(msg);
      }
    } finally {
      setUserSubmitting(false);
    }
  }

  function openCreateGroupDialog(preferredDn?: string) {
    setTreeContextMenu(null);
    const targetDn = resolveUserTargetDn(preferredDn);
    setGroupParentDn(targetDn);
    setGroupParentLabel(formatDnBreadcrumb(targetDn));
    setGroupName('');
    setGroupSamName('');
    setGroupSamTouched(false);
    setGroupScope('Global');
    setGroupType('Security');
    setGroupDescription('');
    setGroupError(null);
    setCreateDialog('group');
  }

  async function handleCreateGroupSubmit() {
    if (groupSubmitting) return;
    const trimmedName = groupName.trim();
    if (!trimmedName) {
      setGroupError(t('Enter a group name.', 'Informe o nome do grupo.'));
      return;
    }
    const sam = (groupSamName.trim() || trimmedName).slice(0, 64);
    setGroupSubmitting(true);
    setGroupError(null);
    try {
      await createAdGroup({
        parentDn: groupParentDn,
        name: trimmedName,
        samAccountName: sam,
        groupScope,
        groupType,
        description: groupDescription.trim(),
      });
      setCreateDialog(null);
      setSelectedNodeDn(groupParentDn);
      await loadOverview();
      await loadNodeObjects(groupParentDn);
    } catch (err) {
      setGroupError(
        err instanceof Error
          ? err.message
          : t('Could not create group in Active Directory.', 'Não foi possível criar o grupo no Active Directory.')
      );
    } finally {
      setGroupSubmitting(false);
    }
  }

  function isDeletableOuDn(dn: string): boolean {
    if (!dn) return false;
    const upper = dn.toUpperCase();
    return upper.startsWith('OU=') && !upper.startsWith('OU=DOMAIN CONTROLLERS,');
  }

  function isMovableTargetDn(dn: string, kind: 'computer' | 'user'): boolean {
    if (!dn) return false;
    const upper = dn.toUpperCase();
    if (kind === 'user') {
      return isDeletableOuDn(dn) || upper.startsWith('CN=USERS,');
    }
    return isDeletableOuDn(dn) || upper.startsWith('CN=COMPUTERS,');
  }

  function findNodeInTree(list: AdContainerNode[], dn: string): AdContainerNode | null {
    for (const item of list) {
      if (item.dn.toLowerCase() === dn.toLowerCase()) return item;
      if (item.children && item.children.length > 0) {
        const found = findNodeInTree(item.children, dn);
        if (found) return found;
      }
    }
    return null;
  }

  function hasProtectedChildOu(node: AdContainerNode | null): boolean {
    if (!node || !node.children) return false;
    for (const child of node.children) {
      if (child.protected || hasProtectedChildOu(child)) return true;
    }
    return false;
  }

  function openDeleteOuDialog(dn: string, fallbackName?: string) {
    if (!isDeletableOuDn(dn)) return;
    setTreeContextMenu(null);
    const treeNode = findNodeInTree(containers, dn);
    const listObj = objects.find((o) => o.dn.toLowerCase() === dn.toLowerCase());
    const name =
      treeNode?.name ||
      listObj?.name ||
      fallbackName ||
      dn.split(',', 1)[0].replace(/^OU=/i, '');
    const isProtected = Boolean(treeNode?.protected ?? listObj?.protected);
    const hasChildren = Boolean(treeNode?.children && treeNode.children.length > 0);
    setDeleteOuTarget({
      dn,
      name,
      protected: isProtected,
      hasProtectedChild: hasProtectedChildOu(treeNode),
      hasChildren,
    });
    setDeleteOuError(null);
  }

  function formatDnBreadcrumb(dn: string): string {
    if (!dn || dn === 'domain-root') return domainName || 'domain';
    const ouParts = dn
      .split(',')
      .filter((p) => p.trim().toUpperCase().startsWith('OU='))
      .map((p) => p.split('=', 2)[1]?.trim() ?? '')
      .filter(Boolean)
      .reverse();
    return ouParts.length > 0 ? `${domainName}/${ouParts.join('/')}` : domainName;
  }

  function openCreateOuDialog(parentDn: string, label?: string) {
    if (!isOuCreatableDn(parentDn)) return;
    setTreeContextMenu(null);
    setOuParentDn(parentDn);
    setOuParentLabel(label || formatDnBreadcrumb(parentDn));
    setOuName('');
    setOuProtectDeletion(true);
    setOuError(null);
    setCreateDialog('ou');
  }

  function nodeExistsInTree(list: AdContainerNode[], dn: string): boolean {
    for (const item of list) {
      if (item.dn === dn) return true;
      if (item.children && item.children.length > 0 && nodeExistsInTree(item.children, dn)) {
        return true;
      }
    }
    return false;
  }

  const loadOverview = useCallback(async () => {
    setLoading(true);
    try {
      const overview = await fetchAdOverview();
      setDomainName(overview.domainName);
      setNetbiosName(
        overview.netbiosName || (overview.domainName.split('.')[0] ?? '').toUpperCase()
      );
      setContainers(overview.containers);
      if (typeof overview.hideSystemUsersAndGroups === 'boolean') {
        setHideSystemUsersAndGroups(overview.hideSystemUsersAndGroups);
        try {
          window.localStorage.setItem(
            'opnserver.ad.hideSystemUsersAndGroups',
            String(overview.hideSystemUsersAndGroups)
          );
        } catch {
          // ignore storage errors
        }
      }
      setSelectedNodeDn((prev) => {
        if (prev && (prev === 'domain-root' || prev === 'savestates' || nodeExistsInTree(overview.containers, prev))) {
          return prev;
        }
        const usersNode = overview.containers.find((c) => c.name.toLowerCase() === 'users');
        return usersNode?.dn ?? overview.containers[0]?.dn ?? 'domain-root';
      });
      setError(null);
    } catch (err) {
      setDomainName('');
      setNetbiosName('');
      setContainers([]);
      setObjects([]);
      setError(
        err instanceof Error
          ? err.message
          : t(
              'Could not connect to Samba 4 AD DC via backend.',
              'Não foi possível conectar ao Samba 4 AD DC via backend.'
            )
      );
    } finally {
      setLoading(false);
    }
  }, [t]);

  const loadNodeObjects = useCallback(async (dn: string) => {
    const seq = ++objectsLoadSeqRef.current;
    if (!dn || dn === 'savestates') {
      setObjects([]);
      objectsOwnerDnRef.current = dn;
      setObjectsOwnerDn(dn);
      setLoading(false);
      return;
    }
    setLoading(true);
    setSelectedObjectDn(null);
    if (objectsOwnerDnRef.current.toLowerCase() !== dn.toLowerCase()) {
      setObjects([]);
      objectsOwnerDnRef.current = '';
      setObjectsOwnerDn('');
    }
    try {
      const items = await fetchAdObjects(dn);
      if (seq !== objectsLoadSeqRef.current) return;
      setObjects(items);
      objectsOwnerDnRef.current = dn;
      setObjectsOwnerDn(dn);
      setError(null);
    } catch (err) {
      if (seq !== objectsLoadSeqRef.current) return;
      setObjects([]);
      objectsOwnerDnRef.current = dn;
      setObjectsOwnerDn(dn);
      setError(
        err instanceof Error
          ? err.message
          : t(
              'Waiting for Active Directory backend endpoints (/api/ad/objects).',
              'Aguardando endpoints reais do Active Directory (/api/ad/objects).'
            )
      );
    } finally {
      if (seq === objectsLoadSeqRef.current) {
        setLoading(false);
      }
    }
  }, [t]);

  useEffect(() => {
    void loadOverview();
  }, [loadOverview]);

  useEffect(() => {
    void loadNodeObjects(selectedNodeDn);
  }, [selectedNodeDn, loadNodeObjects]);

  useEffect(() => {
    if (!treeContextMenu && !computerContextMenu && !userContextMenu && !groupContextMenu) return;
    const handlePointerDown = (event: PointerEvent) => {
      const target = event.target as Node | null;
      if (treeMenuRef.current && target && treeMenuRef.current.contains(target)) {
        return;
      }
      setTreeContextMenu(null);
      setComputerContextMenu(null);
      setUserContextMenu(null);
      setGroupContextMenu(null);
    };
    const handleContextMenu = (event: MouseEvent) => {
      const target = event.target as Node | null;
      if (treeMenuRef.current && target && treeMenuRef.current.contains(target)) {
        return;
      }
      setTreeContextMenu(null);
      setComputerContextMenu(null);
      setUserContextMenu(null);
      setGroupContextMenu(null);
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setTreeContextMenu(null);
        setComputerContextMenu(null);
        setUserContextMenu(null);
        setGroupContextMenu(null);
      }
    };
    const handleBlur = () => {
      setTreeContextMenu(null);
      setComputerContextMenu(null);
      setUserContextMenu(null);
      setGroupContextMenu(null);
    };

    window.addEventListener('pointerdown', handlePointerDown, true);
    window.addEventListener('contextmenu', handleContextMenu, true);
    window.addEventListener('keydown', handleKeyDown, true);
    window.addEventListener('blur', handleBlur);
    return () => {
      window.removeEventListener('pointerdown', handlePointerDown, true);
      window.removeEventListener('contextmenu', handleContextMenu, true);
      window.removeEventListener('keydown', handleKeyDown, true);
      window.removeEventListener('blur', handleBlur);
    };
  }, [treeContextMenu, computerContextMenu, userContextMenu, groupContextMenu]);

  async function handleCreateOuSubmit() {
    const trimmed = ouName.trim();
    if (!trimmed || ouSubmitting) return;
    setOuSubmitting(true);
    setOuError(null);
    try {
      const res = await createAdOu({
        name: trimmed,
        parentDn: ouParentDn,
        protectFromDeletion: ouProtectDeletion,
      });
      if (ouParentDn !== 'domain-root') {
        setExpandedOus((prev) => ({ ...prev, [ouParentDn]: true }));
      } else {
        setDomainExpanded(true);
      }
      setCreateDialog(null);
      await loadOverview();
      if (res.dn) {
        setSelectedNodeDn(res.dn);
      } else {
        await loadNodeObjects(ouParentDn);
      }
    } catch (err) {
      setOuError(
        err instanceof Error
          ? err.message
          : t('Could not create Organizational Unit.', 'Não foi possível criar a Unidade Organizacional.')
      );
    } finally {
      setOuSubmitting(false);
    }
  }

  async function handleToggleOuProtection(dn: string, nextProtected: boolean) {
    setTreeContextMenu(null);
    try {
      await setAdOuProtection(dn, nextProtected);
      await loadOverview();
      if (deleteOuTarget && deleteOuTarget.dn.toLowerCase() === dn.toLowerCase()) {
        setDeleteOuTarget((prev) => (prev ? { ...prev, protected: nextProtected } : null));
        setDeleteOuError(null);
      }
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : t('Could not update OU protection.', 'Não foi possível atualizar a proteção da OU.');
      if (deleteOuTarget) {
        setDeleteOuError(msg);
      } else {
        setError(msg);
      }
    }
  }

  async function handleConfirmDeleteOu() {
    if (!deleteOuTarget || deleteOuSubmitting) return;
    setDeleteOuSubmitting(true);
    setDeleteOuError(null);
    try {
      await deleteAdOu(deleteOuTarget.dn, true);
      const deletedDn = deleteOuTarget.dn;
      const parentDn = extractParentDn(deletedDn) || 'domain-root';
      setDeleteOuTarget(null);
      setSelectedObjectDn(null);
      if (selectedNodeDn.toLowerCase() === deletedDn.toLowerCase()) {
        setSelectedNodeDn(parentDn.toUpperCase().startsWith('OU=') ? parentDn : 'domain-root');
      }
      await loadOverview();
      await loadNodeObjects(selectedNodeDn);
    } catch (err) {
      setDeleteOuError(
        err instanceof Error
          ? err.message
          : t('Could not delete Organizational Unit.', 'Não foi possível excluir a Unidade Organizacional.')
      );
    } finally {
      setDeleteOuSubmitting(false);
    }
  }

  async function handleConfirmDeleteComputer() {
    if (!deleteComputerTarget || deleteComputerSubmitting || deleteComputerTarget.isDomainController) return;
    setDeleteComputerSubmitting(true);
    setDeleteComputerError(null);
    try {
      await deleteAdComputer(deleteComputerTarget.dn);
      const deletedDn = deleteComputerTarget.dn;
      setDeleteComputerTarget(null);
      if (selectedObjectDn?.toLowerCase() === deletedDn.toLowerCase()) {
        setSelectedObjectDn(null);
      }
      await loadOverview();
      await loadNodeObjects(selectedNodeDn);
    } catch (err) {
      setDeleteComputerError(
        err instanceof Error
          ? err.message
          : t('Could not delete Computer account.', 'Não foi possível excluir a conta do computador.')
      );
    } finally {
      setDeleteComputerSubmitting(false);
    }
  }

  async function handleConfirmDeleteUser() {
    if (!deleteUserTarget || deleteUserSubmitting || deleteUserTarget.isProtectedAccount) return;
    setDeleteUserSubmitting(true);
    setDeleteUserError(null);
    try {
      await deleteAdUser(deleteUserTarget.dn);
      const deletedDn = deleteUserTarget.dn;
      setDeleteUserTarget(null);
      if (selectedObjectDn?.toLowerCase() === deletedDn.toLowerCase()) {
        setSelectedObjectDn(null);
      }
      await loadOverview();
      await loadNodeObjects(selectedNodeDn);
    } catch (err) {
      setDeleteUserError(
        err instanceof Error
          ? err.message
          : t('Could not delete User account.', 'Não foi possível excluir a conta do usuário.')
      );
    } finally {
      setDeleteUserSubmitting(false);
    }
  }

  async function handleConfirmDeleteGroup() {
    if (!deleteGroupTarget || deleteGroupSubmitting || deleteGroupTarget.isProtectedGroup) return;
    setDeleteGroupSubmitting(true);
    setDeleteGroupError(null);
    try {
      await deleteAdGroup(deleteGroupTarget.dn);
      const deletedDn = deleteGroupTarget.dn;
      setDeleteGroupTarget(null);
      if (selectedObjectDn?.toLowerCase() === deletedDn.toLowerCase()) {
        setSelectedObjectDn(null);
      }
      await loadOverview();
      await loadNodeObjects(selectedNodeDn);
    } catch (err) {
      setDeleteGroupError(
        err instanceof Error
          ? err.message
          : t('Could not delete Group.', 'Não foi possível excluir o grupo.')
      );
    } finally {
      setDeleteGroupSubmitting(false);
    }
  }

  function applyUserDetailsToForm(details: AdUserDetails) {
    setUserPropsInitial(details);
    setUserPropsTitle(details.displayName || details.cn || details.samAccountName);
    setUserPropsForm({
      firstName: details.firstName ?? '',
      initials: details.initials ?? '',
      lastName: details.lastName ?? '',
      displayName: details.displayName ?? '',
      description: details.description ?? '',
      office: details.office ?? '',
      telephone: details.telephone ?? '',
      email: details.email ?? '',
      webPage: details.webPage ?? '',
      userLogonName: details.userLogonName ?? '',
      samAccountName: details.samAccountName ?? '',
      domainName: details.domainName || domainName,
      netbiosName: details.netbiosName || netbiosName,
      mustChangePassword: Boolean(details.mustChangePassword),
      cannotChangePassword: Boolean(details.cannotChangePassword),
      passwordNeverExpires: Boolean(details.passwordNeverExpires),
      accountDisabled: Boolean(details.accountDisabled),
      isLockedOut: Boolean(details.isLockedOut),
      unlockAccount: false,
      logonHours:
        Array.isArray(details.logonHours) && details.logonHours.length === 168
          ? details.logonHours.map(Boolean)
          : Array(168).fill(true),
      profilePath: details.profilePath ?? '',
      scriptPath: details.scriptPath ?? '',
      homeFolderMode: details.homeDrive ? 'connect' : 'local',
      homeDrive: details.homeDrive || 'H:',
      homeDirectory: details.homeDirectory ?? '',
      primaryGroupName: details.primaryGroupName || 'Domain Users',
      memberOfGroups: Array.isArray(details.memberOfGroups) ? details.memberOfGroups : [],
      accountExpiresNever: details.accountExpiresNever !== false,
      accountExpiresDate: details.accountExpiresDate ?? '',
    });
    setSelectedMemberGroupDn('');
  }

  async function openUserPropertiesDialog(dn: string, fallbackName: string) {
    setUserPropsOpen(true);
    setUserPropsTab('general');
    setUserPropsTargetDn(dn);
    setUserPropsTitle(fallbackName);
    setUserPropsLoading(true);
    setUserPropsSaving(false);
    setUserPropsError(null);
    setUserPropsForm(null);
    try {
      const details = await fetchAdUserDetails(dn);
      applyUserDetailsToForm(details);
    } catch (err) {
      setUserPropsError(
        err instanceof Error
          ? err.message
          : t('Could not load user properties.', 'Não foi possível carregar as propriedades do usuário.')
      );
    } finally {
      setUserPropsLoading(false);
    }
  }

  const isUserPropsDirty = Boolean(
    userPropsInitial &&
      userPropsForm &&
      (userPropsForm.firstName !== (userPropsInitial.firstName ?? '') ||
        userPropsForm.initials !== (userPropsInitial.initials ?? '') ||
        userPropsForm.lastName !== (userPropsInitial.lastName ?? '') ||
        userPropsForm.displayName !== (userPropsInitial.displayName ?? '') ||
        userPropsForm.description !== (userPropsInitial.description ?? '') ||
        userPropsForm.office !== (userPropsInitial.office ?? '') ||
        userPropsForm.telephone !== (userPropsInitial.telephone ?? '') ||
        userPropsForm.email !== (userPropsInitial.email ?? '') ||
        userPropsForm.webPage !== (userPropsInitial.webPage ?? '') ||
        userPropsForm.userLogonName !== (userPropsInitial.userLogonName ?? '') ||
        userPropsForm.samAccountName !== (userPropsInitial.samAccountName ?? '') ||
        userPropsForm.mustChangePassword !== Boolean(userPropsInitial.mustChangePassword) ||
        userPropsForm.cannotChangePassword !== Boolean(userPropsInitial.cannotChangePassword) ||
        userPropsForm.passwordNeverExpires !== Boolean(userPropsInitial.passwordNeverExpires) ||
        userPropsForm.accountDisabled !== Boolean(userPropsInitial.accountDisabled) ||
        userPropsForm.unlockAccount ||
        JSON.stringify(userPropsForm.logonHours) !==
          JSON.stringify(
            Array.isArray(userPropsInitial.logonHours) && userPropsInitial.logonHours.length === 168
              ? userPropsInitial.logonHours.map(Boolean)
              : Array(168).fill(true)
          ) ||
        userPropsForm.profilePath !== (userPropsInitial.profilePath ?? '') ||
        userPropsForm.scriptPath !== (userPropsInitial.scriptPath ?? '') ||
        userPropsForm.homeDirectory !== (userPropsInitial.homeDirectory ?? '') ||
        (userPropsForm.homeFolderMode === 'connect' ? userPropsForm.homeDrive : '') !==
          (userPropsInitial.homeDrive ?? '') ||
        JSON.stringify(
          userPropsForm.memberOfGroups.filter((g) => !g.isPrimary).map((g) => g.dn.toLowerCase()).sort()
        ) !==
          JSON.stringify(
            (userPropsInitial.memberOfGroups ?? [])
              .filter((g) => !g.isPrimary)
              .map((g) => g.dn.toLowerCase())
              .sort()
          ) ||
        userPropsForm.accountExpiresNever !== (userPropsInitial.accountExpiresNever !== false) ||
        (!userPropsForm.accountExpiresNever &&
          userPropsForm.accountExpiresDate !== (userPropsInitial.accountExpiresDate ?? '')))
  );

  async function saveUserProperties(closeAfter: boolean) {
    if (!userPropsForm || !userPropsTargetDn || userPropsSaving) return;
    if (!userPropsForm.userLogonName.trim() || !userPropsForm.samAccountName.trim()) {
      setUserPropsError(
        t('User logon name is required.', 'O nome de logon do usuário é obrigatório.')
      );
      return;
    }
    if (!userPropsForm.accountExpiresNever && !userPropsForm.accountExpiresDate.trim()) {
      setUserPropsError(
        t('Select an account expiration date.', 'Informe a data de vencimento da conta.')
      );
      return;
    }
    setUserPropsSaving(true);
    setUserPropsError(null);
    try {
      const updated = await updateAdUser({
        dn: userPropsTargetDn,
        firstName: userPropsForm.firstName,
        initials: userPropsForm.initials,
        lastName: userPropsForm.lastName,
        displayName: userPropsForm.displayName,
        description: userPropsForm.description,
        office: userPropsForm.office,
        telephone: userPropsForm.telephone,
        email: userPropsForm.email,
        webPage: userPropsForm.webPage,
        userLogonName: userPropsForm.userLogonName.trim(),
        samAccountName: userPropsForm.samAccountName.trim(),
        mustChangePassword: userPropsForm.mustChangePassword,
        cannotChangePassword: userPropsForm.cannotChangePassword,
        passwordNeverExpires: userPropsForm.passwordNeverExpires,
        accountDisabled: userPropsForm.accountDisabled,
        unlockAccount: userPropsForm.unlockAccount,
        logonHours: userPropsForm.logonHours,
        profilePath: userPropsForm.profilePath.trim(),
        scriptPath: userPropsForm.scriptPath.trim(),
        homeDirectory: userPropsForm.homeDirectory.trim(),
        homeDrive:
          userPropsForm.homeFolderMode === 'connect' && userPropsForm.homeDirectory.trim()
            ? userPropsForm.homeDrive
            : '',
        memberOfDns: userPropsForm.memberOfGroups.filter((g) => !g.isPrimary).map((g) => g.dn),
        accountExpiresNever: userPropsForm.accountExpiresNever,
        accountExpiresDate: userPropsForm.accountExpiresNever ? '' : userPropsForm.accountExpiresDate,
      });
      applyUserDetailsToForm(updated);
      await loadNodeObjects(selectedNodeDn);
      if (closeAfter) {
        setUserPropsOpen(false);
      }
    } catch (err) {
      setUserPropsError(
        err instanceof Error
          ? err.message
          : t('Could not save user properties.', 'Não foi possível salvar as propriedades do usuário.')
      );
    } finally {
      setUserPropsSaving(false);
    }
  }

  function applyOuDetailsToForm(details: AdOuDetails) {
    setOuPropsInitial(details);
    setOuPropsTargetDn(details.dn);
    setOuPropsTitle(details.name);
    setOuPropsForm({
      name: details.name ?? '',
      description: details.description ?? '',
      isDomainControllers: Boolean(details.isDomainControllers),
    });
  }

  async function openOuPropertiesDialog(dn: string, fallbackName?: string) {
    setTreeContextMenu(null);
    setOuPropsOpen(true);
    setOuPropsTargetDn(dn);
    setOuPropsTitle(fallbackName || dn.split(',')[0].replace(/^OU=/i, ''));
    setOuPropsLoading(true);
    setOuPropsSaving(false);
    setOuPropsError(null);
    setOuPropsForm(null);
    try {
      const details = await fetchAdOuDetails(dn);
      applyOuDetailsToForm(details);
    } catch (err) {
      setOuPropsError(
        err instanceof Error
          ? err.message
          : t('Could not load OU properties.', 'Não foi possível carregar as propriedades da OU.')
      );
    } finally {
      setOuPropsLoading(false);
    }
  }

  const isOuPropsDirty = Boolean(
    ouPropsInitial &&
      ouPropsForm &&
      (ouPropsForm.name.trim() !== (ouPropsInitial.name ?? '').trim() ||
        ouPropsForm.description.trim() !== (ouPropsInitial.description ?? '').trim())
  );

  async function openGroupPickerDialog(mode: 'user' | 'groupMemberOf' | 'computerMemberOf' = 'user') {
    setGroupParentPickerMode(mode);
    setGroupPickerOpen(true);
    setGroupPickerSearch('');
    setGroupPickerSelectedDns([]);
    setGroupPickerError(null);
    setGroupPickerLoading(true);
    try {
      const groups = await fetchAdGroups();
      setAvailableGroups(groups);
    } catch (err) {
      setGroupPickerError(
        err instanceof Error
          ? err.message
          : t('Could not load domain groups.', 'Não foi possível carregar os grupos do domínio.')
      );
    } finally {
      setGroupPickerLoading(false);
    }
  }

  function applyGroupDetailsToForm(details: AdGroupDetails) {
    setGroupPropsInitial(details);
    setGroupPropsTargetDn(details.dn);
    setGroupPropsTitle(details.name || details.samAccountName);
    setGroupPropsForm({
      name: details.name ?? '',
      samAccountName: details.samAccountName ?? '',
      description: details.description ?? '',
      email: details.email ?? '',
      groupScope: details.groupScope,
      groupType: details.groupType,
      isSystemGroup: Boolean(details.isSystemGroup),
      members: Array.isArray(details.members) ? details.members : [],
      memberOfGroups: Array.isArray(details.memberOfGroups) ? details.memberOfGroups : [],
    });
    setSelectedGroupMemberDn('');
    setSelectedGroupMemberOfDn('');
  }

  async function openGroupPropertiesDialog(dn: string, fallbackName: string) {
    setGroupContextMenu(null);
    setGroupPropsOpen(true);
    setGroupPropsTab('general');
    setGroupPropsTargetDn(dn);
    setGroupPropsTitle(fallbackName);
    setGroupPropsLoading(true);
    setGroupPropsSaving(false);
    setGroupPropsError(null);
    setGroupPropsForm(null);
    try {
      const details = await fetchAdGroupDetails(dn);
      applyGroupDetailsToForm(details);
    } catch (err) {
      setGroupPropsError(
        err instanceof Error
          ? err.message
          : t('Could not load group properties.', 'Não foi possível carregar as propriedades do grupo.')
      );
    } finally {
      setGroupPropsLoading(false);
    }
  }

  const isGroupPropsDirty = Boolean(
    groupPropsInitial &&
      groupPropsForm &&
      (groupPropsForm.samAccountName.trim() !== (groupPropsInitial.samAccountName ?? '').trim() ||
        groupPropsForm.description.trim() !== (groupPropsInitial.description ?? '').trim() ||
        groupPropsForm.email.trim() !== (groupPropsInitial.email ?? '').trim() ||
        JSON.stringify(groupPropsForm.members.map((m) => m.dn.toLowerCase()).sort()) !==
          JSON.stringify((groupPropsInitial.members ?? []).map((m) => m.dn.toLowerCase()).sort()) ||
        JSON.stringify(groupPropsForm.memberOfGroups.map((g) => g.dn.toLowerCase()).sort()) !==
          JSON.stringify((groupPropsInitial.memberOfGroups ?? []).map((g) => g.dn.toLowerCase()).sort()))
  );

  async function saveGroupProperties(closeAfter: boolean) {
    if (!groupPropsForm || !groupPropsTargetDn || groupPropsSaving) return;
    if (!groupPropsForm.samAccountName.trim()) {
      setGroupPropsError(t('Group name is required.', 'O nome do grupo é obrigatório.'));
      return;
    }
    setGroupPropsSaving(true);
    setGroupPropsError(null);
    try {
      const updated = await updateAdGroup({
        dn: groupPropsTargetDn,
        samAccountName: groupPropsForm.samAccountName.trim(),
        description: groupPropsForm.description.trim(),
        email: groupPropsForm.email.trim(),
        memberDns: groupPropsForm.members.map((m) => m.dn),
        memberOfDns: groupPropsForm.memberOfGroups.map((g) => g.dn),
      });
      applyGroupDetailsToForm(updated);
      await loadNodeObjects(selectedNodeDn);
      if (closeAfter) {
        setGroupPropsOpen(false);
      }
    } catch (err) {
      setGroupPropsError(
        err instanceof Error
          ? err.message
          : t('Could not save group properties.', 'Não foi possível salvar as propriedades do grupo.')
      );
    } finally {
      setGroupPropsSaving(false);
    }
  }

  async function openMemberPickerDialog() {
    setMemberPickerOpen(true);
    setMemberPickerSearch('');
    setMemberPickerSelectedDns([]);
    setMemberPickerError(null);
    setMemberPickerLoading(true);
    try {
      const items = await fetchAdPrincipals();
      setAvailablePrincipals(items);
    } catch (err) {
      setMemberPickerError(
        err instanceof Error
          ? err.message
          : t('Could not load domain objects.', 'Não foi possível carregar os objetos do domínio.')
      );
    } finally {
      setMemberPickerLoading(false);
    }
  }

  async function saveOuProperties(closeAfter: boolean) {
    if (!ouPropsForm || !ouPropsTargetDn || ouPropsSaving) return;
    const trimmedName = ouPropsForm.name.trim();
    if (!trimmedName) {
      setOuPropsError(t('OU name is required.', 'Informe o nome da Unidade Organizacional.'));
      return;
    }
    setOuPropsSaving(true);
    setOuPropsError(null);
    try {
      const updated = await updateAdOu({
        dn: ouPropsTargetDn,
        name: trimmedName,
        description: ouPropsForm.description.trim(),
      });
      const oldDn = updated.oldDn || ouPropsTargetDn;
      const newDn = updated.newDn || updated.dn;
      applyOuDetailsToForm(updated);

      let nextSelectedNode = selectedNodeDn;
      if (oldDn.toLowerCase() !== newDn.toLowerCase()) {
        if (selectedNodeDn.toLowerCase() === oldDn.toLowerCase()) {
          nextSelectedNode = newDn;
          setSelectedNodeDn(newDn);
        } else if (selectedNodeDn.toLowerCase().endsWith(`,${oldDn.toLowerCase()}`)) {
          const prefix = selectedNodeDn.slice(0, selectedNodeDn.length - oldDn.length);
          nextSelectedNode = `${prefix}${newDn}`;
          setSelectedNodeDn(nextSelectedNode);
        }
        if (selectedObjectDn?.toLowerCase() === oldDn.toLowerCase()) {
          setSelectedObjectDn(newDn);
        }
      }

      await loadOverview();
      await loadNodeObjects(nextSelectedNode);
      if (closeAfter) {
        setOuPropsOpen(false);
      }
    } catch (err) {
      setOuPropsError(
        err instanceof Error
          ? err.message
          : t('Could not save OU properties.', 'Não foi possível salvar as propriedades da OU.')
      );
    } finally {
      setOuPropsSaving(false);
    }
  }

  function openResetPasswordDialog(dn: string, name: string) {
    setUserContextMenu(null);
    setResetPwdTarget({
      dn,
      name,
      isProtected: isResetPasswordProtected(dn, name),
    });
    setResetPwdValue('');
    setResetPwdConfirm('');
    setResetPwdMustChange(false);
    setResetPwdUnlock(false);
    setResetPwdError(null);
  }

  useEffect(() => {
    if (!logonHoursDragging) return;
    const stopDrag = () => setLogonHoursDragging(false);
    window.addEventListener('pointerup', stopDrag);
    window.addEventListener('pointercancel', stopDrag);
    return () => {
      window.removeEventListener('pointerup', stopDrag);
      window.removeEventListener('pointercancel', stopDrag);
    };
  }, [logonHoursDragging]);

  function openLogonHoursDialog() {
    if (!userPropsForm) return;
    setLogonHoursDraft([...userPropsForm.logonHours]);
    setLogonHoursSel({ startDay: 0, startHour: 0, endDay: 6, endHour: 23 });
    setLogonHoursMode('allow');
    setLogonHoursOpen(true);
  }

  function applyModeToLogonSelection(mode: 'allow' | 'deny', sel = logonHoursSel) {
    const minDay = Math.min(sel.startDay, sel.endDay);
    const maxDay = Math.max(sel.startDay, sel.endDay);
    const minHour = Math.min(sel.startHour, sel.endHour);
    const maxHour = Math.max(sel.startHour, sel.endHour);
    const allowVal = mode === 'allow';
    setLogonHoursDraft((prev) => {
      const next = [...prev];
      for (let d = minDay; d <= maxDay; d += 1) {
        for (let h = minHour; h <= maxHour; h += 1) {
          next[d * 24 + h] = allowVal;
        }
      }
      return next;
    });
  }

  function formatLogonHoursSelectionText(): string {
    const dayNames =
      t('lang', 'pt') === 'lang'
        ? ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']
        : ['domingo', 'segunda-feira', 'terça-feira', 'quarta-feira', 'quinta-feira', 'sexta-feira', 'sábado'];
    const minDay = Math.min(logonHoursSel.startDay, logonHoursSel.endDay);
    const maxDay = Math.max(logonHoursSel.startDay, logonHoursSel.endDay);
    const minHour = Math.min(logonHoursSel.startHour, logonHoursSel.endHour);
    const maxHour = Math.max(logonHoursSel.startHour, logonHoursSel.endHour);
    const startStr = `${String(minHour).padStart(2, '0')}:00`;
    const endHourDisplay = (maxHour + 1) % 24;
    const endStr = `${String(endHourDisplay).padStart(2, '0')}:00`;
    const dayLabel =
      minDay === maxDay
        ? dayNames[minDay]
        : t(
            `${dayNames[minDay]} to ${dayNames[maxDay]}`,
            `${dayNames[minDay]} a ${dayNames[maxDay]}`
          );
    return t(`${dayLabel} from ${startStr} to ${endStr}`, `${dayLabel} de ${startStr} para ${endStr}`);
  }

  async function handleConfirmResetPassword() {
    if (!resetPwdTarget || resetPwdSubmitting || resetPwdTarget.isProtected) return;
    if (!resetPwdValue) {
      setResetPwdError(null);
      setPasswordAlertMessage(t('Enter the new password.', 'Informe a nova senha.'));
      return;
    }
    if (resetPwdValue !== resetPwdConfirm) {
      setResetPwdError(null);
      setPasswordAlertMessage(
        t('The passwords you typed do not match.', 'As senhas digitadas não conferem.')
      );
      return;
    }
    setResetPwdSubmitting(true);
    setResetPwdError(null);
    setPasswordAlertMessage(null);
    try {
      await resetAdUserPassword({
        dn: resetPwdTarget.dn,
        newPassword: resetPwdValue,
        mustChangePassword: resetPwdMustChange,
        unlockAccount: resetPwdUnlock,
      });
      setResetPwdValue('');
      setResetPwdConfirm('');
      setResetPwdTarget(null);
      await loadNodeObjects(selectedNodeDn);
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : t('Could not reset user password.', 'Não foi possível redefinir a senha do usuário.');
      const lower = msg.toLowerCase();
      if (
        lower.includes('senha') ||
        lower.includes('password') ||
        lower.includes('0000052d') ||
        lower.includes('complexidade') ||
        lower.includes('check_password_restrictions')
      ) {
        setPasswordAlertMessage(msg);
      } else {
        setResetPwdError(msg);
      }
    } finally {
      setResetPwdSubmitting(false);
    }
  }

  async function handleToggleUserStatus(dn: string, nextEnabled: boolean) {
    setUserContextMenu(null);
    setError(null);
    try {
      await setAdUserStatus(dn, nextEnabled);
      await loadNodeObjects(selectedNodeDn);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : t('Could not update user account status.', 'Não foi possível alterar o status da conta.')
      );
    }
  }

  async function handleToggleComputerStatus(dn: string, nextEnabled: boolean) {
    setComputerContextMenu(null);
    setError(null);
    try {
      await setAdComputerStatus(dn, nextEnabled);
      await loadNodeObjects(selectedNodeDn);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : t('Could not update computer account status.', 'Não foi possível alterar o status da conta de computador.')
      );
    }
  }

  async function handleConfirmDisableComputer() {
    if (!disableComputerTarget || disableComputerSubmitting) return;
    setDisableComputerSubmitting(true);
    setDisableComputerError(null);
    try {
      await setAdComputerStatus(disableComputerTarget.dn, false);
      setDisableComputerTarget(null);
      await loadNodeObjects(selectedNodeDn);
    } catch (err) {
      setDisableComputerError(
        err instanceof Error
          ? err.message
          : t('Could not disable computer account.', 'Não foi possível desativar a conta de computador.')
      );
    } finally {
      setDisableComputerSubmitting(false);
    }
  }

  async function handleConfirmResetComputer() {
    if (!resetComputerTarget || resetComputerSubmitting) return;
    setResetComputerSubmitting(true);
    setResetComputerError(null);
    try {
      await resetAdComputerAccount(resetComputerTarget.dn);
      setResetComputerTarget(null);
      await loadNodeObjects(selectedNodeDn);
    } catch (err) {
      setResetComputerError(
        err instanceof Error
          ? err.message
          : t('Could not reset computer account.', 'Não foi possível redefinir a conta de computador.')
      );
    } finally {
      setResetComputerSubmitting(false);
    }
  }

  function applyComputerDetailsToForm(details: AdComputerDetails) {
    setComputerPropsInitial(details);
    setComputerPropsTargetDn(details.dn);
    setComputerPropsTitle(details.name || details.samAccountName);
    setComputerPropsForm({
      name: details.name ?? '',
      samAccountName: details.samAccountName ?? '',
      dnsHostName: details.dnsHostName ?? '',
      description: details.description ?? '',
      location: details.location ?? '',
      operatingSystem: details.operatingSystem ?? '',
      operatingSystemVersion: details.operatingSystemVersion ?? '',
      operatingSystemServicePack: details.operatingSystemServicePack ?? '',
      enabled: Boolean(details.enabled),
      isDomainController: Boolean(details.isDomainController),
      primaryGroupId: details.primaryGroupId ?? '515',
      memberOfGroups: Array.isArray(details.memberOf) ? details.memberOf : [],
      whenCreated: details.whenCreated ?? '',
      whenChanged: details.whenChanged ?? '',
    });
    setSelectedComputerMemberOfDn('');
  }

  async function openComputerPropertiesDialog(dn: string, fallbackName: string) {
    setComputerContextMenu(null);
    setComputerPropsOpen(true);
    setComputerPropsTab('general');
    setComputerPropsTargetDn(dn);
    setComputerPropsTitle(fallbackName);
    setComputerPropsLoading(true);
    setComputerPropsSaving(false);
    setComputerPropsError(null);
    setComputerPropsForm(null);
    try {
      const res = await fetchAdComputerDetails(dn);
      applyComputerDetailsToForm(res.computer);
    } catch (err) {
      setComputerPropsError(
        err instanceof Error
          ? err.message
          : t('Could not load computer properties.', 'Não foi possível carregar as propriedades do computador.')
      );
    } finally {
      setComputerPropsLoading(false);
    }
  }

  const isComputerPropsDirty = Boolean(
    computerPropsInitial &&
      computerPropsForm &&
      (computerPropsForm.description.trim() !== (computerPropsInitial.description ?? '').trim() ||
        computerPropsForm.location.trim() !== (computerPropsInitial.location ?? '').trim() ||
        JSON.stringify(computerPropsForm.memberOfGroups.map((g) => g.dn.toLowerCase()).sort()) !==
          JSON.stringify((computerPropsInitial.memberOf ?? []).map((g) => g.dn.toLowerCase()).sort()))
  );

  async function saveComputerProperties(closeAfter: boolean) {
    if (!computerPropsForm || computerPropsSaving) return;
    setComputerPropsSaving(true);
    setComputerPropsError(null);
    try {
      await updateAdComputer({
        dn: computerPropsTargetDn,
        description: computerPropsForm.description.trim(),
        location: computerPropsForm.location.trim(),
        ...(computerPropsForm.isDomainController
          ? {}
          : {
              memberOfDns: computerPropsForm.memberOfGroups
                .filter((g) => !g.isPrimary)
                .map((g) => g.dn),
            }),
      });
      await loadNodeObjects(selectedNodeDn);
      if (closeAfter) {
        setComputerPropsOpen(false);
      } else {
        const refreshed = await fetchAdComputerDetails(computerPropsTargetDn);
        applyComputerDetailsToForm(refreshed.computer);
      }
    } catch (err) {
      setComputerPropsError(
        err instanceof Error
          ? err.message
          : t('Could not save computer properties.', 'Não foi possível salvar as propriedades do computador.')
      );
    } finally {
      setComputerPropsSaving(false);
    }
  }

  function flattenMovableOus(
    list: AdContainerNode[],
    kind: 'computer' | 'user',
    depth = 0
  ): Array<{ dn: string; name: string; label: string; depth: number }> {
    const result: Array<{ dn: string; name: string; label: string; depth: number }> = [];
    for (const node of list) {
      if (isMovableTargetDn(node.dn, kind)) {
        result.push({
          dn: node.dn,
          name: node.name,
          label: formatDnBreadcrumb(node.dn),
          depth,
        });
      }
      if (node.children && node.children.length > 0) {
        result.push(...flattenMovableOus(node.children, kind, depth + 1));
      }
    }
    return result;
  }

  function requestMoveObject(
    dn: string,
    name: string,
    kind: 'computer' | 'user',
    targetOuDn: string
  ) {
    if (!isMovableTargetDn(targetOuDn, kind)) return;
    if (kind === 'user' && isProtectedAdUser(dn, name)) return;
    const currentParent = extractParentDn(dn);
    if (currentParent.toLowerCase() === targetOuDn.toLowerCase()) return;
    setMoveError(null);
    setMoveConfirmTarget({
      dn,
      name,
      kind,
      targetOuDn,
      targetOuLabel: formatDnBreadcrumb(targetOuDn),
    });
  }

  async function handleConfirmMoveObject() {
    if (!moveConfirmTarget || moveSubmitting) return;
    setMoveSubmitting(true);
    setMoveError(null);
    try {
      if (moveConfirmTarget.kind === 'user') {
        await moveAdUser(moveConfirmTarget.dn, moveConfirmTarget.targetOuDn);
      } else {
        await moveAdComputer(moveConfirmTarget.dn, moveConfirmTarget.targetOuDn);
      }
      const targetOuDn = moveConfirmTarget.targetOuDn;
      setMoveConfirmTarget(null);
      setMovePickerTarget(null);
      setSelectedObjectDn(null);
      setExpandedOus((prev) => ({ ...prev, [targetOuDn]: true }));
      await loadOverview();
      await loadNodeObjects(selectedNodeDn);
    } catch (err) {
      setMoveError(
        err instanceof Error
          ? err.message
          : t('Could not move object to the selected destination.', 'Não foi possível mover o objeto para o destino selecionado.')
      );
    } finally {
      setMoveSubmitting(false);
    }
  }

  useEffect(() => {
    if (!resizing) {
      return;
    }

    function handlePointerMove(event: PointerEvent) {
      setResizing((prev) => {
        if (!prev) {
          return null;
        }
        const next = prev.startWidth + (event.clientX - prev.startX);
        setTreeWidth(Math.min(400, Math.max(180, next)));
        return prev;
      });
    }

    function handlePointerUp() {
      setResizing(null);
    }

    window.addEventListener('pointermove', handlePointerMove);
    window.addEventListener('pointerup', handlePointerUp);
    window.addEventListener('pointercancel', handlePointerUp);
    return () => {
      window.removeEventListener('pointermove', handlePointerMove);
      window.removeEventListener('pointerup', handlePointerUp);
      window.removeEventListener('pointercancel', handlePointerUp);
    };
  }, [resizing !== null]);

  const filteredObjects = useMemo(() => {
    if (objectsOwnerDn.trim().toLowerCase() !== selectedNodeDn.trim().toLowerCase()) {
      return [];
    }
    const isUsersContainer = selectedNodeDn.trim().toUpperCase().startsWith('CN=USERS,');
    const systemAccounts = new Set([
      'administrator',
      'guest',
      'krbtgt',
      'domain admins',
      'domain users',
      'domain guests',
      'domain computers',
      'domain controllers',
      'enterprise admins',
      'enterprise read-only domain controllers',
      'schema admins',
      'group policy creator owners',
      'read-only domain controllers',
      'allowed rodc password replication group',
      'denied rodc password replication group',
      'cert publishers',
      'ras and ias servers',
      'dnsadmins',
      'dnsupdateproxy',
      'cloneable domain controllers',
      'protected users',
      'key admins',
      'enterprise key admins',
    ]);
    const baseList =
      hideSystemUsersAndGroups && isUsersContainer
        ? objects.filter((obj) => {
            if (obj.type !== 'Usuário' && obj.type !== 'Grupo de Segurança') return true;
            const lowerName = obj.name.trim().toLowerCase();
            if (systemAccounts.has(lowerName) || lowerName.startsWith('dns-')) {
              return false;
            }
            return true;
          })
        : objects;

    const q = searchQuery.trim().toLowerCase();
    if (!q) {
      return baseList;
    }
    return baseList.filter(
      (obj) =>
        obj.name.toLowerCase().includes(q) ||
        obj.type.toLowerCase().includes(q) ||
        obj.description.toLowerCase().includes(q)
    );
  }, [objects, searchQuery, hideSystemUsersAndGroups, selectedNodeDn]);

  const selectedObject = objects.find((item) => item.dn === selectedObjectDn) ?? null;

  return (
    <div className={styles.root}>
      {/* Barra de menus clássica estilo MMC */}
      <div className={styles.menuBar}>
        <Menu>
          <MenuTrigger disableButtonEnhancement>
            <Button appearance="subtle" className={styles.menuBarBtn}>
              {t('File', 'Arquivo')}
            </Button>
          </MenuTrigger>
          <MenuPopover className="opn-mmc-menu-popover">
            <MenuList>
              <MenuItem onClick={() => void loadOverview()}>
                {t('Refresh console', 'Atualizar console')}
              </MenuItem>
            </MenuList>
          </MenuPopover>
        </Menu>

        <Menu>
          <MenuTrigger disableButtonEnhancement>
            <Button appearance="subtle" className={styles.menuBarBtn}>
              {t('Action', 'Ação')}
            </Button>
          </MenuTrigger>
          <MenuPopover className="opn-mmc-menu-popover">
            <MenuList>
              <MenuItem
                icon={<PersonAdd20Regular />}
                onClick={() => openCreateUserDialog()}
              >
                {t('New User', 'Novo Usuário')}
              </MenuItem>
              <MenuItem
                icon={<PeopleAdd20Regular />}
                onClick={() => openCreateGroupDialog()}
              >
                {t('New Group', 'Novo Grupo')}
              </MenuItem>
              <MenuItem
                icon={<FolderAdd20Regular />}
                onClick={() => setCreateDialog('ou')}
              >
                {t('New Organizational Unit (OU)', 'Nova Unidade Organizacional (OU)')}
              </MenuItem>
              <MenuItem
                icon={
                  <span style={{ display: 'inline-block', width: '16px', textAlign: 'center' }}>
                    {showProtectionOption ? '✓' : ''}
                  </span>
                }
                onClick={() => setShowProtectionOption((prev) => !prev)}
              >
                {t('Enable/Disable OU Protection', 'Habilitar/Desabilitar Proteção de OUs')}
              </MenuItem>
            </MenuList>
          </MenuPopover>
        </Menu>

        <Menu>
          <MenuTrigger disableButtonEnhancement>
            <Button appearance="subtle" className={styles.menuBarBtn}>
              {t('View', 'Exibir')}
            </Button>
          </MenuTrigger>
          <MenuPopover className="opn-mmc-menu-popover">
            <MenuList>
              <MenuItem onClick={() => setSearchOpen((prev) => !prev)}>
                {t('Find...', 'Localizar...')}
              </MenuItem>
              <MenuItem
                icon={
                  <span
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      width: '16px',
                      fontWeight: 700,
                      fontSize: '13px',
                      color: '#111827',
                    }}
                  >
                    {hideSystemUsersAndGroups ? '✓' : ''}
                  </span>
                }
                onClick={() => {
                  const next = !hideSystemUsersAndGroups;
                  setHideSystemUsersAndGroups(next);
                  try {
                    window.localStorage.setItem('opnserver.ad.hideSystemUsersAndGroups', String(next));
                  } catch {
                    // ignore storage errors
                  }
                  void saveAdViewPreferences(next).catch(() => {
                    // fallback local já salvo
                  });
                }}
              >
                {t('Hide System Users and Groups', 'Ocultar Usuários e Grupos do sistema')}
              </MenuItem>
            </MenuList>
          </MenuPopover>
        </Menu>
        <Button appearance="subtle" className={styles.menuBarBtn}>
          {t('Help', 'Ajuda')}
        </Button>
      </div>

      {/* Barra de ferramentas estilo MMC (Usuários e Computadores do AD) */}
      <div className={styles.toolbar}>
        <Button
          size="small"
          appearance="subtle"
          className={styles.toolbarBtn}
          icon={<ArrowLeft20Regular />}
          aria-label={t('Back', 'Voltar')}
          onClick={() => setSelectedNodeDn('CN=Users')}
        />
        <Button
          size="small"
          appearance="subtle"
          className={styles.toolbarBtn}
          icon={<ArrowRight20Regular />}
          aria-label={t('Forward', 'Avançar')}
          disabled
        />
        <Button
          size="small"
          appearance="subtle"
          className={styles.toolbarBtn}
          icon={<ArrowUp20Regular />}
          aria-label={t('Up one level', 'Um nível acima')}
          onClick={() => setSelectedNodeDn('domain-root')}
        />
        <Button
          size="small"
          appearance="subtle"
          className={styles.toolbarBtn}
          icon={<PanelLeft20Regular style={{ color: '#2563EB' }} />}
          title={t('Show/Hide console tree', 'Mostrar/Ocultar árvore do console')}
          aria-label={t('Show/Hide tree', 'Mostrar/Ocultar árvore')}
          onClick={() => setTreeVisible((prev) => !prev)}
        />

        <Divider vertical style={{ height: '18px', margin: '0 3px' }} />

        <Button
          size="small"
          appearance="subtle"
          className={styles.toolbarBtn}
          icon={<Delete20Regular style={{ color: '#DC2626' }} />}
          title={t('Delete selected object', 'Excluir objeto selecionado')}
          aria-label={t('Delete', 'Excluir')}
          disabled={
            !(
              (selectedObject &&
                (selectedObject.type === 'Computador' ||
                  selectedObject.type === 'Usuário' ||
                  selectedObject.type === 'Grupo de Segurança' ||
                  (selectedObject.type === 'Unidade Organizacional' && isDeletableOuDn(selectedObject.dn)))) ||
              (!selectedObject && isDeletableOuDn(selectedNodeDn))
            )
          }
          onClick={() => {
            if (selectedObject?.type === 'Computador') {
              setDeleteComputerError(null);
              setDeleteComputerTarget({
                dn: selectedObject.dn,
                name: selectedObject.name,
                isDomainController: selectedObject.dn.toLowerCase().includes(',ou=domain controllers,'),
              });
              return;
            }
            if (selectedObject?.type === 'Usuário') {
              setDeleteUserError(null);
              setDeleteUserTarget({
                dn: selectedObject.dn,
                name: selectedObject.name,
                isProtectedAccount: isProtectedAdUser(selectedObject.dn, selectedObject.name),
              });
              return;
            }
            if (selectedObject?.type === 'Grupo de Segurança') {
              setDeleteGroupError(null);
              setDeleteGroupTarget({
                dn: selectedObject.dn,
                name: selectedObject.name,
                isProtectedGroup: isProtectedAdGroup(selectedObject.dn, selectedObject.name),
              });
              return;
            }
            const target =
              selectedObjectDn && isDeletableOuDn(selectedObjectDn)
                ? selectedObjectDn
                : selectedNodeDn;
            openDeleteOuDialog(target);
          }}
        />
        <Button
          size="small"
          appearance="subtle"
          className={styles.toolbarBtn}
          icon={<Document20Regular style={{ color: '#2563EB' }} />}
          title={t('Properties', 'Propriedades')}
          aria-label={t('Properties', 'Propriedades')}
          disabled={
            !(
              selectedObject?.type === 'Computador' ||
              selectedObject?.type === 'Usuário' ||
              selectedObject?.type === 'Grupo de Segurança' ||
              selectedObject?.type === 'Unidade Organizacional' ||
              (!selectedObject && isDeletableOuDn(selectedNodeDn))
            )
          }
          onClick={() => {
            if (selectedObject?.type === 'Computador') {
              void openComputerPropertiesDialog(selectedObject.dn, selectedObject.name);
              return;
            }
            if (selectedObject?.type === 'Usuário') {
              void openUserPropertiesDialog(selectedObject.dn, selectedObject.name);
              return;
            }
            if (selectedObject?.type === 'Grupo de Segurança') {
              void openGroupPropertiesDialog(selectedObject.dn, selectedObject.name);
              return;
            }
            if (selectedObject?.type === 'Unidade Organizacional') {
              void openOuPropertiesDialog(selectedObject.dn, selectedObject.name);
              return;
            }
            if (isDeletableOuDn(selectedNodeDn)) {
              void openOuPropertiesDialog(selectedNodeDn);
            }
          }}
        />
        <Button
          size="small"
          appearance="subtle"
          className={styles.toolbarBtn}
          icon={
            loading ? (
              <Spinner size="tiny" />
            ) : (
              <ArrowClockwise20Regular style={{ color: '#16A34A' }} />
            )
          }
          title={t('Refresh', 'Atualizar')}
          aria-label={t('Refresh', 'Atualizar')}
          onClick={() => void loadNodeObjects(selectedNodeDn)}
        />

        <Divider vertical style={{ height: '18px', margin: '0 3px' }} />

        <Button
          size="small"
          appearance="subtle"
          className={styles.toolbarBtn}
          icon={<QuestionCircle20Regular style={{ color: '#2563EB' }} />}
          title={t('Help', 'Ajuda')}
          aria-label={t('Help', 'Ajuda')}
        />
        <Button
          size="small"
          appearance="subtle"
          className={styles.toolbarBtn}
          icon={<PersonAdd20Regular style={{ color: '#0078D4' }} />}
          title={t('Create a new user in the current container', 'Criar novo usuário no domínio')}
          aria-label={t('New User', 'Novo Usuário')}
          onClick={() => openCreateUserDialog()}
        />
        <Button
          size="small"
          appearance="subtle"
          className={styles.toolbarBtn}
          icon={<PeopleAdd20Regular style={{ color: '#15803D' }} />}
          title={t('Create a new group in the current container', 'Criar novo grupo')}
          aria-label={t('New Group', 'Novo Grupo')}
          onClick={() => openCreateGroupDialog()}
        />
        <Button
          size="small"
          appearance="subtle"
          className={styles.toolbarBtn}
          icon={<FolderAdd20Regular style={{ color: isOuCreatableDn(selectedNodeDn) ? '#CA8A04' : '#9CA3AF' }} />}
          title={
            isOuCreatableDn(selectedNodeDn)
              ? t('Create a new Organizational Unit', 'Criar nova Unidade Organizacional')
              : t(
                  'OUs can only be created at the forest root or inside another OU',
                  'OUs só podem ser criadas na raiz da floresta ou dentro de outra OU'
                )
          }
          aria-label={t('New OU', 'Nova OU')}
          disabled={!isOuCreatableDn(selectedNodeDn)}
          onClick={() => openCreateOuDialog(selectedNodeDn)}
        />
        <Button
          size="small"
          appearance="subtle"
          className={styles.toolbarBtn}
          icon={<Filter20Regular style={{ color: '#4B5563' }} />}
          title={t('Filter objects', 'Filtrar objetos')}
          aria-label={t('Filter', 'Filtrar')}
          onClick={() => setSearchOpen((prev) => !prev)}
        />
        <Button
          size="small"
          appearance="subtle"
          className={styles.toolbarBtn}
          icon={<Search20Regular style={{ color: '#2563EB' }} />}
          title={t('Find objects in Active Directory', 'Localizar objetos no Active Directory')}
          aria-label={t('Find', 'Localizar')}
          onClick={() => setSearchOpen(true)}
        />
        <Button
          size="small"
          appearance="subtle"
          className={styles.toolbarBtn}
          icon={<KeyReset20Regular style={{ color: '#B45309' }} />}
          title={t('Reset password', 'Redefinir senha')}
          aria-label={t('Reset password', 'Redefinir senha')}
          disabled={!selectedObject || selectedObject.type !== 'Usuário'}
          onClick={() => {
            if (selectedObject?.type === 'Usuário') {
              openResetPasswordDialog(selectedObject.dn, selectedObject.name);
            }
          }}
        />
      </div>

      {/* Painel dividido: árvore à esquerda e objetos à direita */}
      <div className={styles.body}>
        {treeVisible && (
          <>
            <aside className={styles.treePane} style={{ width: `${treeWidth}px` }}>
              <div className={styles.treeRow}>
                <MmcRootIcon />
                <span>{t('Active Directory Users and Computers', 'Usuários e Computadores do Active Directory')}</span>
              </div>

              <button
                type="button"
                className={`${styles.treeRow} ${styles.treeChildRow} ${
                  selectedNodeDn === 'savestates' ? styles.treeRowSelected : ''
                }`}
                onClick={() => {
                  setSavestatesExpanded((prev) => !prev);
                  setSelectedNodeDn('savestates');
                }}
              >
                {savestatesExpanded ? (
                  <ChevronDown16Regular style={{ color: '#6B7280', flexShrink: 0 }} />
                ) : (
                  <ChevronRight16Regular style={{ color: '#6B7280', flexShrink: 0 }} />
                )}
                <MmcSavedQueriesIcon />
                <span>{t('Saved Queries', 'Consultas salvas')}</span>
              </button>

              {domainName && (
                <button
                  type="button"
                  className={`${styles.treeRow} ${styles.treeChildRow} ${
                    selectedNodeDn === 'domain-root' ? styles.treeRowSelected : ''
                  }`}
                  onClick={() => {
                    setDomainExpanded((prev) => !prev);
                    setSelectedNodeDn('domain-root');
                  }}
                  onContextMenu={(event) => {
                    event.preventDefault();
                    event.stopPropagation();
                    setSelectedNodeDn('domain-root');
                    setTreeContextMenu({
                      x: event.clientX,
                      y: event.clientY,
                      dn: 'domain-root',
                      label: domainName,
                    });
                  }}
                >
                  {domainExpanded ? (
                    <ChevronDown16Regular style={{ color: '#6B7280', flexShrink: 0 }} />
                  ) : (
                    <ChevronRight16Regular style={{ color: '#6B7280', flexShrink: 0 }} />
                  )}
                  <MmcDomainIcon />
                  <span>{domainName}</span>
                </button>
              )}

              {domainExpanded &&
                (() => {
                  const renderContainerNode = (node: AdContainerNode, depth: number) => {
                    const isOu = node.kind === 'dc' || node.dn.toUpperCase().startsWith('OU=');
                    const canDropHere = Boolean(draggedItem) && isMovableTargetDn(node.dn, draggedItem!.kind);
                    const isDropHovered = canDropHere && dropTargetOuDn === node.dn;
                    const hasChildren = Boolean(node.children && node.children.length > 0);
                    const isExpanded = Boolean(expandedOus[node.dn]);
                    return (
                      <div key={node.dn}>
                        <button
                          type="button"
                          className={`${styles.treeRow} ${
                            selectedNodeDn === node.dn ? styles.treeRowSelected : ''
                          }`}
                          style={{
                            paddingLeft: `${36 + depth * 16}px`,
                            ...(isDropHovered
                              ? {
                                  backgroundColor: '#DBEAFE',
                                  outline: '1px dashed #2563EB',
                                }
                              : {}),
                          }}
                          onClick={() => {
                            setSelectedNodeDn(node.dn);
                            if (hasChildren) {
                              setExpandedOus((prev) => ({
                                ...prev,
                                [node.dn]: !prev[node.dn],
                              }));
                            }
                          }}
                          onDragOver={(event) => {
                            if (!canDropHere) return;
                            event.preventDefault();
                            event.dataTransfer.dropEffect = 'move';
                            if (dropTargetOuDn !== node.dn) {
                              setDropTargetOuDn(node.dn);
                            }
                          }}
                          onDragLeave={() => {
                            if (dropTargetOuDn === node.dn) {
                              setDropTargetOuDn(null);
                            }
                          }}
                          onDrop={(event) => {
                            if (!canDropHere || !draggedItem) return;
                            event.preventDefault();
                            event.stopPropagation();
                            setDropTargetOuDn(null);
                            const item = draggedItem;
                            setDraggedItem(null);
                            requestMoveObject(item.dn, item.name, item.kind, node.dn);
                          }}
                          onContextMenu={(event) => {
                            const canCtx = isOu || node.dn.toUpperCase().startsWith('CN=USERS,');
                            if (!canCtx) return;
                            event.preventDefault();
                            event.stopPropagation();
                            setSelectedNodeDn(node.dn);
                            setTreeContextMenu({
                              x: event.clientX,
                              y: event.clientY,
                              dn: node.dn,
                              label: formatDnBreadcrumb(node.dn),
                            });
                          }}
                        >
                          {hasChildren ? (
                            isExpanded ? (
                              <ChevronDown16Regular style={{ color: '#6B7280', flexShrink: 0 }} />
                            ) : (
                              <ChevronRight16Regular style={{ color: '#6B7280', flexShrink: 0 }} />
                            )
                          ) : (
                            <span style={{ width: '16px', flexShrink: 0 }} />
                          )}
                          <MmcFolderIcon isOu={isOu} />
                          <span>{node.name}</span>
                        </button>
                        {hasChildren &&
                          isExpanded &&
                          node.children!.map((child) => renderContainerNode(child, depth + 1))}
                      </div>
                    );
                  };
                  return containers.map((node) => renderContainerNode(node, 0));
                })()}
            </aside>

            <div
              role="separator"
              aria-orientation="vertical"
              className={styles.resizeHandle}
              onPointerDown={(event) => {
                event.preventDefault();
                setResizing({ startX: event.clientX, startWidth: treeWidth });
              }}
            />
          </>
        )}

        <main
          className={styles.listPane}
          onContextMenu={(event) => {
            if (!isOuCreatableDn(selectedNodeDn) && !isUserCreatableDn(selectedNodeDn)) return;
            event.preventDefault();
            event.stopPropagation();
            setComputerContextMenu(null);
            setUserContextMenu(null);
            setTreeContextMenu({
              x: event.clientX,
              y: event.clientY,
              dn: selectedNodeDn,
              label: formatDnBreadcrumb(selectedNodeDn),
            });
          }}
        >
          {searchOpen && (
            <div className={styles.filterBar}>
              <Input
                size="small"
                style={{ width: '280px' }}
                contentBefore={<Search20Regular />}
                placeholder={t(
                  'Filter by name, type, or description...',
                  'Filtrar por nome, tipo ou descrição...'
                )}
                value={searchQuery}
                onChange={(_, data) => setSearchQuery(data.value)}
              />
              <Button
                size="small"
                appearance="subtle"
                onClick={() => {
                  setSearchQuery('');
                  setSearchOpen(false);
                }}
              >
                {t('Close filter', 'Fechar filtro')}
              </Button>
            </div>
          )}

          {error && (
            <MessageBar intent="warning" style={{ margin: '8px' }}>
              <MessageBarBody>{error}</MessageBarBody>
            </MessageBar>
          )}

          <div className={styles.tableWrap}>
            <table className={styles.mmcTable}>
              <thead>
                <tr>
                  <th className={styles.mmcTh} style={{ width: '32%' }}>
                    {t('Name', 'Nome')}
                  </th>
                  <th className={styles.mmcTh} style={{ width: '24%' }}>
                    {t('Type', 'Tipo')}
                  </th>
                  <th className={styles.mmcTh} style={{ width: '44%' }}>
                    {t('Description', 'Descrição')}
                  </th>
                </tr>
              </thead>
              <tbody>
                {filteredObjects.map((obj) => {
                  const isComputer = obj.type === 'Computador';
                  const isMovableUser = obj.type === 'Usuário' && !isProtectedAdUser(obj.dn, obj.name);
                  const isDraggableRow = isComputer || isMovableUser;
                  const isRowDropOu =
                    Boolean(draggedItem) &&
                    (obj.type === 'Unidade Organizacional' || obj.type === 'Contêiner') &&
                    isMovableTargetDn(obj.dn, draggedItem!.kind);
                  const isRowDropHovered = isRowDropOu && dropTargetOuDn === obj.dn;
                  return (
                  <tr
                    key={obj.dn}
                    draggable={isDraggableRow}
                    onDragStart={(event) => {
                      if (!isDraggableRow) return;
                      setDraggedItem({
                        dn: obj.dn,
                        name: obj.name,
                        kind: isComputer ? 'computer' : 'user',
                      });
                      event.dataTransfer.effectAllowed = 'move';
                      event.dataTransfer.setData('text/plain', obj.dn);
                    }}
                    onDragEnd={() => {
                      setDraggedItem(null);
                      setDropTargetOuDn(null);
                    }}
                    onDragOver={(event) => {
                      if (!isRowDropOu) return;
                      event.preventDefault();
                      event.dataTransfer.dropEffect = 'move';
                      if (dropTargetOuDn !== obj.dn) {
                        setDropTargetOuDn(obj.dn);
                      }
                    }}
                    onDragLeave={() => {
                      if (dropTargetOuDn === obj.dn) {
                        setDropTargetOuDn(null);
                      }
                    }}
                    onDrop={(event) => {
                      if (!isRowDropOu || !draggedItem) return;
                      event.preventDefault();
                      event.stopPropagation();
                      setDropTargetOuDn(null);
                      const item = draggedItem;
                      setDraggedItem(null);
                      requestMoveObject(item.dn, item.name, item.kind, obj.dn);
                    }}
                    onClick={() => setSelectedObjectDn(obj.dn)}
                    onContextMenu={(event) => {
                      if (obj.type === 'Usuário') {
                        event.preventDefault();
                        event.stopPropagation();
                        setSelectedObjectDn(obj.dn);
                        setTreeContextMenu(null);
                        setComputerContextMenu(null);
                        setUserContextMenu({
                          x: event.clientX,
                          y: event.clientY,
                          dn: obj.dn,
                          name: obj.name,
                          enabled: obj.enabled,
                        });
                        return;
                      }
                      if (obj.type === 'Computador') {
                        event.preventDefault();
                        event.stopPropagation();
                        setSelectedObjectDn(obj.dn);
                        setTreeContextMenu(null);
                        setUserContextMenu(null);
                        setComputerContextMenu({
                          x: event.clientX,
                          y: event.clientY,
                          dn: obj.dn,
                          name: obj.name,
                          enabled: obj.enabled,
                        });
                        return;
                      }
                      if (obj.type === 'Grupo de Segurança') {
                        event.preventDefault();
                        event.stopPropagation();
                        setSelectedObjectDn(obj.dn);
                        setTreeContextMenu(null);
                        setUserContextMenu(null);
                        setComputerContextMenu(null);
                        setGroupContextMenu({
                          x: event.clientX,
                          y: event.clientY,
                          dn: obj.dn,
                          name: obj.name,
                        });
                        return;
                      }
                      if (obj.type !== 'Unidade Organizacional') return;
                      event.preventDefault();
                      event.stopPropagation();
                      setSelectedObjectDn(obj.dn);
                      setComputerContextMenu(null);
                      setUserContextMenu(null);
                      setTreeContextMenu({
                        x: event.clientX,
                        y: event.clientY,
                        dn: obj.dn,
                        label: formatDnBreadcrumb(obj.dn),
                      });
                    }}
                    onDoubleClick={() => {
                      if (obj.type === 'Computador') {
                        void openComputerPropertiesDialog(obj.dn, obj.name);
                        return;
                      }
                      if (obj.type === 'Usuário') {
                        void openUserPropertiesDialog(obj.dn, obj.name);
                        return;
                      }
                      if (obj.type === 'Grupo de Segurança') {
                        void openGroupPropertiesDialog(obj.dn, obj.name);
                        return;
                      }
                      if (obj.type === 'Unidade Organizacional' || obj.type === 'Contêiner') {
                        if (selectedNodeDn !== 'domain-root') {
                          setExpandedOus((prev) => ({ ...prev, [selectedNodeDn]: true }));
                        } else {
                          setDomainExpanded(true);
                        }
                        setSelectedNodeDn(obj.dn);
                      }
                    }}
                    className={`${styles.mmcTr} ${
                      selectedObjectDn === obj.dn ? styles.mmcTrSelected : ''
                    }`}
                    style={{
                      cursor: isDraggableRow ? 'grab' : 'default',
                      ...(isRowDropHovered
                        ? {
                            backgroundColor: '#DBEAFE',
                            outline: '1px dashed #2563EB',
                          }
                        : {}),
                    }}
                  >
                    <td className={styles.mmcTd}>
                      <span
                        style={{
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: '6px',
                        }}
                      >
                        {renderAdObjectIcon(obj.type)}
                        <span style={obj.enabled === false ? { color: '#6B7280' } : undefined}>
                          {obj.name}
                          {obj.enabled === false ? ` (${t('Disabled', 'Desativado')})` : ''}
                        </span>
                      </span>
                    </td>
                    <td className={styles.mmcTd}>
                      {obj.type === 'Usuário'
                        ? t('User', 'Usuário')
                        : obj.type === 'Grupo de Segurança'
                          ? t('Security Group', 'Grupo de Segurança')
                          : obj.type === 'Computador'
                            ? t('Computer', 'Computador')
                            : obj.type === 'Unidade Organizacional'
                              ? t('Organizational Unit', 'Unidade Organizacional')
                              : obj.type}
                    </td>
                    <td className={styles.mmcTd}>{obj.description || ''}</td>
                  </tr>
                  );
                })}
                {filteredObjects.length === 0 && (
                  <tr>
                    <td
                      colSpan={3}
                      style={{
                        padding: '10px 12px',
                        color: '#6B7280',
                        fontSize: '12px',
                      }}
                    >
                      {loading ||
                      objectsOwnerDn.trim().toLowerCase() !== selectedNodeDn.trim().toLowerCase()
                        ? t('Loading...', 'Carregando...')
                        : selectedNodeDn === 'savestates'
                          ? t(
                              'No saved queries configured.',
                              'Nenhuma consulta salva configurada.'
                            )
                          : t(
                              'No objects displayed in this container. Real users, groups, computers, and OUs will appear after connecting to Samba 4 AD DC.',
                              'Nenhum objeto exibido neste contêiner. Os usuários, grupos, computadores e OUs reais aparecerão após conectar ao Samba 4 AD DC.'
                            )}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </main>
      </div>

      <div className={styles.statusBar}>
        <Text size={100}>
          {filteredObjects.length}{' '}
          {filteredObjects.length === 1
            ? t('object', 'objeto')
            : t('objects', 'objetos')}
        </Text>
        <Text size={100}>Samba 4 AD DC • {selectedNodeDn}</Text>
      </div>

      {treeContextMenu && (() => {
        const ctxNode = findNodeInTree(containers, treeContextMenu.dn);
        const ctxListObj = objects.find((o) => o.dn.toLowerCase() === treeContextMenu.dn.toLowerCase());
        const isOuNode = isDeletableOuDn(treeContextMenu.dn);
        const isProtected = Boolean(ctxNode?.protected ?? ctxListObj?.protected);
        return (
          <div
            ref={treeMenuRef}
            onClick={(event) => event.stopPropagation()}
            style={{
              position: 'fixed',
              left: `${treeContextMenu.x}px`,
              top: `${treeContextMenu.y}px`,
              minWidth: '220px',
              backgroundColor: '#FFFFFF',
              border: '1px solid #D1D5DB',
              borderRadius: '2px',
              boxShadow: '0 4px 12px rgba(0, 0, 0, 0.12)',
              padding: '4px 0',
              zIndex: 2500,
              display: 'flex',
              flexDirection: 'column',
            }}
          >
            {isOuCreatableDn(treeContextMenu.dn) && (
              <button
                type="button"
                className={styles.contextMenuItem}
                onClick={() => openCreateOuDialog(treeContextMenu.dn, treeContextMenu.label)}
              >
                {t('New Organizational Unit...', 'Nova Unidade Organizacional...')}
              </button>
            )}
            {isUserCreatableDn(treeContextMenu.dn) && (
              <>
                <button
                  type="button"
                  className={styles.contextMenuItem}
                  onClick={() => openCreateUserDialog(treeContextMenu.dn)}
                >
                  {t('New User...', 'Novo Usuário...')}
                </button>
                <button
                  type="button"
                  className={styles.contextMenuItem}
                  onClick={() => openCreateGroupDialog(treeContextMenu.dn)}
                >
                  {t('New Group...', 'Novo Grupo...')}
                </button>
              </>
            )}

            {isOuNode && (
              <>
                <div style={{ height: '1px', backgroundColor: '#E5E7EB', margin: '3px 0' }} />
                {showProtectionOption && (
                <button
                  type="button"
                  className={styles.contextMenuItem}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: '12px',
                  }}
                  disabled={treeContextMenu.dn.toLowerCase().startsWith('ou=domain controllers,')}
                  title={
                    isProtected
                      ? t('Click to unprotect this OU', 'Clique para remover a proteção desta OU')
                      : t('Click to protect this OU', 'Clique para proteger esta OU')
                  }
                  onClick={() => void handleToggleOuProtection(treeContextMenu.dn, !isProtected)}
                >
                  <span>{t('Protect from accidental deletion', 'Proteger contra exclusão acidental')}</span>
                  <span style={{ width: '14px', textAlign: 'center', color: '#111827' }}>
                    {isProtected ? '✓' : ''}
                  </span>
                </button>
                )}
                <button
                  type="button"
                  className={styles.contextMenuItem}
                  onClick={() => openDeleteOuDialog(treeContextMenu.dn)}
                >
                  {t('Delete Organizational Unit...', 'Excluir Unidade Organizacional...')}
                </button>
                <div style={{ height: '1px', backgroundColor: '#E5E7EB', margin: '3px 0' }} />
                <button
                  type="button"
                  className={styles.contextMenuItem}
                  onClick={() => void openOuPropertiesDialog(treeContextMenu.dn)}
                >
                  {t('Properties', 'Propriedades')}
                </button>
              </>
            )}
          </div>
        );
      })()}

      {groupContextMenu && (
        <div
          ref={treeMenuRef}
          onClick={(event) => event.stopPropagation()}
          style={{
            position: 'fixed',
            left: `${groupContextMenu.x}px`,
            top: `${groupContextMenu.y}px`,
            minWidth: '175px',
            backgroundColor: '#FFFFFF',
            border: '1px solid #9CA3AF',
            borderRadius: '2px',
            padding: '4px 0',
            zIndex: 2500,
            display: 'flex',
            flexDirection: 'column',
          }}
        >
          <button
            type="button"
            className={styles.contextMenuItem}
            onClick={() => {
              const target = groupContextMenu;
              setGroupContextMenu(null);
              setDeleteGroupError(null);
              setDeleteGroupTarget({
                dn: target.dn,
                name: target.name,
                isProtectedGroup: isProtectedAdGroup(target.dn, target.name),
              });
            }}
          >
            {t('Delete Group...', 'Excluir Grupo...')}
          </button>
          <div style={{ height: '1px', backgroundColor: '#E5E7EB', margin: '3px 0' }} />
          <button
            type="button"
            className={styles.contextMenuItem}
            onClick={() => {
              const target = groupContextMenu;
              setGroupContextMenu(null);
              void openGroupPropertiesDialog(target.dn, target.name);
            }}
          >
            {t('Properties', 'Propriedades')}
          </button>
        </div>
      )}

      {computerContextMenu && (
        <div
          ref={treeMenuRef}
          onClick={(event) => event.stopPropagation()}
          style={{
            position: 'fixed',
            left: `${computerContextMenu.x}px`,
            top: `${computerContextMenu.y}px`,
            minWidth: '210px',
            backgroundColor: '#FFFFFF',
            border: '1px solid #9CA3AF',
            borderRadius: '2px',
            padding: '4px 0',
            zIndex: 2500,
            display: 'flex',
            flexDirection: 'column',
          }}
        >
          {(() => {
            const nextEnabled = computerContextMenu.enabled === false;
            const isDc = computerContextMenu.dn.toLowerCase().includes(',ou=domain controllers,');
            return (
              <>
                <button
                  type="button"
                  className={styles.contextMenuItem}
                  disabled={isDc}
                  onClick={() => {
                    if (nextEnabled) {
                      void handleToggleComputerStatus(computerContextMenu.dn, true);
                      return;
                    }
                    const target = computerContextMenu;
                    setComputerContextMenu(null);
                    setDisableComputerError(null);
                    setDisableComputerTarget({
                      dn: target.dn,
                      name: target.name,
                      isDomainController: isDc,
                    });
                  }}
                >
                  {nextEnabled
                    ? t('Enable Account', 'Ativar Conta')
                    : t('Disable Account', 'Desativar Conta')}
                </button>
                <button
                  type="button"
                  className={styles.contextMenuItem}
                  disabled={isDc}
                  onClick={() => {
                    const target = computerContextMenu;
                    setComputerContextMenu(null);
                    setResetComputerError(null);
                    setResetComputerTarget({
                      dn: target.dn,
                      name: target.name,
                      isDomainController: isDc,
                    });
                  }}
                >
                  {t('Reset Account...', 'Redefinir Conta...')}
                </button>
              </>
            );
          })()}
          <button
            type="button"
            className={styles.contextMenuItem}
            onClick={() => {
              const target = computerContextMenu;
              const movableOus = flattenMovableOus(containers, 'computer');
              setComputerContextMenu(null);
              setMoveError(null);
              setSelectedMoveOuDn(movableOus[0]?.dn ?? '');
              setMovePickerTarget({ dn: target.dn, name: target.name, kind: 'computer' });
            }}
          >
            {t('Move...', 'Mover para Unidade Organizacional...')}
          </button>
          <div style={{ height: '1px', backgroundColor: '#E5E7EB', margin: '3px 0' }} />
          <button
            type="button"
            className={styles.contextMenuItem}
            onClick={() => {
              const target = computerContextMenu;
              const isDc = target.dn.toLowerCase().includes(',ou=domain controllers,');
              setComputerContextMenu(null);
              setDeleteComputerError(null);
              setDeleteComputerTarget({
                dn: target.dn,
                name: target.name,
                isDomainController: isDc,
              });
            }}
          >
            {t('Delete Computer...', 'Excluir Computador...')}
          </button>
          <div style={{ height: '1px', backgroundColor: '#E5E7EB', margin: '3px 0' }} />
          <button
            type="button"
            className={styles.contextMenuItem}
            onClick={() => {
              const target = computerContextMenu;
              void openComputerPropertiesDialog(target.dn, target.name);
            }}
          >
            {t('Properties', 'Propriedades')}
          </button>
        </div>
      )}

      {userContextMenu && (
        <div
          ref={treeMenuRef}
          onClick={(event) => event.stopPropagation()}
          style={{
            position: 'fixed',
            left: `${userContextMenu.x}px`,
            top: `${userContextMenu.y}px`,
            minWidth: '185px',
            backgroundColor: '#FFFFFF',
            border: '1px solid #9CA3AF',
            borderRadius: '2px',
            padding: '4px 0',
            zIndex: 2500,
            display: 'flex',
            flexDirection: 'column',
          }}
        >
          <button
            type="button"
            className={styles.contextMenuItem}
            onClick={() => {
              const target = userContextMenu;
              openResetPasswordDialog(target.dn, target.name);
            }}
          >
            {t('Reset Password...', 'Redefinir Senha...')}
          </button>
          {(() => {
            const nextEnabled = userContextMenu.enabled === false;
            const lowerName = userContextMenu.name.trim().toLowerCase();
            const lowerDn = userContextMenu.dn.trim().toLowerCase();
            const isAdminDisableBlocked =
              !nextEnabled && (lowerName === 'administrator' || lowerDn.startsWith('cn=administrator,'));
            const isSystemBlocked =
              isResetPasswordProtected(userContextMenu.dn, userContextMenu.name) || isAdminDisableBlocked;
            return (
              <button
                type="button"
                className={styles.contextMenuItem}
                disabled={isSystemBlocked}
                onClick={() => void handleToggleUserStatus(userContextMenu.dn, nextEnabled)}
              >
                {nextEnabled
                  ? t('Enable Account', 'Ativar Conta')
                  : t('Disable Account', 'Desativar Conta')}
              </button>
            );
          })()}
          <button
            type="button"
            className={styles.contextMenuItem}
            disabled={isProtectedAdUser(userContextMenu.dn, userContextMenu.name)}
            onClick={() => {
              const target = userContextMenu;
              const movableOus = flattenMovableOus(containers, 'user');
              setUserContextMenu(null);
              setMoveError(null);
              setSelectedMoveOuDn(movableOus[0]?.dn ?? '');
              setMovePickerTarget({ dn: target.dn, name: target.name, kind: 'user' });
            }}
          >
            {t('Move...', 'Mover para Unidade Organizacional...')}
          </button>
          <button
            type="button"
            className={styles.contextMenuItem}
            disabled={isProtectedAdUser(userContextMenu.dn, userContextMenu.name)}
            onClick={() => void handleCopyUserFromTemplate(userContextMenu.dn, userContextMenu.name)}
          >
            {t('Copy...', 'Copiar...')}
          </button>
          <div style={{ height: '1px', backgroundColor: '#E5E7EB', margin: '3px 0' }} />
          <button
            type="button"
            className={styles.contextMenuItem}
            onClick={() => {
              const target = userContextMenu;
              setUserContextMenu(null);
              setDeleteUserError(null);
              setDeleteUserTarget({
                dn: target.dn,
                name: target.name,
                isProtectedAccount: isProtectedAdUser(target.dn, target.name),
              });
            }}
          >
            {t('Delete User...', 'Excluir Usuário...')}
          </button>
          <div style={{ height: '1px', backgroundColor: '#E5E7EB', margin: '3px 0' }} />
          <button
            type="button"
            className={styles.contextMenuItem}
            onClick={() => {
              const target = userContextMenu;
              setUserContextMenu(null);
              void openUserPropertiesDialog(target.dn, target.name);
            }}
          >
            {t('Properties', 'Propriedades')}
          </button>
        </div>
      )}

      {/* Janela de seleção de OU destino ao clicar em Mover... */}
      <DraggableMmcWindow
        open={movePickerTarget !== null}
        width="410px"
        onClose={() => {
          if (!moveSubmitting) setMovePickerTarget(null);
        }}
      >
        {movePickerTarget && (() => {
          const movableOus = flattenMovableOus(containers, movePickerTarget.kind);
          return (
            <div style={{ display: 'flex', flexDirection: 'column', fontFamily: "'Segoe UI', sans-serif" }}>
              <div
                data-mmc-titlebar="true"
                style={{
                  height: '30px',
                  backgroundColor: '#FFFFFF',
                  padding: '0 8px 0 12px',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  fontSize: '12px',
                  color: '#111827',
                  cursor: 'move',
                  userSelect: 'none',
                }}
              >
                  <span>{t('Move', 'Mover')}</span>
                  <button
                    type="button"
                    onClick={() => setMovePickerTarget(null)}
                    aria-label={t('Close', 'Fechar')}
                    style={{
                      width: '28px',
                      height: '24px',
                      border: 'none',
                      backgroundColor: 'transparent',
                      cursor: 'pointer',
                      fontSize: '15px',
                      lineHeight: 1,
                      color: '#374151',
                    }}
                  >
                    ×
                  </button>
                </div>

                <div style={{ padding: '14px 18px', display: 'flex', flexDirection: 'column', gap: '10px' }}>
                  <div style={{ fontSize: '12px', color: '#111827' }}>
                    {t(
                      `Move "${movePickerTarget.name}" to Organizational Unit:`,
                      `Mover "${movePickerTarget.name}" para a Unidade Organizacional:`
                    )}
                  </div>

                  <div
                    style={{
                      border: '1px solid #BDBDBD',
                      backgroundColor: '#FFFFFF',
                      maxHeight: '190px',
                      overflowY: 'auto',
                      padding: '4px 0',
                    }}
                  >
                    {movableOus.length === 0 ? (
                      <div style={{ padding: '10px', fontSize: '12px', color: '#6B7280' }}>
                        {t(
                          'No Organizational Units created yet.',
                          'Nenhuma Unidade Organizacional criada ainda.'
                        )}
                      </div>
                    ) : (
                      movableOus.map((ou) => (
                        <button
                          key={ou.dn}
                          type="button"
                          onClick={() => setSelectedMoveOuDn(ou.dn)}
                          style={{
                            width: '100%',
                            display: 'flex',
                            alignItems: 'center',
                            gap: '6px',
                            padding: `4px 10px 4px ${10 + ou.depth * 16}px`,
                            border: 'none',
                            backgroundColor:
                              selectedMoveOuDn === ou.dn ? '#CCE8FF' : 'transparent',
                            cursor: 'pointer',
                            fontSize: '12px',
                            color: '#111827',
                            textAlign: 'left',
                          }}
                        >
                          <MmcFolderIcon isOu={ou.dn.toUpperCase().startsWith('OU=')} />
                          <span>{ou.name}</span>
                        </button>
                      ))
                    )}
                  </div>

                  <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px', marginTop: '4px' }}>
                    <button
                      type="button"
                      disabled={!selectedMoveOuDn}
                      onClick={() => {
                        const target = movePickerTarget;
                        setMovePickerTarget(null);
                        requestMoveObject(target.dn, target.name, target.kind, selectedMoveOuDn);
                      }}
                      style={{
                        minWidth: '80px',
                        height: '24px',
                        fontSize: '12px',
                        backgroundColor: '#E1E1E1',
                        border: selectedMoveOuDn ? '1px solid #0078D4' : '1px solid #CCCCCC',
                        color: selectedMoveOuDn ? '#111827' : '#9CA3AF',
                        cursor: selectedMoveOuDn ? 'pointer' : 'default',
                      }}
                    >
                      OK
                    </button>
                    <button
                      type="button"
                      onClick={() => setMovePickerTarget(null)}
                      style={{
                        minWidth: '80px',
                        height: '24px',
                        fontSize: '12px',
                        backgroundColor: '#E1E1E1',
                        border: '1px solid #ADADAD',
                        color: '#111827',
                        cursor: 'pointer',
                      }}
                    >
                      {t('Cancel', 'Cancelar')}
                    </button>
                  </div>
                </div>
              </div>
            );
          })()}
      </DraggableMmcWindow>

      {/* Janela de confirmação de movimentação estilo Windows Server ADUC */}
      <DraggableMmcWindow
        open={moveConfirmTarget !== null}
        width="420px"
        onClose={() => {
          if (!moveSubmitting) setMoveConfirmTarget(null);
        }}
      >
        {moveConfirmTarget && (
          <div style={{ display: 'flex', flexDirection: 'column', fontFamily: "'Segoe UI', sans-serif" }}>
            <div
              data-mmc-titlebar="true"
              style={{
                height: '30px',
                backgroundColor: '#FFFFFF',
                padding: '0 8px 0 12px',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                fontSize: '12px',
                color: '#111827',
                cursor: 'move',
                userSelect: 'none',
              }}
            >
                <span>{t('Active Directory Users and Computers', 'Usuários e Computadores do Active Directory')}</span>
                <button
                  type="button"
                  disabled={moveSubmitting}
                  onClick={() => setMoveConfirmTarget(null)}
                  aria-label={t('Close', 'Fechar')}
                  style={{
                    width: '28px',
                    height: '24px',
                    border: 'none',
                    backgroundColor: 'transparent',
                    cursor: moveSubmitting ? 'default' : 'pointer',
                    fontSize: '15px',
                    lineHeight: 1,
                    color: '#374151',
                  }}
                >
                  ×
                </button>
              </div>

              <div style={{ padding: '16px 18px', display: 'flex', flexDirection: 'column', gap: '12px' }}>
                <div style={{ display: 'flex', flexDirection: 'column', gap: '6px', fontSize: '12px', color: '#111827', lineHeight: 1.45 }}>
                  <div>
                    {moveConfirmTarget.kind === 'user'
                      ? t(
                          `Move user "${moveConfirmTarget.name}" to "${moveConfirmTarget.targetOuLabel}"?`,
                          `Mover o usuário "${moveConfirmTarget.name}" para "${moveConfirmTarget.targetOuLabel}"?`
                        )
                      : t(
                          `Move computer "${moveConfirmTarget.name}" to "${moveConfirmTarget.targetOuLabel}"?`,
                          `Mover o computador "${moveConfirmTarget.name}" para "${moveConfirmTarget.targetOuLabel}"?`
                        )}
                  </div>
                  <div style={{ color: '#4B5563' }}>
                    {t(
                      'Moving objects in Active Directory may affect Group Policy (GPO) application for this computer.',
                      'A movimentação de objetos no Active Directory pode alterar a aplicação de Diretivas de Grupo (GPOs) para este computador.'
                    )}
                  </div>
                </div>

                {moveError && (
                  <MessageBar intent="error">
                    <MessageBarBody>{moveError}</MessageBarBody>
                  </MessageBar>
                )}

                <div style={{ height: '1px', backgroundColor: '#D1D5DB', marginTop: '4px' }} />

                <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px' }}>
                  <button
                    type="button"
                    disabled={moveSubmitting}
                    onClick={() => void handleConfirmMoveObject()}
                    style={{
                      minWidth: '80px',
                      height: '24px',
                      fontSize: '12px',
                      backgroundColor: '#E1E1E1',
                      border: '1px solid #0078D4',
                      color: '#111827',
                      cursor: moveSubmitting ? 'default' : 'pointer',
                    }}
                  >
                    {moveSubmitting ? t('Moving...', 'Movendo...') : t('Yes', 'Sim')}
                  </button>
                  <button
                    type="button"
                    disabled={moveSubmitting}
                    onClick={() => setMoveConfirmTarget(null)}
                    style={{
                      minWidth: '80px',
                      height: '24px',
                      fontSize: '12px',
                      backgroundColor: '#E1E1E1',
                      border: '1px solid #ADADAD',
                      color: '#111827',
                      cursor: moveSubmitting ? 'default' : 'pointer',
                    }}
                  >
                    {t('No', 'Não')}
                  </button>
                </div>
              </div>
            </div>
          )}
      </DraggableMmcWindow>

      {/* Janela de confirmação sobria para exclusão irreversível de OU */}
      <DraggableMmcWindow
        open={deleteOuTarget !== null}
        width="420px"
        onClose={() => {
          if (!deleteOuSubmitting) setDeleteOuTarget(null);
        }}
      >
        {deleteOuTarget && (
          <div style={{ display: 'flex', flexDirection: 'column', fontFamily: "'Segoe UI', sans-serif" }}>
            <div
              data-mmc-titlebar="true"
              style={{
                height: '30px',
                backgroundColor: '#FFFFFF',
                padding: '0 8px 0 12px',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                fontSize: '12px',
                color: '#111827',
                cursor: 'move',
                userSelect: 'none',
              }}
            >
                <span>{t('Active Directory Users and Computers', 'Usuários e Computadores do Active Directory')}</span>
                <button
                  type="button"
                  disabled={deleteOuSubmitting}
                  onClick={() => setDeleteOuTarget(null)}
                  aria-label={t('Close', 'Fechar')}
                  style={{
                    width: '28px',
                    height: '24px',
                    border: 'none',
                    backgroundColor: 'transparent',
                    cursor: deleteOuSubmitting ? 'default' : 'pointer',
                    fontSize: '15px',
                    lineHeight: 1,
                    color: '#374151',
                  }}
                >
                  ×
                </button>
              </div>

              <div style={{ padding: '16px 18px', display: 'flex', flexDirection: 'column', gap: '12px' }}>
                <div style={{ display: 'flex', flexDirection: 'column', gap: '6px', fontSize: '12px', color: '#111827', lineHeight: 1.45 }}>
                  <div>
                    {t(
                      `Are you sure you want to permanently delete the Organizational Unit "${deleteOuTarget.name}"?`,
                      `Tem certeza de que deseja excluir permanentemente a Unidade Organizacional "${deleteOuTarget.name}"?`
                    )}
                  </div>
                  <div style={{ color: '#4B5563' }}>
                    {t(
                      'This action is irreversible and will permanently remove this OU and any child OUs or objects inside it from Samba 4 AD DC.',
                      'Esta ação é irreversível e removerá definitivamente esta OU e eventuais sub-OUs ou objetos internos do Samba 4 AD DC.'
                    )}
                  </div>
                </div>

                {(deleteOuTarget.protected || deleteOuTarget.hasProtectedChild) && (
                  <div
                    style={{
                      border: '1px solid #D1D5DB',
                      backgroundColor: '#FFFFFF',
                      padding: '10px 12px',
                      display: 'flex',
                      flexDirection: 'column',
                      gap: '6px',
                      fontSize: '12px',
                      color: '#374151',
                    }}
                  >
                    <span>
                      {deleteOuTarget.protected
                        ? t(
                            'This OU cannot be deleted because protection mode is enabled.',
                            'Esta OU não pode ser excluída porque está com o modo de proteção habilitado.'
                          )
                        : t(
                            'This OU cannot be deleted because one or more child OUs have protection mode enabled.',
                            'Esta OU não pode ser excluída porque uma ou mais sub-OUs estão com o modo de proteção habilitado.'
                          )}
                    </span>
                  </div>
                )}

                {deleteOuError && (
                  <MessageBar intent="error">
                    <MessageBarBody>{deleteOuError}</MessageBarBody>
                  </MessageBar>
                )}

                <div style={{ height: '1px', backgroundColor: '#D1D5DB', marginTop: '4px' }} />

                <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px' }}>
                  <button
                    type="button"
                    disabled={
                      deleteOuSubmitting ||
                      deleteOuTarget.protected ||
                      deleteOuTarget.hasProtectedChild
                    }
                    onClick={() => void handleConfirmDeleteOu()}
                    style={{
                      minWidth: '80px',
                      height: '24px',
                      fontSize: '12px',
                      backgroundColor: '#E1E1E1',
                      border:
                        deleteOuSubmitting ||
                        deleteOuTarget.protected ||
                        deleteOuTarget.hasProtectedChild
                          ? '1px solid #CCCCCC'
                          : '1px solid #0078D4',
                      color:
                        deleteOuSubmitting ||
                        deleteOuTarget.protected ||
                        deleteOuTarget.hasProtectedChild
                          ? '#9CA3AF'
                          : '#111827',
                      cursor:
                        deleteOuSubmitting ||
                        deleteOuTarget.protected ||
                        deleteOuTarget.hasProtectedChild
                          ? 'default'
                          : 'pointer',
                    }}
                  >
                    {deleteOuSubmitting
                      ? t('Deleting...', 'Excluindo...')
                      : t('Delete', 'Excluir')}
                  </button>
                  <button
                    type="button"
                    disabled={deleteOuSubmitting}
                    onClick={() => setDeleteOuTarget(null)}
                    style={{
                      minWidth: '80px',
                      height: '24px',
                      fontSize: '12px',
                      backgroundColor: '#E1E1E1',
                      border: '1px solid #ADADAD',
                      color: '#111827',
                      cursor: deleteOuSubmitting ? 'default' : 'pointer',
                    }}
                  >
                    {t('Cancel', 'Cancelar')}
                  </button>
                </div>
              </div>
            </div>
          )}
      </DraggableMmcWindow>

      <DraggableMmcWindow
        open={deleteComputerTarget !== null}
        width="420px"
        onClose={() => {
          if (!deleteComputerSubmitting) setDeleteComputerTarget(null);
        }}
      >
        {deleteComputerTarget && (
          <div style={{ display: 'flex', flexDirection: 'column', fontFamily: "'Segoe UI', sans-serif" }}>
            <div
              data-mmc-titlebar="true"
              style={{
                height: '30px',
                backgroundColor: '#FFFFFF',
                padding: '0 8px 0 12px',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                fontSize: '12px',
                color: '#111827',
                cursor: 'move',
                userSelect: 'none',
              }}
            >
              <span>{t('Active Directory Users and Computers', 'Usuários e Computadores do Active Directory')}</span>
              <button
                type="button"
                disabled={deleteComputerSubmitting}
                onClick={() => setDeleteComputerTarget(null)}
                aria-label={t('Close', 'Fechar')}
                style={{
                  width: '28px',
                  height: '24px',
                  border: 'none',
                  backgroundColor: 'transparent',
                  cursor: deleteComputerSubmitting ? 'default' : 'pointer',
                  fontSize: '15px',
                  lineHeight: 1,
                  color: '#374151',
                }}
              >
                ×
              </button>
            </div>

            <div style={{ padding: '16px 18px', display: 'flex', flexDirection: 'column', gap: '12px' }}>
              <div style={{ display: 'flex', flexDirection: 'column', gap: '6px', fontSize: '12px', color: '#111827', lineHeight: 1.45 }}>
                <div>
                  {t(
                    `Are you sure you want to delete the Computer account "${deleteComputerTarget.name}"?`,
                    `Tem certeza de que deseja excluir a conta do computador "${deleteComputerTarget.name}"?`
                  )}
                </div>
                <div style={{ color: '#4B5563' }}>
                  {t(
                    'This action is irreversible and will permanently remove this computer object from Samba 4 AD DC. If the machine is still joined to the domain, it will lose domain trust.',
                    'Esta ação é irreversível e removerá definitivamente este objeto de computador do Samba 4 AD DC. Se a máquina ainda estiver ingressada no domínio, ela perderá a relação de confiança.'
                  )}
                </div>
              </div>

              {deleteComputerTarget.isDomainController && (
                <div
                  style={{
                    border: '1px solid #D1D5DB',
                    backgroundColor: '#FFFFFF',
                    padding: '10px 12px',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '6px',
                    fontSize: '12px',
                    color: '#374151',
                  }}
                >
                  <span>
                    {t(
                      'Domain Controllers cannot be deleted from Users and Computers.',
                      'Controladores de Domínio não podem ser excluídos pelo módulo Usuários e Computadores.'
                    )}
                  </span>
                </div>
              )}

              {deleteComputerError && (
                <MessageBar intent="error">
                  <MessageBarBody>{deleteComputerError}</MessageBarBody>
                </MessageBar>
              )}

              <div style={{ height: '1px', backgroundColor: '#D1D5DB', marginTop: '4px' }} />

              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px' }}>
                <button
                  type="button"
                  disabled={deleteComputerSubmitting || deleteComputerTarget.isDomainController}
                  onClick={() => void handleConfirmDeleteComputer()}
                  style={{
                    minWidth: '80px',
                    height: '24px',
                    fontSize: '12px',
                    backgroundColor: '#E1E1E1',
                    border:
                      deleteComputerSubmitting || deleteComputerTarget.isDomainController
                        ? '1px solid #CCCCCC'
                        : '1px solid #0078D4',
                    color:
                      deleteComputerSubmitting || deleteComputerTarget.isDomainController
                        ? '#9CA3AF'
                        : '#111827',
                    cursor:
                      deleteComputerSubmitting || deleteComputerTarget.isDomainController
                        ? 'default'
                        : 'pointer',
                  }}
                >
                  {deleteComputerSubmitting
                    ? t('Deleting...', 'Excluindo...')
                    : t('Delete', 'Excluir')}
                </button>
                <button
                  type="button"
                  disabled={deleteComputerSubmitting}
                  onClick={() => setDeleteComputerTarget(null)}
                  style={{
                    minWidth: '80px',
                    height: '24px',
                    fontSize: '12px',
                    backgroundColor: '#E1E1E1',
                    border: '1px solid #ADADAD',
                    color: '#111827',
                    cursor: deleteComputerSubmitting ? 'default' : 'pointer',
                  }}
                >
                  {t('Cancel', 'Cancelar')}
                </button>
              </div>
            </div>
          </div>
        )}
      </DraggableMmcWindow>

      <DraggableMmcWindow
        open={deleteUserTarget !== null}
        width="420px"
        onClose={() => {
          if (!deleteUserSubmitting) setDeleteUserTarget(null);
        }}
      >
        {deleteUserTarget && (
          <div style={{ display: 'flex', flexDirection: 'column', fontFamily: "'Segoe UI', sans-serif" }}>
            <div
              data-mmc-titlebar="true"
              style={{
                height: '30px',
                backgroundColor: '#FFFFFF',
                padding: '0 8px 0 12px',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                fontSize: '12px',
                color: '#111827',
                cursor: 'move',
                userSelect: 'none',
              }}
            >
              <span>{t('Active Directory Users and Computers', 'Usuários e Computadores do Active Directory')}</span>
              <button
                type="button"
                disabled={deleteUserSubmitting}
                onClick={() => setDeleteUserTarget(null)}
                aria-label={t('Close', 'Fechar')}
                style={{
                  width: '28px',
                  height: '24px',
                  border: 'none',
                  backgroundColor: 'transparent',
                  cursor: deleteUserSubmitting ? 'default' : 'pointer',
                  fontSize: '15px',
                  lineHeight: 1,
                  color: '#374151',
                }}
              >
                ×
              </button>
            </div>

            <div style={{ padding: '16px 18px', display: 'flex', flexDirection: 'column', gap: '12px' }}>
              <div style={{ display: 'flex', flexDirection: 'column', gap: '6px', fontSize: '12px', color: '#111827', lineHeight: 1.45 }}>
                <div>
                  {t(
                    `Are you sure you want to delete the User account "${deleteUserTarget.name}"?`,
                    `Tem certeza de que deseja excluir a conta de usuário "${deleteUserTarget.name}"?`
                  )}
                </div>
                <div style={{ color: '#4B5563' }}>
                  {t(
                    'This action is irreversible and will permanently remove this user account and its SID from Samba 4 AD DC.',
                    'Esta ação é irreversível e removerá definitivamente esta conta de usuário e seu SID do Samba 4 AD DC.'
                  )}
                </div>
              </div>

              {deleteUserTarget.isProtectedAccount && (
                <div
                  style={{
                    border: '1px solid #D1D5DB',
                    backgroundColor: '#FFFFFF',
                    padding: '10px 12px',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '6px',
                    fontSize: '12px',
                    color: '#374151',
                  }}
                >
                  <span>
                    {t(
                      'This built-in or system-protected account cannot be deleted from Users and Computers.',
                      'Esta conta interna ou protegida pelo sistema não pode ser excluída pelo módulo Usuários e Computadores.'
                    )}
                  </span>
                </div>
              )}

              {deleteUserError && (
                <MessageBar intent="error">
                  <MessageBarBody>{deleteUserError}</MessageBarBody>
                </MessageBar>
              )}

              <div style={{ height: '1px', backgroundColor: '#D1D5DB', marginTop: '4px' }} />

              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px' }}>
                <button
                  type="button"
                  disabled={deleteUserSubmitting || deleteUserTarget.isProtectedAccount}
                  onClick={() => void handleConfirmDeleteUser()}
                  style={{
                    minWidth: '80px',
                    height: '24px',
                    fontSize: '12px',
                    backgroundColor: '#E1E1E1',
                    border:
                      deleteUserSubmitting || deleteUserTarget.isProtectedAccount
                        ? '1px solid #CCCCCC'
                        : '1px solid #0078D4',
                    color:
                      deleteUserSubmitting || deleteUserTarget.isProtectedAccount
                        ? '#9CA3AF'
                        : '#111827',
                    cursor:
                      deleteUserSubmitting || deleteUserTarget.isProtectedAccount
                        ? 'default'
                        : 'pointer',
                  }}
                >
                  {deleteUserSubmitting
                    ? t('Deleting...', 'Excluindo...')
                    : t('Delete', 'Excluir')}
                </button>
                <button
                  type="button"
                  disabled={deleteUserSubmitting}
                  onClick={() => setDeleteUserTarget(null)}
                  style={{
                    minWidth: '80px',
                    height: '24px',
                    fontSize: '12px',
                    backgroundColor: '#E1E1E1',
                    border: '1px solid #ADADAD',
                    color: '#111827',
                    cursor: deleteUserSubmitting ? 'default' : 'pointer',
                  }}
                >
                  {t('Cancel', 'Cancelar')}
                </button>
              </div>
            </div>
          </div>
        )}
      </DraggableMmcWindow>

      <DraggableMmcWindow
        open={userPropsOpen}
        width="430px"
        onClose={() => {
          if (!userPropsSaving) setUserPropsOpen(false);
        }}
      >
        <div style={{ display: 'flex', flexDirection: 'column', fontFamily: "'Segoe UI', sans-serif" }}>
          <div
            data-mmc-titlebar="true"
            style={{
              height: '30px',
              backgroundColor: '#FFFFFF',
              padding: '0 8px 0 12px',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              fontSize: '12px',
              color: '#111827',
              cursor: 'move',
              userSelect: 'none',
            }}
          >
            <span>
              {t('Properties of', 'Propriedades de')} {userPropsTitle}
            </span>
            <button
              type="button"
              disabled={userPropsSaving}
              onClick={() => setUserPropsOpen(false)}
              aria-label={t('Close', 'Fechar')}
              style={{
                width: '28px',
                height: '24px',
                border: 'none',
                backgroundColor: 'transparent',
                cursor: userPropsSaving ? 'default' : 'pointer',
                fontSize: '15px',
                lineHeight: 1,
                color: '#374151',
              }}
            >
              ×
            </button>
          </div>

          <div style={{ padding: '8px 12px 12px', backgroundColor: '#F0F0F0', display: 'flex', flexDirection: 'column', gap: '8px' }}>
            {/* Abas estilo Windows Server ADUC */}
            <div style={{ display: 'flex', alignItems: 'flex-end', gap: '2px', borderBottom: '1px solid #D1D5DB', paddingLeft: '2px' }}>
              <button
                type="button"
                onClick={() => setUserPropsTab('general')}
                style={{
                  padding: '4px 12px',
                  fontSize: '12px',
                  border: '1px solid #D1D5DB',
                  borderBottom: userPropsTab === 'general' ? '1px solid #FFFFFF' : '1px solid #D1D5DB',
                  backgroundColor: userPropsTab === 'general' ? '#FFFFFF' : '#E5E7EB',
                  color: '#111827',
                  marginBottom: '-1px',
                  cursor: 'pointer',
                }}
              >
                {t('General', 'Geral')}
              </button>
              <button
                type="button"
                onClick={() => setUserPropsTab('account')}
                style={{
                  padding: '4px 12px',
                  fontSize: '12px',
                  border: '1px solid #D1D5DB',
                  borderBottom: userPropsTab === 'account' ? '1px solid #FFFFFF' : '1px solid #D1D5DB',
                  backgroundColor: userPropsTab === 'account' ? '#FFFFFF' : '#E5E7EB',
                  color: '#111827',
                  marginBottom: '-1px',
                  cursor: 'pointer',
                }}
              >
                {t('Account', 'Conta')}
              </button>
              <button
                type="button"
                onClick={() => setUserPropsTab('profile')}
                style={{
                  padding: '4px 12px',
                  fontSize: '12px',
                  border: '1px solid #D1D5DB',
                  borderBottom: userPropsTab === 'profile' ? '1px solid #FFFFFF' : '1px solid #D1D5DB',
                  backgroundColor: userPropsTab === 'profile' ? '#FFFFFF' : '#E5E7EB',
                  color: '#111827',
                  marginBottom: '-1px',
                  cursor: 'pointer',
                }}
              >
                {t('Profile', 'Perfil')}
              </button>
              <button
                type="button"
                onClick={() => setUserPropsTab('memberOf')}
                style={{
                  padding: '4px 12px',
                  fontSize: '12px',
                  border: '1px solid #D1D5DB',
                  borderBottom: userPropsTab === 'memberOf' ? '1px solid #FFFFFF' : '1px solid #D1D5DB',
                  backgroundColor: userPropsTab === 'memberOf' ? '#FFFFFF' : '#E5E7EB',
                  color: '#111827',
                  marginBottom: '-1px',
                  cursor: 'pointer',
                }}
              >
                {t('Member Of', 'Membro de')}
              </button>
            </div>

            <div
              style={{
                backgroundColor: '#FFFFFF',
                border: '1px solid #D1D5DB',
                borderTop: 'none',
                marginTop: '-8px',
                padding: '14px 16px',
                minHeight: '340px',
                display: 'flex',
                flexDirection: 'column',
                gap: '10px',
                fontSize: '12px',
                color: '#111827',
              }}
            >
              {userPropsLoading ? (
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px', padding: '12px 0' }}>
                  <Spinner size="tiny" />
                  <span>{t('Loading user properties...', 'Carregando propriedades do usuário...')}</span>
                </div>
              ) : userPropsForm ? (
                userPropsTab === 'general' ? (
                  <>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '12px', paddingBottom: '6px' }}>
                      <MmcUserIcon size={32} />
                      <span style={{ fontSize: '13px', fontWeight: 500, color: '#111827' }}>
                        {userPropsForm.displayName || userPropsTitle}
                      </span>
                    </div>

                    <div style={{ height: '1px', backgroundColor: '#D1D5DB' }} />

                    <div style={{ display: 'grid', gridTemplateColumns: '112px minmax(0, 1fr) auto 58px', alignItems: 'center', gap: '6px' }}>
                      <label htmlFor="opn-prop-first">{t('First name:', 'Nome:')}</label>
                      <input
                        id="opn-prop-first"
                        type="text"
                        disabled={userPropsSaving}
                        value={userPropsForm.firstName}
                        onChange={(e) => setUserPropsForm((p) => (p ? { ...p, firstName: e.target.value } : p))}
                        style={{ width: '100%', minWidth: 0, boxSizing: 'border-box', height: '22px', padding: '0 6px', border: '1px solid #9CA3AF', fontSize: '12px' }}
                      />
                      <label htmlFor="opn-prop-initials" style={{ paddingLeft: '6px', whiteSpace: 'nowrap' }}>{t('Initials:', 'Iniciais:')}</label>
                      <input
                        id="opn-prop-initials"
                        type="text"
                        maxLength={6}
                        disabled={userPropsSaving}
                        value={userPropsForm.initials}
                        onChange={(e) => setUserPropsForm((p) => (p ? { ...p, initials: e.target.value } : p))}
                        style={{ width: '100%', minWidth: 0, boxSizing: 'border-box', height: '22px', padding: '0 6px', border: '1px solid #9CA3AF', fontSize: '12px' }}
                      />
                    </div>

                    <div style={{ display: 'grid', gridTemplateColumns: '112px minmax(0, 1fr)', alignItems: 'center', gap: '6px' }}>
                      <label htmlFor="opn-prop-last">{t('Last name:', 'Sobrenome:')}</label>
                      <input
                        id="opn-prop-last"
                        type="text"
                        disabled={userPropsSaving}
                        value={userPropsForm.lastName}
                        onChange={(e) => setUserPropsForm((p) => (p ? { ...p, lastName: e.target.value } : p))}
                        style={{ width: '100%', minWidth: 0, boxSizing: 'border-box', height: '22px', padding: '0 6px', border: '1px solid #9CA3AF', fontSize: '12px' }}
                      />
                    </div>

                    <div style={{ display: 'grid', gridTemplateColumns: '112px minmax(0, 1fr)', alignItems: 'center', gap: '6px' }}>
                      <label htmlFor="opn-prop-display">{t('Display name:', 'Nome para exibição:')}</label>
                      <input
                        id="opn-prop-display"
                        type="text"
                        disabled={userPropsSaving}
                        value={userPropsForm.displayName}
                        onChange={(e) => setUserPropsForm((p) => (p ? { ...p, displayName: e.target.value } : p))}
                        style={{ width: '100%', minWidth: 0, boxSizing: 'border-box', height: '22px', padding: '0 6px', border: '1px solid #9CA3AF', fontSize: '12px' }}
                      />
                    </div>

                    <div style={{ display: 'grid', gridTemplateColumns: '112px minmax(0, 1fr)', alignItems: 'center', gap: '6px' }}>
                      <label htmlFor="opn-prop-desc">{t('Description:', 'Descrição:')}</label>
                      <input
                        id="opn-prop-desc"
                        type="text"
                        disabled={userPropsSaving}
                        value={userPropsForm.description}
                        onChange={(e) => setUserPropsForm((p) => (p ? { ...p, description: e.target.value } : p))}
                        style={{ width: '100%', minWidth: 0, boxSizing: 'border-box', height: '22px', padding: '0 6px', border: '1px solid #9CA3AF', fontSize: '12px' }}
                      />
                    </div>

                    <div style={{ display: 'grid', gridTemplateColumns: '112px minmax(0, 1fr)', alignItems: 'center', gap: '6px' }}>
                      <label htmlFor="opn-prop-office">{t('Office:', 'Escritório:')}</label>
                      <input
                        id="opn-prop-office"
                        type="text"
                        disabled={userPropsSaving}
                        value={userPropsForm.office}
                        onChange={(e) => setUserPropsForm((p) => (p ? { ...p, office: e.target.value } : p))}
                        style={{ width: '100%', minWidth: 0, boxSizing: 'border-box', height: '22px', padding: '0 6px', border: '1px solid #9CA3AF', fontSize: '12px' }}
                      />
                    </div>

                    <div style={{ height: '1px', backgroundColor: '#D1D5DB', margin: '2px 0' }} />

                    <div style={{ display: 'grid', gridTemplateColumns: '112px minmax(0, 1fr)', alignItems: 'center', gap: '6px' }}>
                      <label htmlFor="opn-prop-phone">{t('Telephone number:', 'Telefone:')}</label>
                      <input
                        id="opn-prop-phone"
                        type="text"
                        disabled={userPropsSaving}
                        value={userPropsForm.telephone}
                        onChange={(e) => setUserPropsForm((p) => (p ? { ...p, telephone: e.target.value } : p))}
                        style={{ width: '100%', minWidth: 0, boxSizing: 'border-box', height: '22px', padding: '0 6px', border: '1px solid #9CA3AF', fontSize: '12px' }}
                      />
                    </div>

                    <div style={{ display: 'grid', gridTemplateColumns: '112px minmax(0, 1fr)', alignItems: 'center', gap: '6px' }}>
                      <label htmlFor="opn-prop-email">{t('E-mail:', 'Email:')}</label>
                      <input
                        id="opn-prop-email"
                        type="text"
                        disabled={userPropsSaving}
                        value={userPropsForm.email}
                        onChange={(e) => setUserPropsForm((p) => (p ? { ...p, email: e.target.value } : p))}
                        style={{ width: '100%', minWidth: 0, boxSizing: 'border-box', height: '22px', padding: '0 6px', border: '1px solid #9CA3AF', fontSize: '12px' }}
                      />
                    </div>

                    <div style={{ display: 'grid', gridTemplateColumns: '112px minmax(0, 1fr)', alignItems: 'center', gap: '6px' }}>
                      <label htmlFor="opn-prop-web">{t('Web page:', 'Página da Web:')}</label>
                      <input
                        id="opn-prop-web"
                        type="text"
                        disabled={userPropsSaving}
                        value={userPropsForm.webPage}
                        onChange={(e) => setUserPropsForm((p) => (p ? { ...p, webPage: e.target.value } : p))}
                        style={{ width: '100%', minWidth: 0, boxSizing: 'border-box', height: '22px', padding: '0 6px', border: '1px solid #9CA3AF', fontSize: '12px' }}
                      />
                    </div>
                  </>
                ) : userPropsTab === 'account' ? (
                  <>
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                      <label htmlFor="opn-prop-upn">{t('User logon name:', 'Nome de logon do usuário:')}</label>
                      <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) minmax(0, 1fr)', gap: '6px' }}>
                        <input
                          id="opn-prop-upn"
                          type="text"
                          disabled={userPropsSaving}
                          value={userPropsForm.userLogonName}
                          onChange={(e) => setUserPropsForm((p) => (p ? { ...p, userLogonName: e.target.value } : p))}
                          style={{ width: '100%', minWidth: 0, boxSizing: 'border-box', height: '22px', padding: '0 6px', border: '1px solid #9CA3AF', fontSize: '12px' }}
                        />
                        <input
                          type="text"
                          readOnly
                          value={`@${userPropsForm.domainName}`}
                          style={{
                            width: '100%',
                            minWidth: 0,
                            boxSizing: 'border-box',
                            height: '22px',
                            padding: '0 6px',
                            border: '1px solid #D1D5DB',
                            backgroundColor: '#F3F4F6',
                            color: '#4B5563',
                            fontSize: '12px',
                          }}
                        />
                      </div>
                    </div>

                    <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                      <label htmlFor="opn-prop-sam">{t('User logon name (pre-Windows 2000):', 'Nome de logon do usuário (anterior ao Windows 2000):')}</label>
                      <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) minmax(0, 1fr)', gap: '6px' }}>
                        <input
                          type="text"
                          readOnly
                          value={`${userPropsForm.netbiosName}\\`}
                          style={{
                            width: '100%',
                            minWidth: 0,
                            boxSizing: 'border-box',
                            height: '22px',
                            padding: '0 6px',
                            border: '1px solid #D1D5DB',
                            backgroundColor: '#F3F4F6',
                            color: '#4B5563',
                            fontSize: '12px',
                          }}
                        />
                        <input
                          id="opn-prop-sam"
                          type="text"
                          maxLength={20}
                          disabled={
                            userPropsSaving ||
                            ['administrator', 'guest', 'krbtgt'].includes(
                              (userPropsInitial?.samAccountName || '').toLowerCase()
                            )
                          }
                          value={userPropsForm.samAccountName}
                          onChange={(e) => setUserPropsForm((p) => (p ? { ...p, samAccountName: e.target.value } : p))}
                          style={{ width: '100%', minWidth: 0, boxSizing: 'border-box', height: '22px', padding: '0 6px', border: '1px solid #9CA3AF', fontSize: '12px' }}
                        />
                      </div>
                    </div>

                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginTop: '4px' }}>
                      <button
                        type="button"
                        disabled={userPropsSaving}
                        onClick={openLogonHoursDialog}
                        style={{
                          minWidth: '126px',
                          height: '23px',
                          padding: '0 10px',
                          fontSize: '12px',
                          backgroundColor: '#E1E1E1',
                          border: '1px solid #ADADAD',
                          color: '#111827',
                          cursor: userPropsSaving ? 'default' : 'pointer',
                        }}
                      >
                        {t('Logon Hours...', 'Horário de logon...')}
                      </button>
                    </div>

                    <label style={{ display: 'flex', alignItems: 'center', gap: '6px', marginTop: '2px', cursor: 'pointer' }}>
                      <input
                        type="checkbox"
                        disabled={userPropsSaving || !userPropsForm.isLockedOut}
                        checked={userPropsForm.unlockAccount}
                        onChange={(e) => setUserPropsForm((p) => (p ? { ...p, unlockAccount: e.target.checked } : p))}
                      />
                      <span style={{ color: userPropsForm.isLockedOut ? '#111827' : '#6B7280' }}>
                        {t('Unlock account', 'Desbloquear conta')}
                        {userPropsForm.isLockedOut ? ` (${t('Locked', 'Bloqueada')})` : ''}
                      </span>
                    </label>

                    <div style={{ display: 'flex', flexDirection: 'column', gap: '4px', marginTop: '4px' }}>
                      <span>{t('Account options:', 'Opções de conta:')}</span>
                      <div
                        style={{
                          border: '1px solid #9CA3AF',
                          backgroundColor: '#FFFFFF',
                          padding: '8px 10px',
                          display: 'flex',
                          flexDirection: 'column',
                          gap: '7px',
                        }}
                      >
                        <label style={{ display: 'flex', alignItems: 'center', gap: '6px', cursor: 'pointer' }}>
                          <input
                            type="checkbox"
                            disabled={userPropsSaving || userPropsForm.cannotChangePassword || userPropsForm.passwordNeverExpires}
                            checked={userPropsForm.mustChangePassword}
                            onChange={(e) =>
                              setUserPropsForm((p) => (p ? { ...p, mustChangePassword: e.target.checked } : p))
                            }
                          />
                          <span>{t('User must change password at next logon', 'O usuário deve alterar a senha no próximo logon')}</span>
                        </label>

                        <label style={{ display: 'flex', alignItems: 'center', gap: '6px', cursor: 'pointer' }}>
                          <input
                            type="checkbox"
                            disabled={userPropsSaving}
                            checked={userPropsForm.cannotChangePassword}
                            onChange={(e) => {
                              const checked = e.target.checked;
                              setUserPropsForm((p) =>
                                p
                                  ? {
                                      ...p,
                                      cannotChangePassword: checked,
                                      mustChangePassword: checked ? false : p.mustChangePassword,
                                    }
                                  : p
                              );
                            }}
                          />
                          <span>{t('User cannot change password', 'O usuário não pode alterar a senha')}</span>
                        </label>

                        <label style={{ display: 'flex', alignItems: 'center', gap: '6px', cursor: 'pointer' }}>
                          <input
                            type="checkbox"
                            disabled={userPropsSaving}
                            checked={userPropsForm.passwordNeverExpires}
                            onChange={(e) => {
                              const checked = e.target.checked;
                              setUserPropsForm((p) =>
                                p
                                  ? {
                                      ...p,
                                      passwordNeverExpires: checked,
                                      mustChangePassword: checked ? false : p.mustChangePassword,
                                    }
                                  : p
                              );
                            }}
                          />
                          <span>{t('Password never expires', 'A senha nunca expira')}</span>
                        </label>

                        <label style={{ display: 'flex', alignItems: 'center', gap: '6px', cursor: 'pointer' }}>
                          <input
                            type="checkbox"
                            disabled={
                              userPropsSaving ||
                              (userPropsInitial?.samAccountName || '').toLowerCase() === 'administrator'
                            }
                            checked={userPropsForm.accountDisabled}
                            onChange={(e) =>
                              setUserPropsForm((p) => (p ? { ...p, accountDisabled: e.target.checked } : p))
                            }
                          />
                          <span>{t('Account is disabled', 'A conta está desabilitada')}</span>
                        </label>
                      </div>
                    </div>

                    <div
                      style={{
                        border: '1px solid #D1D5DB',
                        padding: '8px 10px',
                        marginTop: '4px',
                        display: 'flex',
                        flexDirection: 'column',
                        gap: '6px',
                      }}
                    >
                      <span style={{ fontWeight: 600, color: '#111827' }}>
                        {t('Account expires', 'Vencimento da conta')}
                      </span>
                      <label style={{ display: 'flex', alignItems: 'center', gap: '6px', cursor: 'pointer' }}>
                        <input
                          type="radio"
                          name="opn-account-expires"
                          disabled={userPropsSaving}
                          checked={userPropsForm.accountExpiresNever}
                          onChange={() =>
                            setUserPropsForm((p) => (p ? { ...p, accountExpiresNever: true } : p))
                          }
                        />
                        <span>{t('Never', 'Nunca')}</span>
                      </label>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                        <label style={{ display: 'flex', alignItems: 'center', gap: '6px', cursor: 'pointer', whiteSpace: 'nowrap' }}>
                          <input
                            type="radio"
                            name="opn-account-expires"
                            disabled={
                              userPropsSaving ||
                              ['administrator', 'guest', 'krbtgt'].includes(
                                (userPropsInitial?.samAccountName || '').toLowerCase()
                              )
                            }
                            checked={!userPropsForm.accountExpiresNever}
                            onChange={() =>
                              setUserPropsForm((p) => {
                                if (!p) return p;
                                const todayIso = new Date().toISOString().slice(0, 10);
                                return {
                                  ...p,
                                  accountExpiresNever: false,
                                  accountExpiresDate: p.accountExpiresDate || todayIso,
                                };
                              })
                            }
                          />
                          <span>{t('End of:', 'Ao final do dia:')}</span>
                        </label>
                        <input
                          type="date"
                          disabled={
                            userPropsSaving ||
                            userPropsForm.accountExpiresNever ||
                            ['administrator', 'guest', 'krbtgt'].includes(
                              (userPropsInitial?.samAccountName || '').toLowerCase()
                            )
                          }
                          value={userPropsForm.accountExpiresDate}
                          onChange={(e) =>
                            setUserPropsForm((p) =>
                              p ? { ...p, accountExpiresNever: false, accountExpiresDate: e.target.value } : p
                            )
                          }
                          style={{
                            flex: 1,
                            minWidth: 0,
                            height: '22px',
                            padding: '0 6px',
                            border: '1px solid #9CA3AF',
                            backgroundColor: userPropsForm.accountExpiresNever ? '#F3F4F6' : '#FFFFFF',
                            fontSize: '12px',
                          }}
                        />
                      </div>
                    </div>
                  </>
                ) : userPropsTab === 'profile' ? (
                  <>
                    <div style={{ border: '1px solid #D1D5DB', padding: '10px 12px', display: 'flex', flexDirection: 'column', gap: '8px' }}>
                      <span style={{ fontWeight: 600, color: '#111827' }}>{t('User profile', 'Perfil do usuário')}</span>
                      <div style={{ display: 'grid', gridTemplateColumns: '115px minmax(0, 1fr)', alignItems: 'center', gap: '8px' }}>
                        <label htmlFor="opn-prop-profile-path">{t('Profile path:', 'Caminho do perfil:')}</label>
                        <input
                          id="opn-prop-profile-path"
                          type="text"
                          placeholder="\\servidor\perfis\%username%"
                          disabled={userPropsSaving}
                          value={userPropsForm.profilePath}
                          onChange={(e) => setUserPropsForm((p) => (p ? { ...p, profilePath: e.target.value } : p))}
                          style={{ width: '100%', minWidth: 0, boxSizing: 'border-box', height: '22px', padding: '0 6px', border: '1px solid #9CA3AF', fontSize: '12px' }}
                        />
                      </div>
                      <div style={{ display: 'grid', gridTemplateColumns: '115px minmax(0, 1fr)', alignItems: 'center', gap: '8px' }}>
                        <label htmlFor="opn-prop-script-path">{t('Logon script:', 'Script de logon:')}</label>
                        <input
                          id="opn-prop-script-path"
                          type="text"
                          placeholder="logon.bat"
                          disabled={userPropsSaving}
                          value={userPropsForm.scriptPath}
                          onChange={(e) => setUserPropsForm((p) => (p ? { ...p, scriptPath: e.target.value } : p))}
                          style={{ width: '100%', minWidth: 0, boxSizing: 'border-box', height: '22px', padding: '0 6px', border: '1px solid #9CA3AF', fontSize: '12px' }}
                        />
                      </div>
                    </div>

                    <div style={{ border: '1px solid #D1D5DB', padding: '10px 12px', display: 'flex', flexDirection: 'column', gap: '10px', marginTop: '4px' }}>
                      <span style={{ fontWeight: 600, color: '#111827' }}>{t('Home folder', 'Pasta base')}</span>

                      <div style={{ display: 'grid', gridTemplateColumns: '115px minmax(0, 1fr)', alignItems: 'center', gap: '8px' }}>
                        <label style={{ display: 'flex', alignItems: 'center', gap: '6px', cursor: 'pointer' }}>
                          <input
                            type="radio"
                            name="opn-home-mode"
                            checked={userPropsForm.homeFolderMode === 'local'}
                            disabled={userPropsSaving}
                            onChange={() => setUserPropsForm((p) => (p ? { ...p, homeFolderMode: 'local' } : p))}
                          />
                          <span>{t('Local path:', 'Caminho local:')}</span>
                        </label>
                        <input
                          type="text"
                          disabled={userPropsSaving || userPropsForm.homeFolderMode !== 'local'}
                          value={userPropsForm.homeFolderMode === 'local' ? userPropsForm.homeDirectory : ''}
                          onChange={(e) => setUserPropsForm((p) => (p ? { ...p, homeDirectory: e.target.value } : p))}
                          style={{
                            width: '100%',
                            minWidth: 0,
                            boxSizing: 'border-box',
                            height: '22px',
                            padding: '0 6px',
                            border: '1px solid #9CA3AF',
                            backgroundColor: userPropsForm.homeFolderMode === 'local' ? '#FFFFFF' : '#F3F4F6',
                            fontSize: '12px',
                          }}
                        />
                      </div>

                      <div style={{ display: 'grid', gridTemplateColumns: '115px 68px 34px minmax(0, 1fr)', alignItems: 'center', gap: '6px' }}>
                        <label style={{ display: 'flex', alignItems: 'center', gap: '6px', cursor: 'pointer' }}>
                          <input
                            type="radio"
                            name="opn-home-mode"
                            checked={userPropsForm.homeFolderMode === 'connect'}
                            disabled={userPropsSaving}
                            onChange={() => setUserPropsForm((p) => (p ? { ...p, homeFolderMode: 'connect' } : p))}
                          />
                          <span>{t('Connect:', 'Conectar:')}</span>
                        </label>
                        <select
                          disabled={userPropsSaving || userPropsForm.homeFolderMode !== 'connect'}
                          value={userPropsForm.homeDrive}
                          onChange={(e) => setUserPropsForm((p) => (p ? { ...p, homeDrive: e.target.value } : p))}
                          style={{ height: '22px', border: '1px solid #9CA3AF', fontSize: '12px', backgroundColor: userPropsForm.homeFolderMode === 'connect' ? '#FFFFFF' : '#F3F4F6' }}
                        >
                          {Array.from({ length: 23 }, (_, idx) => `${String.fromCharCode(68 + idx)}:`).map((drv) => (
                            <option key={drv} value={drv}>{drv}</option>
                          ))}
                        </select>
                        <span style={{ textAlign: 'right' }}>{t('To:', 'Para:')}</span>
                        <input
                          type="text"
                          placeholder="\\servidor\home\%username%"
                          disabled={userPropsSaving || userPropsForm.homeFolderMode !== 'connect'}
                          value={userPropsForm.homeFolderMode === 'connect' ? userPropsForm.homeDirectory : ''}
                          onChange={(e) => setUserPropsForm((p) => (p ? { ...p, homeDirectory: e.target.value } : p))}
                          style={{
                            width: '100%',
                            minWidth: 0,
                            boxSizing: 'border-box',
                            height: '22px',
                            padding: '0 6px',
                            border: '1px solid #9CA3AF',
                            backgroundColor: userPropsForm.homeFolderMode === 'connect' ? '#FFFFFF' : '#F3F4F6',
                            fontSize: '12px',
                          }}
                        />
                      </div>
                    </div>
                  </>
                ) : (
                  <>
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '6px', flex: 1 }}>
                      <span>{t('Member of:', 'Membro de:')}</span>
                      <div
                        style={{
                          border: '1px solid #9CA3AF',
                          backgroundColor: '#FFFFFF',
                          height: '195px',
                          overflowY: 'auto',
                        }}
                      >
                        {userPropsForm.memberOfGroups.length === 0 ? (
                          <div style={{ padding: '10px', color: '#6B7280' }}>
                            {t('No group memberships.', 'Nenhuma participação em grupo.')}
                          </div>
                        ) : (
                          userPropsForm.memberOfGroups.map((grp) => {
                            const isSelected = selectedMemberGroupDn.toLowerCase() === grp.dn.toLowerCase();
                            return (
                              <div
                                key={grp.dn}
                                onClick={() => setSelectedMemberGroupDn(grp.dn)}
                                style={{
                                  display: 'flex',
                                  alignItems: 'center',
                                  justifyContent: 'space-between',
                                  gap: '8px',
                                  padding: '4px 8px',
                                  cursor: 'pointer',
                                  backgroundColor: isSelected ? '#CCE8FF' : 'transparent',
                                }}
                              >
                                <span style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
                                  <MmcGroupIcon />
                                  <span>{grp.name}</span>
                                </span>
                                {grp.isPrimary && (
                                  <span style={{ fontSize: '11px', color: '#4B5563' }}>
                                    {t('(Primary)', '(Primário)')}
                                  </span>
                                )}
                              </div>
                            );
                          })
                        )}
                      </div>

                      <div style={{ display: 'flex', gap: '8px', paddingTop: '2px' }}>
                        <button
                          type="button"
                          disabled={userPropsSaving}
                          onClick={() => void openGroupPickerDialog()}
                          style={{
                            minWidth: '84px',
                            height: '23px',
                            fontSize: '12px',
                            backgroundColor: '#E1E1E1',
                            border: '1px solid #ADADAD',
                            color: '#111827',
                            cursor: userPropsSaving ? 'default' : 'pointer',
                          }}
                        >
                          {t('Add...', 'Adicionar...')}
                        </button>
                        <button
                          type="button"
                          disabled={
                            userPropsSaving ||
                            !selectedMemberGroupDn ||
                            Boolean(
                              userPropsForm.memberOfGroups.find(
                                (g) => g.dn.toLowerCase() === selectedMemberGroupDn.toLowerCase() && g.isPrimary
                              )
                            )
                          }
                          onClick={() => {
                            setUserPropsForm((p) =>
                              p
                                ? {
                                    ...p,
                                    memberOfGroups: p.memberOfGroups.filter(
                                      (g) => g.dn.toLowerCase() !== selectedMemberGroupDn.toLowerCase() || g.isPrimary
                                    ),
                                  }
                                : p
                            );
                            setSelectedMemberGroupDn('');
                          }}
                          style={{
                            minWidth: '84px',
                            height: '23px',
                            fontSize: '12px',
                            backgroundColor: '#E1E1E1',
                            border: '1px solid #ADADAD',
                            color: '#111827',
                            cursor: 'pointer',
                          }}
                        >
                          {t('Remove', 'Remover')}
                        </button>
                      </div>

                      <div style={{ height: '1px', backgroundColor: '#D1D5DB', margin: '4px 0' }} />

                      <div style={{ display: 'flex', flexDirection: 'column', gap: '2px', fontSize: '11.5px', color: '#374151' }}>
                        <span>
                          {t('Primary group:', 'Grupo primário:')} <strong>{userPropsForm.primaryGroupName}</strong>
                        </span>
                        <span style={{ color: '#6B7280' }}>
                          {t(
                            'The primary group cannot be removed directly.',
                            'O grupo primário não pode ser removido diretamente.'
                          )}
                        </span>
                      </div>
                    </div>
                  </>
                )
              ) : null}

              {userPropsError && (
                <MessageBar intent="error">
                  <MessageBarBody>{userPropsError}</MessageBarBody>
                </MessageBar>
              )}
            </div>

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px', paddingTop: '2px' }}>
              <button
                type="button"
                disabled={userPropsLoading || userPropsSaving || !userPropsForm}
                onClick={() => void saveUserProperties(true)}
                style={{
                  minWidth: '76px',
                  height: '24px',
                  fontSize: '12px',
                  backgroundColor: '#E1E1E1',
                  border: '1px solid #0078D4',
                  color: '#111827',
                  cursor: userPropsLoading || userPropsSaving ? 'default' : 'pointer',
                }}
              >
                {t('OK', 'OK')}
              </button>
              <button
                type="button"
                disabled={userPropsSaving}
                onClick={() => setUserPropsOpen(false)}
                style={{
                  minWidth: '76px',
                  height: '24px',
                  fontSize: '12px',
                  backgroundColor: '#E1E1E1',
                  border: '1px solid #ADADAD',
                  color: '#111827',
                  cursor: userPropsSaving ? 'default' : 'pointer',
                }}
              >
                {t('Cancel', 'Cancelar')}
              </button>
              <button
                type="button"
                disabled={userPropsLoading || userPropsSaving || !isUserPropsDirty}
                onClick={() => void saveUserProperties(false)}
                style={{
                  minWidth: '76px',
                  height: '24px',
                  fontSize: '12px',
                  backgroundColor: '#E1E1E1',
                  border: isUserPropsDirty && !userPropsSaving ? '1px solid #ADADAD' : '1px solid #CCCCCC',
                  color: isUserPropsDirty && !userPropsSaving ? '#111827' : '#9CA3AF',
                  cursor: isUserPropsDirty && !userPropsSaving ? 'pointer' : 'default',
                }}
              >
                {userPropsSaving ? t('Applying...', 'Aplicando...') : t('Apply', 'Aplicar')}
              </button>
            </div>
          </div>
        </div>
      </DraggableMmcWindow>

      <DraggableMmcWindow
        open={groupPickerOpen}
        width="410px"
        onClose={() => setGroupPickerOpen(false)}
      >
        <div style={{ display: 'flex', flexDirection: 'column', fontFamily: "'Segoe UI', sans-serif" }}>
          <div
            data-mmc-titlebar="true"
            style={{
              height: '30px',
              backgroundColor: '#FFFFFF',
              padding: '0 8px 0 12px',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              fontSize: '12px',
              color: '#111827',
              cursor: 'move',
              userSelect: 'none',
            }}
          >
            <span>{t('Select Groups', 'Selecionar Grupos')}</span>
            <button
              type="button"
              onClick={() => setGroupPickerOpen(false)}
              aria-label={t('Close', 'Fechar')}
              style={{
                width: '28px',
                height: '24px',
                border: 'none',
                backgroundColor: 'transparent',
                cursor: 'pointer',
                fontSize: '15px',
                lineHeight: 1,
                color: '#374151',
              }}
            >
              ×
            </button>
          </div>

          <div style={{ padding: '14px 16px', display: 'flex', flexDirection: 'column', gap: '10px', fontSize: '12px', color: '#111827' }}>
            <input
              type="text"
              placeholder={t('Filter groups...', 'Filtrar grupos...')}
              value={groupPickerSearch}
              onChange={(e) => setGroupPickerSearch(e.target.value)}
              style={{ width: '100%', boxSizing: 'border-box', height: '24px', padding: '0 8px', border: '1px solid #9CA3AF', fontSize: '12px' }}
            />

            <div style={{ border: '1px solid #9CA3AF', height: '210px', overflowY: 'auto', backgroundColor: '#FFFFFF' }}>
              {groupPickerLoading ? (
                <div style={{ padding: '10px', display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <Spinner size="tiny" />
                  <span>{t('Loading groups...', 'Carregando grupos...')}</span>
                </div>
              ) : groupPickerError ? (
                <div style={{ padding: '10px', color: '#B91C1C' }}>{groupPickerError}</div>
              ) : (
                availableGroups
                  .filter((g) => {
                    const q = groupPickerSearch.trim().toLowerCase();
                    const alreadyMember =
                      groupParentPickerMode === 'groupMemberOf'
                        ? groupPropsForm?.memberOfGroups.some((m) => m.dn.toLowerCase() === g.dn.toLowerCase()) ||
                          g.dn.toLowerCase() === groupPropsTargetDn.toLowerCase()
                        : groupParentPickerMode === 'computerMemberOf'
                        ? computerPropsForm?.memberOfGroups.some((m) => m.dn.toLowerCase() === g.dn.toLowerCase())
                        : userPropsForm?.memberOfGroups.some((m) => m.dn.toLowerCase() === g.dn.toLowerCase());
                    if (alreadyMember) return false;
                    if (!q) return true;
                    return g.name.toLowerCase().includes(q) || g.description.toLowerCase().includes(q);
                  })
                  .map((grp) => {
                    const checked = groupPickerSelectedDns.includes(grp.dn);
                    return (
                      <label
                        key={grp.dn}
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          gap: '8px',
                          padding: '5px 8px',
                          cursor: 'pointer',
                          backgroundColor: checked ? '#E8F3FF' : 'transparent',
                        }}
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={(e) => {
                            const nextChecked = e.target.checked;
                            setGroupPickerSelectedDns((prev) =>
                              nextChecked ? [...prev, grp.dn] : prev.filter((d) => d !== grp.dn)
                            );
                          }}
                        />
                        <MmcGroupIcon />
                        <span>{grp.name}</span>
                      </label>
                    );
                  })
              )}
            </div>

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px' }}>
              <button
                type="button"
                disabled={groupPickerSelectedDns.length === 0}
                onClick={() => {
                  const chosen = availableGroups.filter((g) => groupPickerSelectedDns.includes(g.dn));
                  if (groupParentPickerMode === 'groupMemberOf') {
                    setGroupPropsForm((prev) => {
                      if (!prev) return prev;
                      const existingLower = new Set(prev.memberOfGroups.map((m) => m.dn.toLowerCase()));
                      const toAdd = chosen
                        .filter((g) => !existingLower.has(g.dn.toLowerCase()))
                        .map((g) => ({ dn: g.dn, name: g.name, isPrimary: false }));
                      return { ...prev, memberOfGroups: [...prev.memberOfGroups, ...toAdd] };
                    });
                  } else if (groupParentPickerMode === 'computerMemberOf') {
                    setComputerPropsForm((prev) => {
                      if (!prev) return prev;
                      const existingLower = new Set(prev.memberOfGroups.map((m) => m.dn.toLowerCase()));
                      const toAdd = chosen
                        .filter((g) => !existingLower.has(g.dn.toLowerCase()))
                        .map((g) => ({ dn: g.dn, name: g.name, isPrimary: false }));
                      return { ...prev, memberOfGroups: [...prev.memberOfGroups, ...toAdd] };
                    });
                  } else {
                    setUserPropsForm((prev) => {
                      if (!prev) return prev;
                      const existingLower = new Set(prev.memberOfGroups.map((m) => m.dn.toLowerCase()));
                      const toAdd = chosen
                        .filter((g) => !existingLower.has(g.dn.toLowerCase()))
                        .map((g) => ({ dn: g.dn, name: g.name, isPrimary: false }));
                      return { ...prev, memberOfGroups: [...prev.memberOfGroups, ...toAdd] };
                    });
                  }
                  setGroupPickerOpen(false);
                }}
                style={{
                  minWidth: '76px',
                  height: '24px',
                  fontSize: '12px',
                  backgroundColor: '#E1E1E1',
                  border: groupPickerSelectedDns.length > 0 ? '1px solid #0078D4' : '1px solid #CCCCCC',
                  color: groupPickerSelectedDns.length > 0 ? '#111827' : '#9CA3AF',
                  cursor: groupPickerSelectedDns.length > 0 ? 'pointer' : 'default',
                }}
              >
                {t('OK', 'OK')}
              </button>
              <button
                type="button"
                onClick={() => setGroupPickerOpen(false)}
                style={{
                  minWidth: '76px',
                  height: '24px',
                  fontSize: '12px',
                  backgroundColor: '#E1E1E1',
                  border: '1px solid #ADADAD',
                  color: '#111827',
                  cursor: 'pointer',
                }}
              >
                {t('Cancel', 'Cancelar')}
              </button>
            </div>
          </div>
        </div>
      </DraggableMmcWindow>

      <DraggableMmcWindow
        open={logonHoursOpen}
        width="555px"
        onClose={() => setLogonHoursOpen(false)}
      >
        <div style={{ display: 'flex', flexDirection: 'column', fontFamily: "'Segoe UI', sans-serif", userSelect: 'none' }}>
          <div
            data-mmc-titlebar="true"
            style={{
              height: '30px',
              backgroundColor: '#FFFFFF',
              padding: '0 8px 0 12px',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              fontSize: '12px',
              color: '#111827',
              cursor: 'move',
            }}
          >
            <span>
              {t('Logon Hours for', 'Horas de logon para')} {userPropsTitle}
            </span>
            <button
              type="button"
              onClick={() => setLogonHoursOpen(false)}
              aria-label={t('Close', 'Fechar')}
              style={{
                width: '28px',
                height: '24px',
                border: 'none',
                backgroundColor: 'transparent',
                cursor: 'pointer',
                fontSize: '15px',
                lineHeight: 1,
                color: '#374151',
              }}
            >
              ×
            </button>
          </div>

          <div style={{ padding: '12px 14px', backgroundColor: '#F0F0F0', display: 'flex', flexDirection: 'column', gap: '10px', fontSize: '12px', color: '#111827' }}>
            <div style={{ display: 'flex', gap: '14px', alignItems: 'flex-start' }}>
              {/* Grade 7x24 */}
              <div style={{ display: 'flex', flexDirection: 'column', flex: 1 }}>
                {/* Ícones Sol / Lua e marcações de hora */}
                <div style={{ display: 'flex', alignItems: 'flex-end', marginLeft: '94px', marginBottom: '2px' }}>
                  <div style={{ width: '100%', display: 'flex', flexDirection: 'column' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: '12px', padding: '0 1px' }}>
                      <span title="00:00">◐</span>
                      <span title="12:00" style={{ color: '#D97706' }}>☀</span>
                      <span title="24:00">◐</span>
                    </div>
                    <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '10.5px', color: '#374151', letterSpacing: '-0.2px' }}>
                      <span>0</span>
                      <span>2</span>
                      <span>4</span>
                      <span>6</span>
                      <span>8</span>
                      <span>10</span>
                      <span>12</span>
                      <span>14</span>
                      <span>16</span>
                      <span>18</span>
                      <span>20</span>
                      <span>22</span>
                      <span>0</span>
                    </div>
                  </div>
                </div>

                {/* Linha Tudo + cabeçalho de horas */}
                <div style={{ display: 'grid', gridTemplateColumns: '94px repeat(24, 13px)', alignItems: 'stretch' }}>
                  <button
                    type="button"
                    onClick={() => setLogonHoursSel({ startDay: 0, startHour: 0, endDay: 6, endHour: 23 })}
                    style={{
                      height: '22px',
                      fontSize: '11.5px',
                      backgroundColor: '#E5E7EB',
                      border: '1px solid #9CA3AF',
                      color: '#111827',
                      cursor: 'pointer',
                    }}
                  >
                    {t('All', 'Tudo')}
                  </button>
                  {Array.from({ length: 24 }, (_, h) => (
                    <button
                      key={`hdr-${h}`}
                      type="button"
                      title={`${String(h).padStart(2, '0')}:00`}
                      onClick={() => setLogonHoursSel({ startDay: 0, startHour: h, endDay: 6, endHour: h })}
                      style={{
                        height: '22px',
                        padding: 0,
                        backgroundColor: '#E5E7EB',
                        border: '1px solid #B0B5BD',
                        borderLeft: h === 0 ? '1px solid #9CA3AF' : 'none',
                        cursor: 'pointer',
                      }}
                    />
                  ))}
                </div>

                {/* 7 dias x 24 horas */}
                {(() => {
                  const days =
                    t('lang', 'pt') === 'lang'
                      ? ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']
                      : ['domingo', 'segunda-feira', 'terça-feira', 'quarta-feira', 'quinta-feira', 'sexta-feira', 'sábado'];
                  const minDay = Math.min(logonHoursSel.startDay, logonHoursSel.endDay);
                  const maxDay = Math.max(logonHoursSel.startDay, logonHoursSel.endDay);
                  const minHour = Math.min(logonHoursSel.startHour, logonHoursSel.endHour);
                  const maxHour = Math.max(logonHoursSel.startHour, logonHoursSel.endHour);

                  return days.map((dayLabel, d) => (
                    <div
                      key={dayLabel}
                      style={{ display: 'grid', gridTemplateColumns: '94px repeat(24, 13px)', alignItems: 'stretch' }}
                    >
                      <button
                        type="button"
                        onClick={() => setLogonHoursSel({ startDay: d, startHour: 0, endDay: d, endHour: 23 })}
                        style={{
                          height: '22px',
                          fontSize: '11.5px',
                          backgroundColor: '#E5E7EB',
                          border: '1px solid #9CA3AF',
                          borderTop: 'none',
                          color: '#111827',
                          cursor: 'pointer',
                          textAlign: 'center',
                          padding: '0 4px',
                        }}
                      >
                        {dayLabel}
                      </button>
                      {Array.from({ length: 24 }, (_, h) => {
                        const allowed = logonHoursDraft[d * 24 + h];
                        const inSel = d >= minDay && d <= maxDay && h >= minHour && h <= maxHour;
                        return (
                          <div
                            key={`cell-${d}-${h}`}
                            onPointerDown={(e) => {
                              e.preventDefault();
                              setLogonHoursDragging(true);
                              setLogonHoursSel({ startDay: d, startHour: h, endDay: d, endHour: h });
                            }}
                            onPointerEnter={() => {
                              if (!logonHoursDragging) return;
                              setLogonHoursSel((prev) => ({ ...prev, endDay: d, endHour: h }));
                            }}
                            style={{
                              height: '22px',
                              boxSizing: 'border-box',
                              backgroundColor: allowed ? '#0000FF' : '#FFFFFF',
                              borderRight: '1px solid #C0C0C0',
                              borderBottom: '1px solid #C0C0C0',
                              borderTop: inSel && d === minDay ? '2px dotted #000000' : undefined,
                              borderLeft: inSel && h === minHour ? '2px dotted #000000' : undefined,
                              outline: inSel ? '1px solid rgba(255,255,255,0.65)' : undefined,
                              outlineOffset: '-2px',
                              cursor: 'crosshair',
                            }}
                          />
                        );
                      })}
                    </div>
                  ));
                })()}
              </div>

              {/* Coluna direita: OK, Cancelar e Rádios Logon permitido / negado */}
              <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', minWidth: '118px', paddingTop: '24px' }}>
                <button
                  type="button"
                  onClick={() => {
                    setUserPropsForm((prev) => (prev ? { ...prev, logonHours: [...logonHoursDraft] } : prev));
                    setLogonHoursOpen(false);
                  }}
                  style={{
                    height: '24px',
                    fontSize: '12px',
                    backgroundColor: '#E1E1E1',
                    border: '1px solid #0078D4',
                    color: '#111827',
                    cursor: 'pointer',
                  }}
                >
                  {t('OK', 'OK')}
                </button>
                <button
                  type="button"
                  onClick={() => setLogonHoursOpen(false)}
                  style={{
                    height: '24px',
                    fontSize: '12px',
                    backgroundColor: '#E1E1E1',
                    border: '1px solid #ADADAD',
                    color: '#111827',
                    cursor: 'pointer',
                  }}
                >
                  {t('Cancel', 'Cancelar')}
                </button>

                <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', marginTop: '22px' }}>
                  <label style={{ display: 'flex', alignItems: 'center', gap: '6px', cursor: 'pointer' }}>
                    <span style={{ display: 'inline-block', width: '9px', height: '20px', backgroundColor: '#0000FF', border: '1px solid #6B7280' }} />
                    <input
                      type="radio"
                      name="opn-logon-mode"
                      checked={logonHoursMode === 'allow'}
                      onClick={() => applyModeToLogonSelection('allow')}
                      onChange={() => {
                        setLogonHoursMode('allow');
                        applyModeToLogonSelection('allow');
                      }}
                    />
                    <span>{t('Logon Permitted', 'Logon permitido')}</span>
                  </label>
                  <label style={{ display: 'flex', alignItems: 'center', gap: '6px', cursor: 'pointer' }}>
                    <span style={{ display: 'inline-block', width: '9px', height: '20px', backgroundColor: '#FFFFFF', border: '1px solid #6B7280' }} />
                    <input
                      type="radio"
                      name="opn-logon-mode"
                      checked={logonHoursMode === 'deny'}
                      onClick={() => applyModeToLogonSelection('deny')}
                      onChange={() => {
                        setLogonHoursMode('deny');
                        applyModeToLogonSelection('deny');
                      }}
                    />
                    <span>{t('Logon Denied', 'Logon negado')}</span>
                  </label>
                </div>
              </div>
            </div>

            <div style={{ fontSize: '12px', color: '#111827', paddingTop: '2px' }}>
              {formatLogonHoursSelectionText()}
            </div>
          </div>
        </div>
      </DraggableMmcWindow>

      <DraggableMmcWindow
        open={ouPropsOpen}
        width="410px"
        onClose={() => {
          if (!ouPropsSaving) setOuPropsOpen(false);
        }}
      >
        <div style={{ display: 'flex', flexDirection: 'column', fontFamily: "'Segoe UI', sans-serif" }}>
          <div
            data-mmc-titlebar="true"
            style={{
              height: '30px',
              backgroundColor: '#FFFFFF',
              padding: '0 8px 0 12px',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              fontSize: '12px',
              color: '#111827',
              cursor: 'move',
              userSelect: 'none',
            }}
          >
            <span>
              {t('Properties of', 'Propriedades de')} {ouPropsTitle}
            </span>
            <button
              type="button"
              disabled={ouPropsSaving}
              onClick={() => setOuPropsOpen(false)}
              aria-label={t('Close', 'Fechar')}
              style={{
                width: '28px',
                height: '24px',
                border: 'none',
                backgroundColor: 'transparent',
                cursor: ouPropsSaving ? 'default' : 'pointer',
                fontSize: '15px',
                lineHeight: 1,
                color: '#374151',
              }}
            >
              ×
            </button>
          </div>

          <div style={{ padding: '8px 12px 12px', backgroundColor: '#F0F0F0', display: 'flex', flexDirection: 'column', gap: '8px' }}>
            <div style={{ display: 'flex', alignItems: 'flex-end', gap: '2px', borderBottom: '1px solid #D1D5DB', paddingLeft: '2px' }}>
              <button
                type="button"
                style={{
                  padding: '4px 12px',
                  fontSize: '12px',
                  border: '1px solid #D1D5DB',
                  borderBottom: '1px solid #FFFFFF',
                  backgroundColor: '#FFFFFF',
                  color: '#111827',
                  marginBottom: '-1px',
                  cursor: 'default',
                }}
              >
                {t('General', 'Geral')}
              </button>
            </div>

            <div
              style={{
                backgroundColor: '#FFFFFF',
                border: '1px solid #D1D5DB',
                borderTop: 'none',
                marginTop: '-8px',
                padding: '14px 16px',
                display: 'flex',
                flexDirection: 'column',
                gap: '10px',
                fontSize: '12px',
                color: '#111827',
              }}
            >
              {ouPropsLoading ? (
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px', padding: '12px 0' }}>
                  <Spinner size="tiny" />
                  <span>{t('Loading OU properties...', 'Carregando propriedades da OU...')}</span>
                </div>
              ) : ouPropsForm ? (
                <>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '12px', paddingBottom: '4px' }}>
                    <div style={{ transform: 'scale(1.6)', transformOrigin: 'center', width: '24px', height: '24px', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                      <MmcFolderIcon isOu />
                    </div>
                    <span style={{ fontSize: '13px', fontWeight: 500, color: '#111827' }}>
                      {ouPropsForm.name || ouPropsTitle}
                    </span>
                  </div>

                  <div style={{ height: '1px', backgroundColor: '#D1D5DB' }} />

                  <div style={{ display: 'grid', gridTemplateColumns: '90px minmax(0, 1fr)', alignItems: 'center', gap: '8px' }}>
                    <label htmlFor="opn-ou-prop-name">{t('Name:', 'Nome:')}</label>
                    <input
                      id="opn-ou-prop-name"
                      type="text"
                      maxLength={64}
                      disabled={ouPropsSaving || ouPropsForm.isDomainControllers}
                      value={ouPropsForm.name}
                      onChange={(e) => setOuPropsForm((p) => (p ? { ...p, name: e.target.value } : p))}
                      style={{
                        width: '100%',
                        minWidth: 0,
                        boxSizing: 'border-box',
                        height: '22px',
                        padding: '0 6px',
                        border: '1px solid #9CA3AF',
                        backgroundColor: ouPropsForm.isDomainControllers ? '#F3F4F6' : '#FFFFFF',
                        fontSize: '12px',
                      }}
                    />
                  </div>

                  <div style={{ display: 'grid', gridTemplateColumns: '90px minmax(0, 1fr)', alignItems: 'center', gap: '8px' }}>
                    <label htmlFor="opn-ou-prop-desc">{t('Description:', 'Descrição:')}</label>
                    <input
                      id="opn-ou-prop-desc"
                      type="text"
                      maxLength={256}
                      disabled={ouPropsSaving}
                      value={ouPropsForm.description}
                      onChange={(e) => setOuPropsForm((p) => (p ? { ...p, description: e.target.value } : p))}
                      style={{
                        width: '100%',
                        minWidth: 0,
                        boxSizing: 'border-box',
                        height: '22px',
                        padding: '0 6px',
                        border: '1px solid #9CA3AF',
                        fontSize: '12px',
                      }}
                    />
                  </div>

                  {ouPropsForm.isDomainControllers && (
                    <div style={{ fontSize: '11.5px', color: '#4B5563', paddingTop: '2px' }}>
                      {t(
                        'The Domain Controllers OU cannot be renamed.',
                        'A Unidade Organizacional Domain Controllers não pode ser renomeada.'
                      )}
                    </div>
                  )}
                </>
              ) : null}

              {ouPropsError && (
                <MessageBar intent="error">
                  <MessageBarBody>{ouPropsError}</MessageBarBody>
                </MessageBar>
              )}
            </div>

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px', paddingTop: '2px' }}>
              <button
                type="button"
                disabled={ouPropsLoading || ouPropsSaving || !ouPropsForm}
                onClick={() => void saveOuProperties(true)}
                style={{
                  minWidth: '76px',
                  height: '24px',
                  fontSize: '12px',
                  backgroundColor: '#E1E1E1',
                  border: '1px solid #0078D4',
                  color: '#111827',
                  cursor: ouPropsLoading || ouPropsSaving ? 'default' : 'pointer',
                }}
              >
                {t('OK', 'OK')}
              </button>
              <button
                type="button"
                disabled={ouPropsSaving}
                onClick={() => setOuPropsOpen(false)}
                style={{
                  minWidth: '76px',
                  height: '24px',
                  fontSize: '12px',
                  backgroundColor: '#E1E1E1',
                  border: '1px solid #ADADAD',
                  color: '#111827',
                  cursor: ouPropsSaving ? 'default' : 'pointer',
                }}
              >
                {t('Cancel', 'Cancelar')}
              </button>
              <button
                type="button"
                disabled={ouPropsLoading || ouPropsSaving || !isOuPropsDirty}
                onClick={() => void saveOuProperties(false)}
                style={{
                  minWidth: '76px',
                  height: '24px',
                  fontSize: '12px',
                  backgroundColor: '#E1E1E1',
                  border: isOuPropsDirty && !ouPropsSaving ? '1px solid #ADADAD' : '1px solid #CCCCCC',
                  color: isOuPropsDirty && !ouPropsSaving ? '#111827' : '#9CA3AF',
                  cursor: isOuPropsDirty && !ouPropsSaving ? 'pointer' : 'default',
                }}
              >
                {ouPropsSaving ? t('Applying...', 'Aplicando...') : t('Apply', 'Aplicar')}
              </button>
            </div>
          </div>
        </div>
      </DraggableMmcWindow>

      <DraggableMmcWindow
        open={resetPwdTarget !== null}
        width="400px"
        onClose={() => {
          if (!resetPwdSubmitting) {
            setResetPwdValue('');
            setResetPwdConfirm('');
            setResetPwdTarget(null);
          }
        }}
      >
        {resetPwdTarget && (
          <div style={{ display: 'flex', flexDirection: 'column', fontFamily: "'Segoe UI', sans-serif" }}>
            <div
              data-mmc-titlebar="true"
              style={{
                height: '30px',
                backgroundColor: '#FFFFFF',
                padding: '0 8px 0 12px',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                fontSize: '12px',
                color: '#111827',
                cursor: 'move',
                userSelect: 'none',
              }}
            >
              <span>{t('Reset Password', 'Redefinir Senha')}</span>
              <button
                type="button"
                disabled={resetPwdSubmitting}
                onClick={() => {
                  setResetPwdValue('');
                  setResetPwdConfirm('');
                  setResetPwdTarget(null);
                }}
                aria-label={t('Close', 'Fechar')}
                style={{
                  width: '28px',
                  height: '24px',
                  border: 'none',
                  backgroundColor: 'transparent',
                  cursor: resetPwdSubmitting ? 'default' : 'pointer',
                  fontSize: '15px',
                  lineHeight: 1,
                  color: '#374151',
                }}
              >
                ×
              </button>
            </div>

            <div style={{ padding: '16px 18px', display: 'flex', flexDirection: 'column', gap: '12px', fontSize: '12px', color: '#111827' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                <MmcUserIcon size={24} />
                <div>
                  <div style={{ fontWeight: 600 }}>{resetPwdTarget.name}</div>
                  <div style={{ fontSize: '11px', color: '#4B5563', wordBreak: 'break-all' }}>
                    {resetPwdTarget.dn}
                  </div>
                </div>
              </div>

              {resetPwdTarget.isProtected ? (
                <div
                  style={{
                    border: '1px solid #D1D5DB',
                    backgroundColor: '#FFFFFF',
                    padding: '10px 12px',
                    color: '#374151',
                    lineHeight: 1.45,
                  }}
                >
                  {t(
                    'This protected or built-in account cannot have its password reset from this interface.',
                    'Esta conta protegida ou interna não pode ter a senha redefinida por esta interface.'
                  )}
                </div>
              ) : (
                <>
                  <div style={{ display: 'grid', gridTemplateColumns: '118px minmax(0, 1fr)', alignItems: 'center', gap: '8px' }}>
                    <label htmlFor="opn-reset-pwd">{t('New password:', 'Nova senha:')}</label>
                    <input
                      id="opn-reset-pwd"
                      type="password"
                      autoComplete="new-password"
                      disabled={resetPwdSubmitting}
                      value={resetPwdValue}
                      onChange={(e) => setResetPwdValue(e.target.value)}
                      style={{ width: '100%', minWidth: 0, boxSizing: 'border-box', height: '22px', padding: '0 6px', border: '1px solid #9CA3AF', fontSize: '12px' }}
                    />
                  </div>

                  <div style={{ display: 'grid', gridTemplateColumns: '118px minmax(0, 1fr)', alignItems: 'center', gap: '8px' }}>
                    <label htmlFor="opn-reset-pwd-confirm">{t('Confirm password:', 'Confirmar senha:')}</label>
                    <input
                      id="opn-reset-pwd-confirm"
                      type="password"
                      autoComplete="new-password"
                      disabled={resetPwdSubmitting}
                      value={resetPwdConfirm}
                      onChange={(e) => setResetPwdConfirm(e.target.value)}
                      style={{ width: '100%', minWidth: 0, boxSizing: 'border-box', height: '22px', padding: '0 6px', border: '1px solid #9CA3AF', fontSize: '12px' }}
                    />
                  </div>

                  <div style={{ display: 'flex', flexDirection: 'column', gap: '6px', paddingTop: '2px' }}>
                    <label style={{ display: 'flex', alignItems: 'center', gap: '6px', cursor: 'pointer' }}>
                      <input
                        type="checkbox"
                        disabled={resetPwdSubmitting}
                        checked={resetPwdMustChange}
                        onChange={(e) => setResetPwdMustChange(e.target.checked)}
                      />
                      <span>{t('User must change password at next logon', 'O usuário deve alterar a senha no próximo logon')}</span>
                    </label>
                    <label style={{ display: 'flex', alignItems: 'center', gap: '6px', cursor: 'pointer' }}>
                      <input
                        type="checkbox"
                        disabled={resetPwdSubmitting}
                        checked={resetPwdUnlock}
                        onChange={(e) => setResetPwdUnlock(e.target.checked)}
                      />
                      <span>{t("Unlock the user's account", 'Desbloquear a conta do usuário')}</span>
                    </label>
                  </div>
                </>
              )}

              {resetPwdError && (
                <MessageBar intent="error">
                  <MessageBarBody>{resetPwdError}</MessageBarBody>
                </MessageBar>
              )}

              <div style={{ height: '1px', backgroundColor: '#D1D5DB', marginTop: '2px' }} />

              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px' }}>
                <button
                  type="button"
                  disabled={resetPwdSubmitting || resetPwdTarget.isProtected}
                  onClick={() => void handleConfirmResetPassword()}
                  style={{
                    minWidth: '80px',
                    height: '24px',
                    fontSize: '12px',
                    backgroundColor: '#E1E1E1',
                    border:
                      resetPwdSubmitting || resetPwdTarget.isProtected
                        ? '1px solid #CCCCCC'
                        : '1px solid #0078D4',
                    color:
                      resetPwdSubmitting || resetPwdTarget.isProtected
                        ? '#9CA3AF'
                        : '#111827',
                    cursor:
                      resetPwdSubmitting || resetPwdTarget.isProtected
                        ? 'default'
                        : 'pointer',
                  }}
                >
                  {resetPwdSubmitting ? t('Saving...', 'Salvando...') : t('OK', 'OK')}
                </button>
                <button
                  type="button"
                  disabled={resetPwdSubmitting}
                  onClick={() => {
                    setResetPwdValue('');
                    setResetPwdConfirm('');
                    setResetPwdTarget(null);
                  }}
                  style={{
                    minWidth: '80px',
                    height: '24px',
                    fontSize: '12px',
                    backgroundColor: '#E1E1E1',
                    border: '1px solid #ADADAD',
                    color: '#111827',
                    cursor: resetPwdSubmitting ? 'default' : 'pointer',
                  }}
                >
                  {t('Cancel', 'Cancelar')}
                </button>
              </div>
            </div>
          </div>
        )}
      </DraggableMmcWindow>

      <DraggableMmcWindow
        open={createDialog !== null}
        width={createDialog === 'user' ? '452px' : '410px'}
        onClose={() => {
          if (!ouSubmitting && !userSubmitting) setCreateDialog(null);
        }}
      >
          {createDialog === 'user' ? (
            <div style={{ display: 'flex', flexDirection: 'column', fontFamily: "'Segoe UI', sans-serif" }}>
              {/* Barra de título estilo Windows Server */}
              <div
                data-mmc-titlebar="true"
                style={{
                  height: '30px',
                  backgroundColor: '#FFFFFF',
                  padding: '0 8px 0 12px',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  fontSize: '12px',
                  color: '#111827',
                  cursor: 'move',
                  userSelect: 'none',
                }}
              >
                <span>
                  {userCopyTemplate
                    ? t('Copy Object - User', 'Copiar Objeto - Usuário')
                    : t('New Object - User', 'Novo Objeto - Usuário')}
                </span>
                <button
                  type="button"
                  disabled={userSubmitting}
                  onClick={() => setCreateDialog(null)}
                  aria-label={t('Close', 'Fechar')}
                  style={{
                    width: '28px',
                    height: '24px',
                    border: 'none',
                    backgroundColor: 'transparent',
                    cursor: userSubmitting ? 'default' : 'pointer',
                    fontSize: '15px',
                    lineHeight: 1,
                    color: '#374151',
                  }}
                >
                  ×
                </button>
              </div>

              <div style={{ padding: '14px 18px 16px', display: 'flex', flexDirection: 'column', gap: '12px' }}>
                {/* Cabeçalho com ícone e Create in */}
                <div style={{ display: 'flex', alignItems: 'center', gap: '14px' }}>
                  <img
                    src="/icons/Identity/user-add.svg"
                    alt=""
                    style={{ width: '32px', height: '32px', objectFit: 'contain' }}
                  />
                  <div style={{ fontSize: '12px', color: '#111827', display: 'flex', gap: '14px', minWidth: 0 }}>
                    <span style={{ flexShrink: 0 }}>{t('Create in:', 'Criar em:')}</span>
                    <span style={{ fontWeight: 400, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                      {userParentLabel}
                    </span>
                  </div>
                </div>

                <div style={{ height: '1px', backgroundColor: '#D1D5DB' }} />

                {userCopyTemplate && (
                  <div
                    style={{
                      backgroundColor: '#F3F4F6',
                      border: '1px solid #D1D5DB',
                      padding: '6px 10px',
                      fontSize: '11.5px',
                      color: '#374151',
                      lineHeight: 1.4,
                    }}
                  >
                    {t(
                      `Template: ${userCopyTemplate.name} (${userCopyTemplate.memberOfDns.length} group(s), logon hours, profile & account options inherited).`,
                      `Modelo: ${userCopyTemplate.name} (${userCopyTemplate.memberOfDns.length} grupo(s), horário de logon, perfil e opções de conta herdados).`
                    )}
                  </div>
                )}

                {userStep === 1 ? (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', fontSize: '12px', color: '#111827' }}>
                    <div style={{ display: 'grid', gridTemplateColumns: '112px 1fr 48px 54px', alignItems: 'center', gap: '8px' }}>
                      <label htmlFor="opn-user-first">{t('First name:', 'Nome:')}</label>
                      <input
                        id="opn-user-first"
                        type="text"
                        value={userFirstName}
                        autoFocus
                        onChange={(e) => {
                          const val = e.target.value;
                          setUserFirstName(val);
                          if (!userFullNameTouched) {
                            setUserFullName(composeUserFullName(val, userInitials, userLastName));
                          }
                        }}
                        style={{ height: '22px', padding: '2px 6px', fontSize: '12px', border: '1px solid #8D8D8D', backgroundColor: '#FFFFFF', color: '#111827', outline: 'none' }}
                      />
                      <label htmlFor="opn-user-initials" style={{ textAlign: 'right' }}>{t('Initials:', 'Iniciais:')}</label>
                      <input
                        id="opn-user-initials"
                        type="text"
                        maxLength={6}
                        value={userInitials}
                        onChange={(e) => {
                          const val = e.target.value;
                          setUserInitials(val);
                          if (!userFullNameTouched) {
                            setUserFullName(composeUserFullName(userFirstName, val, userLastName));
                          }
                        }}
                        style={{ height: '22px', padding: '2px 6px', fontSize: '12px', border: '1px solid #8D8D8D', backgroundColor: '#FFFFFF', color: '#111827', outline: 'none' }}
                      />
                    </div>

                    <div style={{ display: 'grid', gridTemplateColumns: '112px 1fr', alignItems: 'center', gap: '8px' }}>
                      <label htmlFor="opn-user-last">{t('Last name:', 'Sobrenome:')}</label>
                      <input
                        id="opn-user-last"
                        type="text"
                        value={userLastName}
                        onChange={(e) => {
                          const val = e.target.value;
                          setUserLastName(val);
                          if (!userFullNameTouched) {
                            setUserFullName(composeUserFullName(userFirstName, userInitials, val));
                          }
                        }}
                        style={{ height: '22px', padding: '2px 6px', fontSize: '12px', border: '1px solid #8D8D8D', backgroundColor: '#FFFFFF', color: '#111827', outline: 'none' }}
                      />
                    </div>

                    <div style={{ display: 'grid', gridTemplateColumns: '112px 1fr', alignItems: 'center', gap: '8px' }}>
                      <label htmlFor="opn-user-full">{t('Full name:', 'Nome completo:')}</label>
                      <input
                        id="opn-user-full"
                        type="text"
                        value={userFullName}
                        onChange={(e) => {
                          setUserFullNameTouched(true);
                          setUserFullName(e.target.value);
                        }}
                        style={{ height: '22px', padding: '2px 6px', fontSize: '12px', border: '1px solid #8D8D8D', backgroundColor: '#FFFFFF', color: '#111827', outline: 'none' }}
                      />
                    </div>

                    <div style={{ display: 'flex', flexDirection: 'column', gap: '4px', marginTop: '6px' }}>
                      <label htmlFor="opn-user-logon">{t('User logon name:', 'Nome de logon do usuário:')}</label>
                      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px' }}>
                        <input
                          id="opn-user-logon"
                          type="text"
                          value={userLogonName}
                          onChange={(e) => {
                            const val = e.target.value;
                            setUserLogonName(val);
                            setUserError(null);
                            if (!userSamTouched) {
                              setUserSamName(val.replace(/[^a-zA-Z0-9._-]/g, '').slice(0, 20));
                            }
                          }}
                          style={{ height: '22px', padding: '2px 6px', fontSize: '12px', border: '1px solid #0078D4', backgroundColor: '#FFFFFF', color: '#111827', outline: 'none' }}
                        />
                        <div
                          style={{
                            height: '22px',
                            padding: '2px 6px',
                            fontSize: '12px',
                            border: '1px solid #ADADAD',
                            backgroundColor: '#E5E7EB',
                            color: '#111827',
                            display: 'flex',
                            alignItems: 'center',
                            overflow: 'hidden',
                            textOverflow: 'ellipsis',
                            whiteSpace: 'nowrap',
                          }}
                        >
                          @{domainName}
                        </div>
                      </div>
                    </div>

                    <div style={{ display: 'flex', flexDirection: 'column', gap: '4px', marginTop: '4px' }}>
                      <label htmlFor="opn-user-sam">
                        {t('User logon name (pre-Windows 2000):', 'Nome de logon do usuário (anterior ao Windows 2000):')}
                      </label>
                      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px' }}>
                        <div
                          style={{
                            height: '22px',
                            padding: '2px 6px',
                            fontSize: '12px',
                            border: '1px solid #ADADAD',
                            backgroundColor: '#E5E7EB',
                            color: '#111827',
                            display: 'flex',
                            alignItems: 'center',
                          }}
                        >
                          {netbiosName}\
                        </div>
                        <input
                          id="opn-user-sam"
                          type="text"
                          maxLength={20}
                          value={userSamName}
                          onChange={(e) => {
                            setUserSamTouched(true);
                            setUserSamName(e.target.value.slice(0, 20));
                            setUserError(null);
                          }}
                          style={{ height: '22px', padding: '2px 6px', fontSize: '12px', border: '1px solid #8D8D8D', backgroundColor: '#FFFFFF', color: '#111827', outline: 'none' }}
                        />
                      </div>
                    </div>
                  </div>
                ) : (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '10px', fontSize: '12px', color: '#111827' }}>
                    <div style={{ display: 'grid', gridTemplateColumns: '132px 1fr', alignItems: 'center', gap: '8px' }}>
                      <label htmlFor="opn-user-pwd">{t('Password:', 'Senha:')}</label>
                      <input
                        id="opn-user-pwd"
                        type="password"
                        autoFocus
                        disabled={userSubmitting}
                        value={userPassword}
                        onChange={(e) => {
                          setUserPassword(e.target.value);
                          setUserError(null);
                        }}
                        style={{ height: '22px', padding: '2px 6px', fontSize: '12px', border: '1px solid #0078D4', backgroundColor: '#FFFFFF', color: '#111827', outline: 'none' }}
                      />
                    </div>
                    <div style={{ display: 'grid', gridTemplateColumns: '132px 1fr', alignItems: 'center', gap: '8px' }}>
                      <label htmlFor="opn-user-pwd2">{t('Confirm password:', 'Confirmar senha:')}</label>
                      <input
                        id="opn-user-pwd2"
                        type="password"
                        disabled={userSubmitting}
                        value={userConfirmPassword}
                        onChange={(e) => {
                          setUserConfirmPassword(e.target.value);
                          setUserError(null);
                        }}
                        style={{ height: '22px', padding: '2px 6px', fontSize: '12px', border: '1px solid #8D8D8D', backgroundColor: '#FFFFFF', color: '#111827', outline: 'none' }}
                      />
                    </div>

                    <div style={{ display: 'flex', flexDirection: 'column', gap: '6px', marginTop: '4px' }}>
                      <label style={{ display: 'inline-flex', alignItems: 'center', gap: '7px', cursor: 'pointer' }}>
                        <input
                          type="checkbox"
                          checked={userMustChangePwd}
                          disabled={userSubmitting || userCannotChangePwd || userPwdNeverExpires}
                          onChange={(e) => setUserMustChangePwd(e.target.checked)}
                          style={{ margin: 0 }}
                        />
                        <span>{t('User must change password at next logon', 'O usuário deve alterar a senha no próximo logon')}</span>
                      </label>
                      <label style={{ display: 'inline-flex', alignItems: 'center', gap: '7px', cursor: 'pointer' }}>
                        <input
                          type="checkbox"
                          checked={userCannotChangePwd}
                          disabled={userSubmitting}
                          onChange={(e) => {
                            const checked = e.target.checked;
                            setUserCannotChangePwd(checked);
                            if (checked) setUserMustChangePwd(false);
                          }}
                          style={{ margin: 0 }}
                        />
                        <span>{t('User cannot change password', 'O usuário não pode alterar a senha')}</span>
                      </label>
                      <label style={{ display: 'inline-flex', alignItems: 'center', gap: '7px', cursor: 'pointer' }}>
                        <input
                          type="checkbox"
                          checked={userPwdNeverExpires}
                          disabled={userSubmitting}
                          onChange={(e) => {
                            const checked = e.target.checked;
                            setUserPwdNeverExpires(checked);
                            if (checked) setUserMustChangePwd(false);
                          }}
                          style={{ margin: 0 }}
                        />
                        <span>{t('Password never expires', 'A senha nunca expira')}</span>
                      </label>
                      <label style={{ display: 'inline-flex', alignItems: 'center', gap: '7px', cursor: 'pointer' }}>
                        <input
                          type="checkbox"
                          checked={userAccountDisabled}
                          disabled={userSubmitting}
                          onChange={(e) => setUserAccountDisabled(e.target.checked)}
                          style={{ margin: 0 }}
                        />
                        <span>{t('Account is disabled', 'A conta está desabilitada')}</span>
                      </label>
                    </div>
                  </div>
                )}

                {userError && (
                  <MessageBar intent="error" style={{ maxWidth: '100%' }}>
                    <MessageBarBody style={{ whiteSpace: 'normal', wordBreak: 'break-word', overflowWrap: 'anywhere' }}>
                      {userError}
                    </MessageBarBody>
                  </MessageBar>
                )}

                <div style={{ height: '1px', backgroundColor: '#D1D5DB', marginTop: '6px' }} />

                <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px' }}>
                  <button
                    type="button"
                    disabled={userStep === 1 || userSubmitting}
                    onClick={() => {
                      setUserError(null);
                      setUserStep(1);
                    }}
                    style={{
                      minWidth: '76px',
                      height: '24px',
                      fontSize: '12px',
                      backgroundColor: '#E1E1E1',
                      border: '1px solid #ADADAD',
                      color: userStep === 1 || userSubmitting ? '#9CA3AF' : '#111827',
                      cursor: userStep === 1 || userSubmitting ? 'default' : 'pointer',
                    }}
                  >
                    &lt; {t('Back', 'Voltar')}
                  </button>
                  {userStep === 1 ? (
                    <button
                      type="button"
                      disabled={!(userSamName.trim() || userLogonName.trim())}
                      onClick={() => {
                        if (!(userFullName.trim() || userFirstName.trim() || userLastName.trim() || userLogonName.trim())) {
                          setUserError(t('Provide at least a name and logon name.', 'Informe pelo menos o nome e o logon do usuário.'));
                          return;
                        }
                        if (!userFullName.trim()) {
                          setUserFullName(userLogonName.trim() || userSamName.trim());
                        }
                        setUserError(null);
                        setUserStep(2);
                      }}
                      style={{
                        minWidth: '76px',
                        height: '24px',
                        fontSize: '12px',
                        backgroundColor: '#E1E1E1',
                        border: !(userSamName.trim() || userLogonName.trim()) ? '1px solid #CCCCCC' : '1px solid #0078D4',
                        color: !(userSamName.trim() || userLogonName.trim()) ? '#9CA3AF' : '#111827',
                        cursor: !(userSamName.trim() || userLogonName.trim()) ? 'default' : 'pointer',
                      }}
                    >
                      {t('Next', 'Avançar')} &gt;
                    </button>
                  ) : (
                    <button
                      type="button"
                      disabled={userSubmitting || !userPassword}
                      onClick={() => void handleCreateUserSubmit()}
                      style={{
                        minWidth: '76px',
                        height: '24px',
                        fontSize: '12px',
                        backgroundColor: '#E1E1E1',
                        border: userSubmitting || !userPassword ? '1px solid #CCCCCC' : '1px solid #0078D4',
                        color: userSubmitting || !userPassword ? '#9CA3AF' : '#111827',
                        cursor: userSubmitting || !userPassword ? 'default' : 'pointer',
                      }}
                    >
                      {userSubmitting ? t('Creating...', 'Criando...') : t('Finish', 'Concluir')}
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={userSubmitting}
                    onClick={() => setCreateDialog(null)}
                    style={{
                      minWidth: '76px',
                      height: '24px',
                      fontSize: '12px',
                      backgroundColor: '#E1E1E1',
                      border: '1px solid #ADADAD',
                      color: '#111827',
                      cursor: userSubmitting ? 'default' : 'pointer',
                    }}
                  >
                    {t('Cancel', 'Cancelar')}
                  </button>
                </div>
              </div>
            </div>
          ) : createDialog === 'ou' ? (
            <div style={{ display: 'flex', flexDirection: 'column', fontFamily: "'Segoe UI', sans-serif" }}>
              {/* Barra de título estilo Windows Server */}
              <div
                data-mmc-titlebar="true"
                style={{
                  height: '30px',
                  backgroundColor: '#FFFFFF',
                  padding: '0 8px 0 12px',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  fontSize: '12px',
                  color: '#111827',
                  cursor: 'move',
                  userSelect: 'none',
                }}
              >
                <span>
                  {t('New Object - Organizational Unit', 'Novo Objeto - Unidade Organizacional')}
                </span>
                <button
                  type="button"
                  disabled={ouSubmitting}
                  onClick={() => setCreateDialog(null)}
                  aria-label={t('Close', 'Fechar')}
                  style={{
                    width: '28px',
                    height: '24px',
                    border: 'none',
                    backgroundColor: 'transparent',
                    cursor: ouSubmitting ? 'default' : 'pointer',
                    fontSize: '15px',
                    lineHeight: 1,
                    color: '#374151',
                  }}
                >
                  ×
                </button>
              </div>

              {/* Corpo da janela */}
              <div style={{ padding: '14px 18px 16px', display: 'flex', flexDirection: 'column', gap: '12px' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '14px' }}>
                  <div style={{ transform: 'scale(1.75)', transformOrigin: 'left center', width: '28px', height: '28px', display: 'flex', alignItems: 'center' }}>
                    <MmcFolderIcon isOu />
                  </div>
                  <div style={{ fontSize: '12px', color: '#111827', display: 'flex', gap: '14px' }}>
                    <span>{t('Create in:', 'Criar em:')}</span>
                    <span style={{ fontWeight: 400 }}>{ouParentLabel}</span>
                  </div>
                </div>

                <div style={{ height: '1px', backgroundColor: '#D1D5DB' }} />

                <div style={{ display: 'flex', flexDirection: 'column', gap: '5px' }}>
                  <label htmlFor="opn-ou-name-input" style={{ fontSize: '12px', color: '#111827' }}>
                    {t('Name:', 'Nome:')}
                  </label>
                  <input
                    id="opn-ou-name-input"
                    type="text"
                    value={ouName}
                    onChange={(e) => setOuName(e.target.value)}
                    autoFocus
                    disabled={ouSubmitting}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && ouName.trim()) {
                        void handleCreateOuSubmit();
                      }
                    }}
                    style={{
                      width: '100%',
                      boxSizing: 'border-box',
                      height: '24px',
                      padding: '2px 6px',
                      fontSize: '12px',
                      color: '#111827',
                      backgroundColor: '#FFFFFF',
                      border: '1px solid #0078D4',
                      outline: 'none',
                    }}
                  />
                </div>

                <label
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '7px',
                    fontSize: '12px',
                    color: '#111827',
                    cursor: ouSubmitting ? 'default' : 'pointer',
                    userSelect: 'none',
                  }}
                >
                  <input
                    type="checkbox"
                    checked={ouProtectDeletion}
                    disabled={ouSubmitting}
                    onChange={(e) => setOuProtectDeletion(e.target.checked)}
                    style={{ width: '13px', height: '13px', accentColor: '#111827', margin: 0 }}
                  />
                  <span>
                    {t(
                      'Protect container from accidental deletion',
                      'Proteger contêiner contra exclusão acidental'
                    )}
                  </span>
                </label>

                {ouError && (
                  <MessageBar intent="error">
                    <MessageBarBody>{ouError}</MessageBarBody>
                  </MessageBar>
                )}

                <div style={{ height: '1px', backgroundColor: '#D1D5DB', marginTop: '14px' }} />

                <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px' }}>
                  <button
                    type="button"
                    disabled={!ouName.trim() || ouSubmitting}
                    onClick={() => void handleCreateOuSubmit()}
                    style={{
                      minWidth: '76px',
                      height: '24px',
                      fontSize: '12px',
                      backgroundColor: '#E1E1E1',
                      border: !ouName.trim() || ouSubmitting ? '1px solid #CCCCCC' : '1px solid #0078D4',
                      color: !ouName.trim() || ouSubmitting ? '#9CA3AF' : '#111827',
                      cursor: !ouName.trim() || ouSubmitting ? 'default' : 'pointer',
                    }}
                  >
                    {ouSubmitting ? t('Creating...', 'Criando...') : 'OK'}
                  </button>
                  <button
                    type="button"
                    disabled={ouSubmitting}
                    onClick={() => setCreateDialog(null)}
                    style={{
                      minWidth: '76px',
                      height: '24px',
                      fontSize: '12px',
                      backgroundColor: '#E1E1E1',
                      border: '1px solid #ADADAD',
                      color: '#111827',
                      cursor: ouSubmitting ? 'default' : 'pointer',
                    }}
                  >
                    {t('Cancel', 'Cancelar')}
                  </button>
                </div>
              </div>
            </div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', fontFamily: "'Segoe UI', sans-serif" }}>
              <div
                data-mmc-titlebar="true"
                style={{
                  height: '30px',
                  backgroundColor: '#FFFFFF',
                  padding: '0 8px 0 12px',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  fontSize: '12px',
                  color: '#111827',
                  cursor: 'move',
                  userSelect: 'none',
                }}
              >
                <span>{t('New Object - Group', 'Novo Objeto - Grupo')}</span>
                <button
                  type="button"
                  disabled={groupSubmitting}
                  onClick={() => setCreateDialog(null)}
                  aria-label={t('Close', 'Fechar')}
                  style={{
                    width: '28px',
                    height: '24px',
                    border: 'none',
                    backgroundColor: 'transparent',
                    cursor: groupSubmitting ? 'default' : 'pointer',
                    fontSize: '15px',
                    lineHeight: 1,
                    color: '#374151',
                  }}
                >
                  ×
                </button>
              </div>
              <div style={{ padding: '14px 18px 16px', fontSize: '12px', color: '#111827', display: 'flex', flexDirection: 'column', gap: '12px' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '14px' }}>
                  <div style={{ transform: 'scale(1.6)', transformOrigin: 'center', width: '24px', height: '24px', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                    <MmcGroupIcon />
                  </div>
                  <div style={{ fontSize: '12px', color: '#111827', display: 'flex', gap: '10px', minWidth: 0 }}>
                    <span style={{ flexShrink: 0 }}>{t('Create in:', 'Criar em:')}</span>
                    <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                      {groupParentLabel}
                    </span>
                  </div>
                </div>

                <div style={{ height: '1px', backgroundColor: '#D1D5DB' }} />

                <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                  <label htmlFor="opn-group-name">{t('Group name:', 'Nome do grupo:')}</label>
                  <input
                    id="opn-group-name"
                    type="text"
                    maxLength={64}
                    disabled={groupSubmitting}
                    value={groupName}
                    onChange={(e) => {
                      const val = e.target.value;
                      setGroupName(val);
                      setGroupError(null);
                      if (!groupSamTouched) {
                        setGroupSamName(val.slice(0, 64));
                      }
                    }}
                    style={{ width: '100%', boxSizing: 'border-box', height: '22px', padding: '0 6px', border: '1px solid #9CA3AF', fontSize: '12px' }}
                  />
                </div>

                <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                  <label htmlFor="opn-group-sam">{t('Group name (pre-Windows 2000):', 'Nome do grupo (anterior ao Windows 2000):')}</label>
                  <input
                    id="opn-group-sam"
                    type="text"
                    maxLength={64}
                    disabled={groupSubmitting}
                    value={groupSamName}
                    onChange={(e) => {
                      setGroupSamTouched(true);
                      setGroupSamName(e.target.value);
                      setGroupError(null);
                    }}
                    style={{ width: '100%', boxSizing: 'border-box', height: '22px', padding: '0 6px', border: '1px solid #9CA3AF', fontSize: '12px' }}
                  />
                </div>

                <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                  <label htmlFor="opn-group-desc">{t('Description:', 'Descrição:')}</label>
                  <input
                    id="opn-group-desc"
                    type="text"
                    maxLength={256}
                    disabled={groupSubmitting}
                    value={groupDescription}
                    onChange={(e) => setGroupDescription(e.target.value)}
                    style={{ width: '100%', boxSizing: 'border-box', height: '22px', padding: '0 6px', border: '1px solid #9CA3AF', fontSize: '12px' }}
                  />
                </div>

                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px', marginTop: '2px' }}>
                  <div style={{ border: '1px solid #D1D5DB', padding: '8px 10px', display: 'flex', flexDirection: 'column', gap: '6px' }}>
                    <span style={{ fontWeight: 600, color: '#111827' }}>{t('Group scope', 'Escopo do grupo')}</span>
                    <label style={{ display: 'flex', alignItems: 'center', gap: '6px', cursor: 'pointer' }}>
                      <input
                        type="radio"
                        name="opn-group-scope"
                        disabled={groupSubmitting}
                        checked={groupScope === 'Domain'}
                        onChange={() => setGroupScope('Domain')}
                      />
                      <span>{t('Domain local', 'Local de domínio')}</span>
                    </label>
                    <label style={{ display: 'flex', alignItems: 'center', gap: '6px', cursor: 'pointer' }}>
                      <input
                        type="radio"
                        name="opn-group-scope"
                        disabled={groupSubmitting}
                        checked={groupScope === 'Global'}
                        onChange={() => setGroupScope('Global')}
                      />
                      <span>{t('Global', 'Global')}</span>
                    </label>
                    <label style={{ display: 'flex', alignItems: 'center', gap: '6px', cursor: 'pointer' }}>
                      <input
                        type="radio"
                        name="opn-group-scope"
                        disabled={groupSubmitting}
                        checked={groupScope === 'Universal'}
                        onChange={() => setGroupScope('Universal')}
                      />
                      <span>{t('Universal', 'Universal')}</span>
                    </label>
                  </div>

                  <div style={{ border: '1px solid #D1D5DB', padding: '8px 10px', display: 'flex', flexDirection: 'column', gap: '6px' }}>
                    <span style={{ fontWeight: 600, color: '#111827' }}>{t('Group type', 'Tipo de grupo')}</span>
                    <label style={{ display: 'flex', alignItems: 'center', gap: '6px', cursor: 'pointer' }}>
                      <input
                        type="radio"
                        name="opn-group-type"
                        disabled={groupSubmitting}
                        checked={groupType === 'Security'}
                        onChange={() => setGroupType('Security')}
                      />
                      <span>{t('Security', 'Segurança')}</span>
                    </label>
                    <label style={{ display: 'flex', alignItems: 'center', gap: '6px', cursor: 'pointer' }}>
                      <input
                        type="radio"
                        name="opn-group-type"
                        disabled={groupSubmitting}
                        checked={groupType === 'Distribution'}
                        onChange={() => setGroupType('Distribution')}
                      />
                      <span>{t('Distribution', 'Distribuição')}</span>
                    </label>
                  </div>
                </div>

                {groupError && (
                  <MessageBar intent="error" style={{ maxWidth: '100%' }}>
                    <MessageBarBody style={{ whiteSpace: 'normal', wordBreak: 'break-word', overflowWrap: 'anywhere' }}>
                      {groupError}
                    </MessageBarBody>
                  </MessageBar>
                )}

                <div style={{ height: '1px', backgroundColor: '#D1D5DB', marginTop: '2px' }} />

                <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px' }}>
                  <button
                    type="button"
                    disabled={groupSubmitting || !groupName.trim()}
                    onClick={() => void handleCreateGroupSubmit()}
                    style={{
                      minWidth: '76px',
                      height: '24px',
                      fontSize: '12px',
                      backgroundColor: '#E1E1E1',
                      border: !groupSubmitting && groupName.trim() ? '1px solid #0078D4' : '1px solid #CCCCCC',
                      color: !groupSubmitting && groupName.trim() ? '#111827' : '#9CA3AF',
                      cursor: !groupSubmitting && groupName.trim() ? 'pointer' : 'default',
                    }}
                  >
                    {groupSubmitting ? t('Creating...', 'Criando...') : t('OK', 'OK')}
                  </button>
                  <button
                    type="button"
                    disabled={groupSubmitting}
                    onClick={() => setCreateDialog(null)}
                    style={{
                      minWidth: '76px',
                      height: '24px',
                      fontSize: '12px',
                      backgroundColor: '#E1E1E1',
                      border: '1px solid #ADADAD',
                      color: '#111827',
                      cursor: groupSubmitting ? 'default' : 'pointer',
                    }}
                  >
                    {t('Cancel', 'Cancelar')}
                  </button>
                </div>
              </div>
            </div>
          )}
      </DraggableMmcWindow>

      <DraggableMmcWindow
        open={groupPropsOpen}
        width="430px"
        onClose={() => {
          if (!groupPropsSaving) setGroupPropsOpen(false);
        }}
      >
        <div style={{ display: 'flex', flexDirection: 'column', fontFamily: "'Segoe UI', sans-serif" }}>
          <div
            data-mmc-titlebar="true"
            style={{
              height: '30px',
              backgroundColor: '#FFFFFF',
              padding: '0 8px 0 12px',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              fontSize: '12px',
              color: '#111827',
              cursor: 'move',
              userSelect: 'none',
            }}
          >
            <span>
              {t('Properties of', 'Propriedades de')} {groupPropsTitle}
            </span>
            <button
              type="button"
              disabled={groupPropsSaving}
              onClick={() => setGroupPropsOpen(false)}
              aria-label={t('Close', 'Fechar')}
              style={{
                width: '28px',
                height: '24px',
                border: 'none',
                backgroundColor: 'transparent',
                cursor: groupPropsSaving ? 'default' : 'pointer',
                fontSize: '15px',
                lineHeight: 1,
                color: '#374151',
              }}
            >
              ×
            </button>
          </div>

          <div style={{ padding: '8px 12px 12px', backgroundColor: '#F0F0F0', display: 'flex', flexDirection: 'column', gap: '8px' }}>
            <div style={{ display: 'flex', alignItems: 'flex-end', gap: '2px', borderBottom: '1px solid #D1D5DB', paddingLeft: '2px' }}>
              <button
                type="button"
                onClick={() => setGroupPropsTab('general')}
                style={{
                  padding: '4px 12px',
                  fontSize: '12px',
                  border: '1px solid #D1D5DB',
                  borderBottom: groupPropsTab === 'general' ? '1px solid #FFFFFF' : '1px solid #D1D5DB',
                  backgroundColor: groupPropsTab === 'general' ? '#FFFFFF' : '#E5E7EB',
                  color: '#111827',
                  marginBottom: '-1px',
                  cursor: 'pointer',
                }}
              >
                {t('General', 'Geral')}
              </button>
              <button
                type="button"
                onClick={() => setGroupPropsTab('members')}
                style={{
                  padding: '4px 12px',
                  fontSize: '12px',
                  border: '1px solid #D1D5DB',
                  borderBottom: groupPropsTab === 'members' ? '1px solid #FFFFFF' : '1px solid #D1D5DB',
                  backgroundColor: groupPropsTab === 'members' ? '#FFFFFF' : '#E5E7EB',
                  color: '#111827',
                  marginBottom: '-1px',
                  cursor: 'pointer',
                }}
              >
                {t('Members', 'Membros')}
              </button>
              <button
                type="button"
                onClick={() => setGroupPropsTab('memberOf')}
                style={{
                  padding: '4px 12px',
                  fontSize: '12px',
                  border: '1px solid #D1D5DB',
                  borderBottom: groupPropsTab === 'memberOf' ? '1px solid #FFFFFF' : '1px solid #D1D5DB',
                  backgroundColor: groupPropsTab === 'memberOf' ? '#FFFFFF' : '#E5E7EB',
                  color: '#111827',
                  marginBottom: '-1px',
                  cursor: 'pointer',
                }}
              >
                {t('Member Of', 'Membro de')}
              </button>
            </div>

            <div
              style={{
                backgroundColor: '#FFFFFF',
                border: '1px solid #D1D5DB',
                borderTop: 'none',
                marginTop: '-8px',
                padding: '14px 16px',
                minHeight: '300px',
                display: 'flex',
                flexDirection: 'column',
                gap: '10px',
                fontSize: '12px',
                color: '#111827',
              }}
            >
              {groupPropsLoading ? (
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px', padding: '12px 0' }}>
                  <Spinner size="tiny" />
                  <span>{t('Loading group properties...', 'Carregando propriedades do grupo...')}</span>
                </div>
              ) : groupPropsForm ? (
                groupPropsTab === 'general' ? (
                  <>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '12px', paddingBottom: '6px' }}>
                      <div style={{ transform: 'scale(1.6)', transformOrigin: 'center', width: '24px', height: '24px', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                        <MmcGroupIcon />
                      </div>
                      <span style={{ fontSize: '13px', fontWeight: 500, color: '#111827' }}>
                        {groupPropsForm.name || groupPropsTitle}
                      </span>
                    </div>

                    <div style={{ height: '1px', backgroundColor: '#D1D5DB' }} />

                    <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                      <label htmlFor="opn-gprop-sam">{t('Group name (pre-Windows 2000):', 'Nome do grupo (anterior ao Windows 2000):')}</label>
                      <input
                        id="opn-gprop-sam"
                        type="text"
                        maxLength={64}
                        disabled={groupPropsSaving || groupPropsForm.isSystemGroup}
                        value={groupPropsForm.samAccountName}
                        onChange={(e) => setGroupPropsForm((p) => (p ? { ...p, samAccountName: e.target.value } : p))}
                        style={{
                          width: '100%',
                          boxSizing: 'border-box',
                          height: '22px',
                          padding: '0 6px',
                          border: '1px solid #9CA3AF',
                          backgroundColor: groupPropsForm.isSystemGroup ? '#F3F4F6' : '#FFFFFF',
                          fontSize: '12px',
                        }}
                      />
                    </div>

                    <div style={{ display: 'grid', gridTemplateColumns: '85px minmax(0, 1fr)', alignItems: 'center', gap: '8px' }}>
                      <label htmlFor="opn-gprop-desc">{t('Description:', 'Descrição:')}</label>
                      <input
                        id="opn-gprop-desc"
                        type="text"
                        disabled={groupPropsSaving}
                        value={groupPropsForm.description}
                        onChange={(e) => setGroupPropsForm((p) => (p ? { ...p, description: e.target.value } : p))}
                        style={{ width: '100%', minWidth: 0, boxSizing: 'border-box', height: '22px', padding: '0 6px', border: '1px solid #9CA3AF', fontSize: '12px' }}
                      />
                    </div>

                    <div style={{ display: 'grid', gridTemplateColumns: '85px minmax(0, 1fr)', alignItems: 'center', gap: '8px' }}>
                      <label htmlFor="opn-gprop-email">{t('E-mail:', 'E-mail:')}</label>
                      <input
                        id="opn-gprop-email"
                        type="text"
                        disabled={groupPropsSaving}
                        value={groupPropsForm.email}
                        onChange={(e) => setGroupPropsForm((p) => (p ? { ...p, email: e.target.value } : p))}
                        style={{ width: '100%', minWidth: 0, boxSizing: 'border-box', height: '22px', padding: '0 6px', border: '1px solid #9CA3AF', fontSize: '12px' }}
                      />
                    </div>

                    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px', marginTop: '4px' }}>
                      <div style={{ border: '1px solid #D1D5DB', padding: '8px 10px', display: 'flex', flexDirection: 'column', gap: '4px', color: '#4B5563' }}>
                        <span style={{ fontWeight: 600, color: '#111827' }}>{t('Group scope', 'Escopo do grupo')}</span>
                        <span>
                          {groupPropsForm.groupScope === 'Domain'
                            ? t('Domain local', 'Local de domínio')
                            : groupPropsForm.groupScope}
                        </span>
                      </div>
                      <div style={{ border: '1px solid #D1D5DB', padding: '8px 10px', display: 'flex', flexDirection: 'column', gap: '4px', color: '#4B5563' }}>
                        <span style={{ fontWeight: 600, color: '#111827' }}>{t('Group type', 'Tipo de grupo')}</span>
                        <span>
                          {groupPropsForm.groupType === 'Security'
                            ? t('Security', 'Segurança')
                            : t('Distribution', 'Distribuição')}
                        </span>
                      </div>
                    </div>
                  </>
                ) : groupPropsTab === 'members' ? (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', flex: 1 }}>
                    <span>{t('Members:', 'Membros:')}</span>
                    <div style={{ border: '1px solid #9CA3AF', backgroundColor: '#FFFFFF', height: '205px', overflowY: 'auto' }}>
                      {groupPropsForm.members.length === 0 ? (
                        <div style={{ padding: '10px', color: '#6B7280' }}>
                          {t('No direct members in this group.', 'Nenhum membro direto neste grupo.')}
                        </div>
                      ) : (
                        groupPropsForm.members.map((m) => {
                          const isSelected = selectedGroupMemberDn.toLowerCase() === m.dn.toLowerCase();
                          return (
                            <div
                              key={m.dn}
                              onClick={() => setSelectedGroupMemberDn(m.dn)}
                              style={{
                                display: 'flex',
                                alignItems: 'center',
                                justifyContent: 'space-between',
                                gap: '8px',
                                padding: '4px 8px',
                                cursor: 'pointer',
                                backgroundColor: isSelected ? '#CCE8FF' : 'transparent',
                              }}
                            >
                              <span style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
                                {renderAdObjectIcon(m.type)}
                                <span>{m.name}</span>
                              </span>
                              <span style={{ fontSize: '11px', color: '#6B7280' }}>{m.samAccountName}</span>
                            </div>
                          );
                        })
                      )}
                    </div>

                    <div style={{ display: 'flex', gap: '8px' }}>
                      <button
                        type="button"
                        disabled={groupPropsSaving}
                        onClick={() => void openMemberPickerDialog()}
                        style={{
                          minWidth: '84px',
                          height: '23px',
                          fontSize: '12px',
                          backgroundColor: '#E1E1E1',
                          border: '1px solid #ADADAD',
                          color: '#111827',
                          cursor: groupPropsSaving ? 'default' : 'pointer',
                        }}
                      >
                        {t('Add...', 'Adicionar...')}
                      </button>
                      <button
                        type="button"
                        disabled={groupPropsSaving || !selectedGroupMemberDn}
                        onClick={() => {
                          setGroupPropsForm((p) =>
                            p
                              ? {
                                  ...p,
                                  members: p.members.filter(
                                    (m) => m.dn.toLowerCase() !== selectedGroupMemberDn.toLowerCase()
                                  ),
                                }
                              : p
                          );
                          setSelectedGroupMemberDn('');
                        }}
                        style={{
                          minWidth: '84px',
                          height: '23px',
                          fontSize: '12px',
                          backgroundColor: '#E1E1E1',
                          border: '1px solid #ADADAD',
                          color: '#111827',
                          cursor: groupPropsSaving || !selectedGroupMemberDn ? 'default' : 'pointer',
                        }}
                      >
                        {t('Remove', 'Remover')}
                      </button>
                    </div>
                  </div>
                ) : (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', flex: 1 }}>
                    <span>{t('Member of:', 'Membro de:')}</span>
                    <div style={{ border: '1px solid #9CA3AF', backgroundColor: '#FFFFFF', height: '205px', overflowY: 'auto' }}>
                      {groupPropsForm.memberOfGroups.length === 0 ? (
                        <div style={{ padding: '10px', color: '#6B7280' }}>
                          {t('This group is not a member of any other group.', 'Este grupo não pertence a nenhum outro grupo.')}
                        </div>
                      ) : (
                        groupPropsForm.memberOfGroups.map((grp) => {
                          const isSelected = selectedGroupMemberOfDn.toLowerCase() === grp.dn.toLowerCase();
                          return (
                            <div
                              key={grp.dn}
                              onClick={() => setSelectedGroupMemberOfDn(grp.dn)}
                              style={{
                                display: 'flex',
                                alignItems: 'center',
                                gap: '6px',
                                padding: '4px 8px',
                                cursor: 'pointer',
                                backgroundColor: isSelected ? '#CCE8FF' : 'transparent',
                              }}
                            >
                              <MmcGroupIcon />
                              <span>{grp.name}</span>
                            </div>
                          );
                        })
                      )}
                    </div>

                    <div style={{ display: 'flex', gap: '8px' }}>
                      <button
                        type="button"
                        disabled={groupPropsSaving}
                        onClick={() => void openGroupPickerDialog('groupMemberOf')}
                        style={{
                          minWidth: '84px',
                          height: '23px',
                          fontSize: '12px',
                          backgroundColor: '#E1E1E1',
                          border: '1px solid #ADADAD',
                          color: '#111827',
                          cursor: groupPropsSaving ? 'default' : 'pointer',
                        }}
                      >
                        {t('Add...', 'Adicionar...')}
                      </button>
                      <button
                        type="button"
                        disabled={groupPropsSaving || !selectedGroupMemberOfDn}
                        onClick={() => {
                          setGroupPropsForm((p) =>
                            p
                              ? {
                                  ...p,
                                  memberOfGroups: p.memberOfGroups.filter(
                                    (g) => g.dn.toLowerCase() !== selectedGroupMemberOfDn.toLowerCase()
                                  ),
                                }
                              : p
                          );
                          setSelectedGroupMemberOfDn('');
                        }}
                        style={{
                          minWidth: '84px',
                          height: '23px',
                          fontSize: '12px',
                          backgroundColor: '#E1E1E1',
                          border: '1px solid #ADADAD',
                          color: '#111827',
                          cursor: groupPropsSaving || !selectedGroupMemberOfDn ? 'default' : 'pointer',
                        }}
                      >
                        {t('Remove', 'Remover')}
                      </button>
                    </div>
                  </div>
                )
              ) : null}

              {groupPropsError && (
                <MessageBar intent="error" style={{ maxWidth: '100%' }}>
                  <MessageBarBody style={{ whiteSpace: 'normal', wordBreak: 'break-word', overflowWrap: 'anywhere' }}>
                    {groupPropsError}
                  </MessageBarBody>
                </MessageBar>
              )}
            </div>

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px', paddingTop: '2px' }}>
              <button
                type="button"
                disabled={groupPropsLoading || groupPropsSaving || !groupPropsForm}
                onClick={() => void saveGroupProperties(true)}
                style={{
                  minWidth: '76px',
                  height: '24px',
                  fontSize: '12px',
                  backgroundColor: '#E1E1E1',
                  border: '1px solid #0078D4',
                  color: '#111827',
                  cursor: groupPropsLoading || groupPropsSaving ? 'default' : 'pointer',
                }}
              >
                {t('OK', 'OK')}
              </button>
              <button
                type="button"
                disabled={groupPropsSaving}
                onClick={() => setGroupPropsOpen(false)}
                style={{
                  minWidth: '76px',
                  height: '24px',
                  fontSize: '12px',
                  backgroundColor: '#E1E1E1',
                  border: '1px solid #ADADAD',
                  color: '#111827',
                  cursor: groupPropsSaving ? 'default' : 'pointer',
                }}
              >
                {t('Cancel', 'Cancelar')}
              </button>
              <button
                type="button"
                disabled={groupPropsLoading || groupPropsSaving || !isGroupPropsDirty}
                onClick={() => void saveGroupProperties(false)}
                style={{
                  minWidth: '76px',
                  height: '24px',
                  fontSize: '12px',
                  backgroundColor: '#E1E1E1',
                  border: isGroupPropsDirty && !groupPropsSaving ? '1px solid #ADADAD' : '1px solid #CCCCCC',
                  color: isGroupPropsDirty && !groupPropsSaving ? '#111827' : '#9CA3AF',
                  cursor: isGroupPropsDirty && !groupPropsSaving ? 'pointer' : 'default',
                }}
              >
                {groupPropsSaving ? t('Applying...', 'Aplicando...') : t('Apply', 'Aplicar')}
              </button>
            </div>
          </div>
        </div>
      </DraggableMmcWindow>

      <DraggableMmcWindow
        open={memberPickerOpen}
        width="430px"
        onClose={() => setMemberPickerOpen(false)}
      >
        <div style={{ display: 'flex', flexDirection: 'column', fontFamily: "'Segoe UI', sans-serif" }}>
          <div
            data-mmc-titlebar="true"
            style={{
              height: '30px',
              backgroundColor: '#FFFFFF',
              padding: '0 8px 0 12px',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              fontSize: '12px',
              color: '#111827',
              cursor: 'move',
              userSelect: 'none',
            }}
          >
            <span>{t('Select Users, Computers, or Groups', 'Selecionar Usuários, Computadores ou Grupos')}</span>
            <button
              type="button"
              onClick={() => setMemberPickerOpen(false)}
              aria-label={t('Close', 'Fechar')}
              style={{
                width: '28px',
                height: '24px',
                border: 'none',
                backgroundColor: 'transparent',
                cursor: 'pointer',
                fontSize: '15px',
                lineHeight: 1,
                color: '#374151',
              }}
            >
              ×
            </button>
          </div>

          <div style={{ padding: '14px 16px', display: 'flex', flexDirection: 'column', gap: '10px', fontSize: '12px', color: '#111827' }}>
            <input
              type="text"
              placeholder={t('Filter by name or logon...', 'Filtrar por nome ou logon...')}
              value={memberPickerSearch}
              onChange={(e) => setMemberPickerSearch(e.target.value)}
              style={{ width: '100%', boxSizing: 'border-box', height: '24px', padding: '0 8px', border: '1px solid #9CA3AF', fontSize: '12px' }}
            />

            <div style={{ border: '1px solid #9CA3AF', height: '220px', overflowY: 'auto', backgroundColor: '#FFFFFF' }}>
              {memberPickerLoading ? (
                <div style={{ padding: '10px', display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <Spinner size="tiny" />
                  <span>{t('Loading objects...', 'Carregando objetos...')}</span>
                </div>
              ) : memberPickerError ? (
                <div style={{ padding: '10px', color: '#B91C1C' }}>{memberPickerError}</div>
              ) : (
                availablePrincipals
                  .filter((p) => {
                    if (p.dn.toLowerCase() === groupPropsTargetDn.toLowerCase()) return false;
                    const alreadyMember = groupPropsForm?.members.some(
                      (m) => m.dn.toLowerCase() === p.dn.toLowerCase()
                    );
                    if (alreadyMember) return false;
                    const q = memberPickerSearch.trim().toLowerCase();
                    if (!q) return true;
                    return (
                      p.name.toLowerCase().includes(q) ||
                      p.samAccountName.toLowerCase().includes(q) ||
                      p.type.toLowerCase().includes(q)
                    );
                  })
                  .map((item) => {
                    const checked = memberPickerSelectedDns.includes(item.dn);
                    return (
                      <label
                        key={item.dn}
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          gap: '8px',
                          padding: '5px 8px',
                          cursor: 'pointer',
                          backgroundColor: checked ? '#E8F3FF' : 'transparent',
                        }}
                      >
                        <span style={{ display: 'inline-flex', alignItems: 'center', gap: '8px' }}>
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={(e) => {
                              const nextChecked = e.target.checked;
                              setMemberPickerSelectedDns((prev) =>
                                nextChecked ? [...prev, item.dn] : prev.filter((d) => d !== item.dn)
                              );
                            }}
                          />
                          {renderAdObjectIcon(item.type)}
                          <span>{item.name}</span>
                        </span>
                        <span style={{ fontSize: '11px', color: '#6B7280' }}>{item.samAccountName}</span>
                      </label>
                    );
                  })
              )}
            </div>

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px' }}>
              <button
                type="button"
                disabled={memberPickerSelectedDns.length === 0}
                onClick={() => {
                  const chosen = availablePrincipals.filter((p) => memberPickerSelectedDns.includes(p.dn));
                  setGroupPropsForm((prev) => {
                    if (!prev) return prev;
                    const existingLower = new Set(prev.members.map((m) => m.dn.toLowerCase()));
                    const toAdd = chosen.filter((c) => !existingLower.has(c.dn.toLowerCase()));
                    return { ...prev, members: [...prev.members, ...toAdd] };
                  });
                  setMemberPickerOpen(false);
                }}
                style={{
                  minWidth: '76px',
                  height: '24px',
                  fontSize: '12px',
                  backgroundColor: '#E1E1E1',
                  border: memberPickerSelectedDns.length > 0 ? '1px solid #0078D4' : '1px solid #CCCCCC',
                  color: memberPickerSelectedDns.length > 0 ? '#111827' : '#9CA3AF',
                  cursor: memberPickerSelectedDns.length > 0 ? 'pointer' : 'default',
                }}
              >
                {t('OK', 'OK')}
              </button>
              <button
                type="button"
                onClick={() => setMemberPickerOpen(false)}
                style={{
                  minWidth: '76px',
                  height: '24px',
                  fontSize: '12px',
                  backgroundColor: '#E1E1E1',
                  border: '1px solid #ADADAD',
                  color: '#111827',
                  cursor: 'pointer',
                }}
              >
                {t('Cancel', 'Cancelar')}
              </button>
            </div>
          </div>
        </div>
      </DraggableMmcWindow>

      <DraggableMmcWindow
        open={deleteGroupTarget !== null}
        width="420px"
        onClose={() => {
          if (!deleteGroupSubmitting) setDeleteGroupTarget(null);
        }}
      >
        {deleteGroupTarget && (
          <div style={{ display: 'flex', flexDirection: 'column', fontFamily: "'Segoe UI', sans-serif" }}>
            <div
              data-mmc-titlebar="true"
              style={{
                height: '30px',
                backgroundColor: '#FFFFFF',
                padding: '0 8px 0 12px',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                fontSize: '12px',
                color: '#111827',
                cursor: 'move',
                userSelect: 'none',
              }}
            >
              <span>{t('Active Directory Users and Computers', 'Usuários e Computadores do Active Directory')}</span>
              <button
                type="button"
                disabled={deleteGroupSubmitting}
                onClick={() => setDeleteGroupTarget(null)}
                aria-label={t('Close', 'Fechar')}
                style={{
                  width: '28px',
                  height: '24px',
                  border: 'none',
                  backgroundColor: 'transparent',
                  cursor: deleteGroupSubmitting ? 'default' : 'pointer',
                  fontSize: '15px',
                  lineHeight: 1,
                  color: '#374151',
                }}
              >
                ×
              </button>
            </div>

            <div style={{ padding: '16px 18px', display: 'flex', flexDirection: 'column', gap: '12px' }}>
              <div style={{ display: 'flex', flexDirection: 'column', gap: '6px', fontSize: '12px', color: '#111827', lineHeight: 1.45 }}>
                <div>
                  {t(
                    `Are you sure you want to delete the group "${deleteGroupTarget.name}"?`,
                    `Tem certeza de que deseja excluir o grupo "${deleteGroupTarget.name}"?`
                  )}
                </div>
                <div style={{ color: '#4B5563' }}>
                  {t(
                    'This action is irreversible and will permanently remove this group and its SID from Samba 4 AD DC. Any ACLs or permissions assigned to this group will stop working.',
                    'Esta ação é irreversível e removerá definitivamente este grupo e seu SID do Samba 4 AD DC. Permissões e ACLs vinculadas a ele deixarão de funcionar.'
                  )}
                </div>
              </div>

              {deleteGroupTarget.isProtectedGroup && (
                <div
                  style={{
                    border: '1px solid #D1D5DB',
                    backgroundColor: '#FFFFFF',
                    padding: '10px 12px',
                    fontSize: '12px',
                    color: '#374151',
                  }}
                >
                  {t(
                    'This built-in or system-critical domain group cannot be deleted.',
                    'Este grupo interno ou crítico do domínio não pode ser excluído.'
                  )}
                </div>
              )}

              {deleteGroupError && (
                <MessageBar intent="error" style={{ maxWidth: '100%' }}>
                  <MessageBarBody style={{ whiteSpace: 'normal', wordBreak: 'break-word', overflowWrap: 'anywhere' }}>
                    {deleteGroupError}
                  </MessageBarBody>
                </MessageBar>
              )}

              <div style={{ height: '1px', backgroundColor: '#D1D5DB', marginTop: '4px' }} />

              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px' }}>
                <button
                  type="button"
                  disabled={deleteGroupSubmitting || deleteGroupTarget.isProtectedGroup}
                  onClick={() => void handleConfirmDeleteGroup()}
                  style={{
                    minWidth: '80px',
                    height: '24px',
                    fontSize: '12px',
                    backgroundColor: '#E1E1E1',
                    border:
                      deleteGroupSubmitting || deleteGroupTarget.isProtectedGroup
                        ? '1px solid #CCCCCC'
                        : '1px solid #0078D4',
                    color:
                      deleteGroupSubmitting || deleteGroupTarget.isProtectedGroup
                        ? '#9CA3AF'
                        : '#111827',
                    cursor:
                      deleteGroupSubmitting || deleteGroupTarget.isProtectedGroup
                        ? 'default'
                        : 'pointer',
                  }}
                >
                  {deleteGroupSubmitting ? t('Deleting...', 'Excluindo...') : t('Delete', 'Excluir')}
                </button>
                <button
                  type="button"
                  disabled={deleteGroupSubmitting}
                  onClick={() => setDeleteGroupTarget(null)}
                  style={{
                    minWidth: '80px',
                    height: '24px',
                    fontSize: '12px',
                    backgroundColor: '#E1E1E1',
                    border: '1px solid #ADADAD',
                    color: '#111827',
                    cursor: deleteGroupSubmitting ? 'default' : 'pointer',
                  }}
                >
                  {t('Cancel', 'Cancelar')}
                </button>
              </div>
            </div>
          </div>
        )}
      </DraggableMmcWindow>

      <DraggableMmcWindow
        open={passwordAlertMessage !== null}
        width="400px"
        onClose={() => setPasswordAlertMessage(null)}
      >
        {passwordAlertMessage && (
          <div style={{ display: 'flex', flexDirection: 'column', fontFamily: "'Segoe UI', sans-serif" }}>
            <div
              data-mmc-titlebar="true"
              style={{
                height: '30px',
                backgroundColor: '#FFFFFF',
                padding: '0 8px 0 12px',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                fontSize: '12px',
                color: '#111827',
                cursor: 'move',
                userSelect: 'none',
              }}
            >
              <span>{t('Active Directory Users and Computers', 'Usuários e Computadores do Active Directory')}</span>
              <button
                type="button"
                onClick={() => setPasswordAlertMessage(null)}
                aria-label={t('Close', 'Fechar')}
                style={{
                  width: '28px',
                  height: '24px',
                  border: 'none',
                  backgroundColor: 'transparent',
                  cursor: 'pointer',
                  fontSize: '15px',
                  lineHeight: 1,
                  color: '#374151',
                }}
              >
                ×
              </button>
            </div>

            <div style={{ padding: '16px 18px', display: 'flex', alignItems: 'flex-start', gap: '14px', backgroundColor: '#FFFFFF' }}>
              <svg width="32" height="32" viewBox="0 0 32 32" style={{ flexShrink: 0, marginTop: '2px' }}>
                <circle cx="16" cy="16" r="14" fill="#DC2626" />
                <path d="M11 11l10 10M21 11l-10 10" stroke="#FFFFFF" strokeWidth="2.6" strokeLinecap="round" />
              </svg>
              <div
                style={{
                  fontSize: '12px',
                  color: '#111827',
                  lineHeight: 1.5,
                  whiteSpace: 'normal',
                  wordBreak: 'break-word',
                }}
              >
                {passwordAlertMessage}
              </div>
            </div>

            <div
              style={{
                padding: '10px 18px 12px',
                backgroundColor: '#F0F0F0',
                borderTop: '1px solid #D1D5DB',
                display: 'flex',
                justifyContent: 'flex-end',
              }}
            >
              <button
                type="button"
                onClick={() => setPasswordAlertMessage(null)}
                style={{
                  minWidth: '76px',
                  height: '24px',
                  fontSize: '12px',
                  backgroundColor: '#E1E1E1',
                  border: '1px solid #0078D4',
                  color: '#111827',
                  cursor: 'pointer',
                }}
              >
                {t('OK', 'OK')}
              </button>
            </div>
          </div>
        )}
      </DraggableMmcWindow>

      <DraggableMmcWindow open={Boolean(disableComputerTarget)} width="460px" onClose={() => { if (!disableComputerSubmitting) setDisableComputerTarget(null); }}>
        {disableComputerTarget && (
          <div
            style={{
              width: '460px',
              backgroundColor: '#F0F0F0',
              border: '1px solid #6B7280',
              fontFamily: "'Segoe UI', Tahoma, Geneva, Verdana, sans-serif",
              fontSize: '12px',
              color: '#111827',
            }}
          >
            <div
              data-mmc-drag-handle="true"
              style={{
                height: '30px',
                backgroundColor: '#FFFFFF',
                borderBottom: '1px solid #D1D5DB',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                padding: '0 8px 0 12px',
                cursor: 'move',
                userSelect: 'none',
              }}
            >
              <span>{t('Disable Computer Account', 'Desativar Conta de Computador')}</span>
              <button
                type="button"
                aria-label={t('Close', 'Fechar')}
                disabled={disableComputerSubmitting}
                onClick={() => setDisableComputerTarget(null)}
                style={{
                  width: '22px',
                  height: '22px',
                  border: 'none',
                  backgroundColor: 'transparent',
                  cursor: 'pointer',
                  fontSize: '15px',
                  lineHeight: 1,
                  color: '#374151',
                }}
              >
                ×
              </button>
            </div>
            <div style={{ padding: '16px 18px', backgroundColor: '#FFFFFF', display: 'flex', flexDirection: 'column', gap: '10px' }}>
              <div style={{ display: 'flex', alignItems: 'flex-start', gap: '12px' }}>
                <MmcComputerIcon />
                <div style={{ lineHeight: 1.45 }}>
                  <div style={{ fontWeight: 600, marginBottom: '4px' }}>
                    {t(
                      `Disable computer account "${disableComputerTarget.name}"?`,
                      `Deseja desativar a conta do computador "${disableComputerTarget.name}"?`
                    )}
                  </div>
                  <div style={{ color: '#4B5563' }}>
                    {t(
                      'Disabling this workstation disables the AD account, quarantines its SPNs, and revokes its domain trust password so domain users cannot authenticate on it. When re-enabling later, the workstation will need to rejoin the domain or repair its secure channel.',
                      'Ao desativar esta estação, a conta no AD será bloqueada, seus SPNs serão colocados em quarentena e a chave de confiança do domínio será revogada para impedir novos logons de domínio. Ao reativar futuramente, será necessário reingressar a máquina no domínio ou reparar o canal seguro.'
                    )}
                  </div>
                </div>
              </div>
              {disableComputerTarget.isDomainController && (
                <div style={{ padding: '8px 10px', backgroundColor: '#FEF2F2', border: '1px solid #FCA5A5', color: '#B91C1C' }}>
                  {t(
                    'Domain Controllers cannot be disabled.',
                    'Controladores de Domínio (Domain Controllers) não podem ser desativados.'
                  )}
                </div>
              )}
              {disableComputerError && (
                <div style={{ padding: '8px 10px', backgroundColor: '#FEF2F2', border: '1px solid #FCA5A5', color: '#B91C1C' }}>
                  {disableComputerError}
                </div>
              )}
            </div>
            <div
              style={{
                padding: '10px 18px 12px',
                backgroundColor: '#F0F0F0',
                borderTop: '1px solid #D1D5DB',
                display: 'flex',
                justifyContent: 'flex-end',
                gap: '8px',
              }}
            >
              <button
                type="button"
                disabled={disableComputerSubmitting || disableComputerTarget.isDomainController}
                onClick={() => void handleConfirmDisableComputer()}
                style={{
                  minWidth: '86px',
                  height: '24px',
                  fontSize: '12px',
                  backgroundColor: '#E1E1E1',
                  border: disableComputerTarget.isDomainController ? '1px solid #CCCCCC' : '1px solid #0078D4',
                  color: disableComputerTarget.isDomainController ? '#9CA3AF' : '#111827',
                  cursor: disableComputerSubmitting || disableComputerTarget.isDomainController ? 'default' : 'pointer',
                }}
              >
                {disableComputerSubmitting ? t('Disabling...', 'Desativando...') : t('Disable', 'Desativar')}
              </button>
              <button
                type="button"
                disabled={disableComputerSubmitting}
                onClick={() => setDisableComputerTarget(null)}
                style={{
                  minWidth: '76px',
                  height: '24px',
                  fontSize: '12px',
                  backgroundColor: '#E1E1E1',
                  border: '1px solid #ADADAD',
                  color: '#111827',
                  cursor: 'pointer',
                }}
              >
                {t('Cancel', 'Cancelar')}
              </button>
            </div>
          </div>
        )}
      </DraggableMmcWindow>

      <DraggableMmcWindow open={Boolean(resetComputerTarget)} width="450px" onClose={() => { if (!resetComputerSubmitting) setResetComputerTarget(null); }}>
        {resetComputerTarget && (
          <div
            style={{
              width: '450px',
              backgroundColor: '#F0F0F0',
              border: '1px solid #6B7280',
              boxShadow: '0 10px 28px rgba(0,0,0,0.28)',
              fontFamily: "'Segoe UI', Tahoma, Geneva, Verdana, sans-serif",
              fontSize: '12px',
              color: '#111827',
            }}
          >
            <div
              data-mmc-drag-handle="true"
              style={{
                height: '30px',
                backgroundColor: '#FFFFFF',
                borderBottom: '1px solid #D1D5DB',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                padding: '0 8px 0 12px',
                cursor: 'move',
                userSelect: 'none',
              }}
            >
              <span>{t('Reset Computer Account', 'Redefinir Conta de Computador')}</span>
              <button
                type="button"
                aria-label={t('Close', 'Fechar')}
                disabled={resetComputerSubmitting}
                onClick={() => setResetComputerTarget(null)}
                style={{
                  width: '22px',
                  height: '22px',
                  border: 'none',
                  backgroundColor: 'transparent',
                  cursor: 'pointer',
                  fontSize: '15px',
                  lineHeight: 1,
                  color: '#374151',
                }}
              >
                ×
              </button>
            </div>
            <div style={{ padding: '16px 18px', backgroundColor: '#FFFFFF', display: 'flex', flexDirection: 'column', gap: '10px' }}>
              <div style={{ display: 'flex', alignItems: 'flex-start', gap: '12px' }}>
                <MmcComputerIcon />
                <div style={{ lineHeight: 1.45 }}>
                  <div style={{ fontWeight: 600, marginBottom: '4px' }}>
                    {t(
                      `Reset account "${resetComputerTarget.name}"?`,
                      `Deseja redefinir a conta do computador "${resetComputerTarget.name}"?`
                    )}
                  </div>
                  <div style={{ color: '#4B5563' }}>
                    {t(
                      'Resetting the computer account resets its domain trust password so the workstation can rejoin the domain while preserving its SID, OU, and group memberships. The machine will need to rejoin if it currently holds an active secure channel.',
                      'A redefinição restaura a senha inicial da conta no domínio para permitir novo ingresso mantendo o mesmo SID, OU e participação em grupos. A estação perderá o canal seguro atual até ingressar novamente.'
                    )}
                  </div>
                </div>
              </div>
              {resetComputerTarget.isDomainController && (
                <div style={{ padding: '8px 10px', backgroundColor: '#FEF2F2', border: '1px solid #FCA5A5', color: '#B91C1C' }}>
                  {t(
                    'Domain Controllers cannot be reset.',
                    'Controladores de Domínio (Domain Controllers) não podem ser redefinidos.'
                  )}
                </div>
              )}
              {resetComputerError && (
                <div style={{ padding: '8px 10px', backgroundColor: '#FEF2F2', border: '1px solid #FCA5A5', color: '#B91C1C' }}>
                  {resetComputerError}
                </div>
              )}
            </div>
            <div
              style={{
                padding: '10px 18px 12px',
                backgroundColor: '#F0F0F0',
                borderTop: '1px solid #D1D5DB',
                display: 'flex',
                justifyContent: 'flex-end',
                gap: '8px',
              }}
            >
              <button
                type="button"
                disabled={resetComputerSubmitting || resetComputerTarget.isDomainController}
                onClick={() => void handleConfirmResetComputer()}
                style={{
                  minWidth: '86px',
                  height: '24px',
                  fontSize: '12px',
                  backgroundColor: '#E1E1E1',
                  border: resetComputerTarget.isDomainController ? '1px solid #CCCCCC' : '1px solid #0078D4',
                  color: resetComputerTarget.isDomainController ? '#9CA3AF' : '#111827',
                  cursor: resetComputerSubmitting || resetComputerTarget.isDomainController ? 'default' : 'pointer',
                }}
              >
                {resetComputerSubmitting ? t('Resetting...', 'Redefinindo...') : t('Reset', 'Redefinir')}
              </button>
              <button
                type="button"
                disabled={resetComputerSubmitting}
                onClick={() => setResetComputerTarget(null)}
                style={{
                  minWidth: '76px',
                  height: '24px',
                  fontSize: '12px',
                  backgroundColor: '#E1E1E1',
                  border: '1px solid #ADADAD',
                  color: '#111827',
                  cursor: 'pointer',
                }}
              >
                {t('Cancel', 'Cancelar')}
              </button>
            </div>
          </div>
        )}
      </DraggableMmcWindow>

      <DraggableMmcWindow open={computerPropsOpen} width="480px" onClose={() => { if (!computerPropsSaving) setComputerPropsOpen(false); }}>
        {computerPropsOpen && (
          <div
            style={{
              width: '480px',
              backgroundColor: '#F0F0F0',
              border: '1px solid #6B7280',
              boxShadow: '0 10px 28px rgba(0,0,0,0.28)',
              fontFamily: "'Segoe UI', Tahoma, Geneva, Verdana, sans-serif",
              fontSize: '12px',
              color: '#111827',
              display: 'flex',
              flexDirection: 'column',
            }}
          >
            <div
              data-mmc-drag-handle="true"
              style={{
                height: '30px',
                backgroundColor: '#FFFFFF',
                borderBottom: '1px solid #D1D5DB',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                padding: '0 8px 0 12px',
                cursor: 'move',
                userSelect: 'none',
              }}
            >
              <span>
                {t(`Properties of ${computerPropsTitle}`, `Propriedades de ${computerPropsTitle}`)}
              </span>
              <button
                type="button"
                aria-label={t('Close', 'Fechar')}
                disabled={computerPropsSaving}
                onClick={() => setComputerPropsOpen(false)}
                style={{
                  width: '22px',
                  height: '22px',
                  border: 'none',
                  backgroundColor: 'transparent',
                  cursor: 'pointer',
                  fontSize: '15px',
                  lineHeight: 1,
                  color: '#374151',
                }}
              >
                ×
              </button>
            </div>

            <div style={{ padding: '10px 10px 0', display: 'flex', gap: '2px', borderBottom: '1px solid #D1D5DB', backgroundColor: '#F0F0F0' }}>
              {(
                [
                  { id: 'general', label: t('General', 'Geral') },
                  { id: 'os', label: t('Operating System', 'Sistema Operacional') },
                  { id: 'memberOf', label: t('Member Of', 'Membro de') },
                ] as const
              ).map((tab) => {
                const active = computerPropsTab === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setComputerPropsTab(tab.id)}
                    style={{
                      padding: '5px 12px',
                      fontSize: '12px',
                      border: '1px solid #D1D5DB',
                      borderBottom: active ? '1px solid #FFFFFF' : '1px solid #D1D5DB',
                      backgroundColor: active ? '#FFFFFF' : '#E5E7EB',
                      color: '#111827',
                      marginBottom: active ? '-1px' : '0',
                      cursor: 'pointer',
                    }}
                  >
                    {tab.label}
                  </button>
                );
              })}
            </div>

            <div style={{ padding: '14px 16px', backgroundColor: '#FFFFFF', minHeight: '320px', maxHeight: '420px', overflowY: 'auto' }}>
              {computerPropsLoading ? (
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px', padding: '12px 0' }}>
                  <Spinner size="tiny" />
                  <span>{t('Loading computer properties...', 'Carregando propriedades do computador...')}</span>
                </div>
              ) : !computerPropsForm ? (
                <div style={{ color: '#B91C1C' }}>{computerPropsError || t('Computer details unavailable.', 'Detalhes do computador indisponíveis.')}</div>
              ) : (
                <>
                  {computerPropsError && (
                    <div style={{ marginBottom: '10px', padding: '8px 10px', backgroundColor: '#FEF2F2', border: '1px solid #FCA5A5', color: '#B91C1C' }}>
                      {computerPropsError}
                    </div>
                  )}

                  {computerPropsTab === 'general' && (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '10px', paddingBottom: '8px', borderBottom: '1px solid #E5E7EB' }}>
                        <MmcComputerIcon />
                        <div>
                          <div style={{ fontWeight: 600, fontSize: '13px' }}>{computerPropsForm.name}</div>
                          <div style={{ fontSize: '11px', color: '#4B5563' }}>
                            {computerPropsForm.isDomainController
                              ? t('Domain Controller', 'Controlador de Domínio')
                              : t('Workstation or Server', 'Estação de Trabalho ou Servidor')}
                            {' · '}
                            {computerPropsForm.enabled ? t('Active', 'Ativa') : t('Disabled', 'Desativada')}
                          </div>
                        </div>
                      </div>

                      <div style={{ display: 'grid', gridTemplateColumns: '150px 1fr', alignItems: 'center', gap: '8px' }}>
                        <label>{t('Computer name (pre-Windows 2000):', 'Nome do computador (pré-Windows 2000):')}</label>
                        <input
                          type="text"
                          readOnly
                          value={computerPropsForm.samAccountName}
                          style={{ height: '24px', padding: '0 6px', border: '1px solid #D1D5DB', backgroundColor: '#F3F4F6', color: '#374151' }}
                        />

                        <label>{t('DNS name:', 'Nome DNS:')}</label>
                        <input
                          type="text"
                          readOnly
                          value={computerPropsForm.dnsHostName || '-'}
                          style={{ height: '24px', padding: '0 6px', border: '1px solid #D1D5DB', backgroundColor: '#F3F4F6', color: '#374151' }}
                        />

                        <label>{t('Role:', 'Função:')}</label>
                        <input
                          type="text"
                          readOnly
                          value={
                            computerPropsForm.isDomainController
                              ? t('Domain Controller', 'Controlador de Domínio')
                              : t('Workstation or Server', 'Estação de Trabalho ou Servidor')
                          }
                          style={{ height: '24px', padding: '0 6px', border: '1px solid #D1D5DB', backgroundColor: '#F3F4F6', color: '#374151' }}
                        />

                        <label>{t('Description:', 'Descrição:')}</label>
                        <input
                          type="text"
                          maxLength={256}
                          value={computerPropsForm.description}
                          onChange={(e) =>
                            setComputerPropsForm((prev) => (prev ? { ...prev, description: e.target.value } : prev))
                          }
                          style={{ height: '24px', padding: '0 6px', border: '1px solid #9CA3AF' }}
                        />

                        <label>{t('Location:', 'Localização:')}</label>
                        <input
                          type="text"
                          maxLength={128}
                          value={computerPropsForm.location}
                          onChange={(e) =>
                            setComputerPropsForm((prev) => (prev ? { ...prev, location: e.target.value } : prev))
                          }
                          style={{ height: '24px', padding: '0 6px', border: '1px solid #9CA3AF' }}
                        />
                      </div>
                    </div>
                  )}

                  {computerPropsTab === 'os' && (
                    <div style={{ display: 'grid', gridTemplateColumns: '150px 1fr', alignItems: 'center', gap: '10px' }}>
                      <label>{t('Name:', 'Nome:')}</label>
                      <input
                        type="text"
                        readOnly
                        value={computerPropsForm.operatingSystem || '-'}
                        style={{ height: '24px', padding: '0 6px', border: '1px solid #D1D5DB', backgroundColor: '#F3F4F6', color: '#374151' }}
                      />

                      <label>{t('Version:', 'Versão:')}</label>
                      <input
                        type="text"
                        readOnly
                        value={computerPropsForm.operatingSystemVersion || '-'}
                        style={{ height: '24px', padding: '0 6px', border: '1px solid #D1D5DB', backgroundColor: '#F3F4F6', color: '#374151' }}
                      />

                      <label>{t('Service Pack:', 'Service Pack:')}</label>
                      <input
                        type="text"
                        readOnly
                        value={computerPropsForm.operatingSystemServicePack || '-'}
                        style={{ height: '24px', padding: '0 6px', border: '1px solid #D1D5DB', backgroundColor: '#F3F4F6', color: '#374151' }}
                      />

                      <label>{t('Created:', 'Criado em:')}</label>
                      <input
                        type="text"
                        readOnly
                        value={computerPropsForm.whenCreated || '-'}
                        style={{ height: '24px', padding: '0 6px', border: '1px solid #D1D5DB', backgroundColor: '#F3F4F6', color: '#374151' }}
                      />

                      <label>{t('Modified:', 'Modificado em:')}</label>
                      <input
                        type="text"
                        readOnly
                        value={computerPropsForm.whenChanged || '-'}
                        style={{ height: '24px', padding: '0 6px', border: '1px solid #D1D5DB', backgroundColor: '#F3F4F6', color: '#374151' }}
                      />
                    </div>
                  )}

                  {computerPropsTab === 'memberOf' && (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                      <div style={{ color: '#374151' }}>
                        {t('Member of:', 'Membro de:')}
                      </div>
                      <div style={{ border: '1px solid #9CA3AF', height: '190px', overflowY: 'auto', backgroundColor: '#FFFFFF' }}>
                        {computerPropsForm.memberOfGroups.length === 0 ? (
                          <div style={{ padding: '10px', color: '#6B7280' }}>
                            {t('No groups assigned.', 'Nenhum grupo associado.')}
                          </div>
                        ) : (
                          computerPropsForm.memberOfGroups.map((grp) => {
                            const isSelected = selectedComputerMemberOfDn.toLowerCase() === grp.dn.toLowerCase();
                            return (
                              <div
                                key={grp.dn}
                                onClick={() => setSelectedComputerMemberOfDn(grp.dn)}
                                style={{
                                  display: 'flex',
                                  alignItems: 'center',
                                  justifyContent: 'space-between',
                                  padding: '5px 8px',
                                  cursor: 'pointer',
                                  backgroundColor: isSelected ? '#CCE8FF' : 'transparent',
                                }}
                              >
                                <span style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                                  <MmcGroupIcon />
                                  <span>{grp.name}</span>
                                </span>
                                {grp.isPrimary && (
                                  <span style={{ fontSize: '11px', color: '#6B7280' }}>
                                    {t('Primary group', 'Grupo primário')}
                                  </span>
                                )}
                              </div>
                            );
                          })
                        )}
                      </div>

                      {computerPropsForm.isDomainController && (
                        <div style={{ fontSize: '11px', color: '#B45309' }}>
                          {t(
                            'Group memberships of a Domain Controller cannot be modified here.',
                            'Os grupos de um Controlador de Domínio não podem ser alterados por esta tela.'
                          )}
                        </div>
                      )}

                      <div style={{ display: 'flex', gap: '8px' }}>
                        <button
                          type="button"
                          disabled={computerPropsForm.isDomainController}
                          onClick={() => void openGroupPickerDialog('computerMemberOf')}
                          style={{
                            minWidth: '84px',
                            height: '24px',
                            fontSize: '12px',
                            backgroundColor: '#E1E1E1',
                            border: '1px solid #ADADAD',
                            color: computerPropsForm.isDomainController ? '#9CA3AF' : '#111827',
                            cursor: computerPropsForm.isDomainController ? 'default' : 'pointer',
                          }}
                        >
                          {t('Add...', 'Adicionar...')}
                        </button>
                        <button
                          type="button"
                          disabled={
                            computerPropsForm.isDomainController ||
                            !selectedComputerMemberOfDn ||
                            Boolean(
                              computerPropsForm.memberOfGroups.find(
                                (g) => g.dn.toLowerCase() === selectedComputerMemberOfDn.toLowerCase()
                              )?.isPrimary
                            )
                          }
                          onClick={() => {
                            setComputerPropsForm((prev) =>
                              prev
                                ? {
                                    ...prev,
                                    memberOfGroups: prev.memberOfGroups.filter(
                                      (g) => g.dn.toLowerCase() !== selectedComputerMemberOfDn.toLowerCase()
                                    ),
                                  }
                                : prev
                            );
                            setSelectedComputerMemberOfDn('');
                          }}
                          style={{
                            minWidth: '84px',
                            height: '24px',
                            fontSize: '12px',
                            backgroundColor: '#E1E1E1',
                            border: '1px solid #ADADAD',
                            color:
                              computerPropsForm.isDomainController ||
                              !selectedComputerMemberOfDn ||
                              Boolean(
                                computerPropsForm.memberOfGroups.find(
                                  (g) => g.dn.toLowerCase() === selectedComputerMemberOfDn.toLowerCase()
                                )?.isPrimary
                              )
                                ? '#9CA3AF'
                                : '#111827',
                            cursor: 'pointer',
                          }}
                        >
                          {t('Remove', 'Remover')}
                        </button>
                      </div>
                    </div>
                  )}
                </>
              )}
            </div>

            <div
              style={{
                padding: '10px 16px 12px',
                backgroundColor: '#F0F0F0',
                borderTop: '1px solid #D1D5DB',
                display: 'flex',
                justifyContent: 'flex-end',
                gap: '8px',
              }}
            >
              <button
                type="button"
                disabled={computerPropsLoading || computerPropsSaving || !computerPropsForm}
                onClick={() => void saveComputerProperties(true)}
                style={{
                  minWidth: '76px',
                  height: '24px',
                  fontSize: '12px',
                  backgroundColor: '#E1E1E1',
                  border: '1px solid #0078D4',
                  color: '#111827',
                  cursor: 'pointer',
                }}
              >
                {t('OK', 'OK')}
              </button>
              <button
                type="button"
                disabled={computerPropsSaving}
                onClick={() => setComputerPropsOpen(false)}
                style={{
                  minWidth: '76px',
                  height: '24px',
                  fontSize: '12px',
                  backgroundColor: '#E1E1E1',
                  border: '1px solid #ADADAD',
                  color: '#111827',
                  cursor: 'pointer',
                }}
              >
                {t('Cancel', 'Cancelar')}
              </button>
              <button
                type="button"
                disabled={computerPropsLoading || computerPropsSaving || !isComputerPropsDirty}
                onClick={() => void saveComputerProperties(false)}
                style={{
                  minWidth: '76px',
                  height: '24px',
                  fontSize: '12px',
                  backgroundColor: '#E1E1E1',
                  border: '1px solid #ADADAD',
                  color: !isComputerPropsDirty ? '#9CA3AF' : '#111827',
                  cursor: !isComputerPropsDirty ? 'default' : 'pointer',
                }}
              >
                {t('Apply', 'Aplicar')}
              </button>
            </div>
          </div>
        )}
      </DraggableMmcWindow>
    </div>
  );
}
