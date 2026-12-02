import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Button,
  Dialog,
  DialogActions,
  DialogBody,
  DialogContent,
  DialogSurface,
  DialogTitle,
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
  ArrowClockwise20Regular,
  ArrowLeft20Regular,
  ArrowRight20Regular,
  ArrowUp20Regular,
  ChevronDown16Regular,
  ChevronRight16Regular,
  Delete20Regular,
  Desktop16Filled,
  Document20Regular,
  Filter20Regular,
  Folder16Filled,
  FolderAdd20Regular,
  Globe16Filled,
  KeyReset20Regular,
  People16Filled,
  PeopleAdd20Regular,
  Person16Filled,
  PersonAdd20Regular,
  Search20Regular,
} from '@fluentui/react-icons';
import {
  fetchAdObjects,
  fetchAdOverview,
  type AdContainerNode,
  type AdDirectoryObject,
  type AdObjectType,
} from '../../services/adService';

const DEFAULT_AD_CONTAINERS: AdContainerNode[] = [
  { dn: 'CN=Builtin', name: 'Builtin', kind: 'builtin' },
  { dn: 'CN=Computers', name: 'Computers', kind: 'container' },
  { dn: 'OU=Domain Controllers', name: 'Domain Controllers', kind: 'dc' },
  {
    dn: 'CN=ForeignSecurityPrincipals',
    name: 'ForeignSecurityPrincipals',
    kind: 'container',
  },
  {
    dn: 'CN=Managed Service Accounts',
    name: 'Managed Service Accounts',
    kind: 'container',
  },
  { dn: 'CN=Users', name: 'Users', kind: 'container' },
];

const useStyles = makeStyles({
  root: {
    display: 'flex',
    flexDirection: 'column',
    height: '100%',
    minHeight: 0,
    backgroundColor: '#ffffff',
  },
  menuBar: {
    height: '28px',
    display: 'flex',
    alignItems: 'center',
    gap: '2px',
    padding: '0 8px',
    backgroundColor: '#f6f6f6',
    borderBottom: `1px solid ${tokens.colorNeutralStroke2}`,
    flexShrink: 0,
  },
  menuBarBtn: {
    minWidth: 'auto',
    height: '24px',
    padding: '0 8px',
    fontSize: '12px',
  },
  toolbar: {
    height: '34px',
    display: 'flex',
    alignItems: 'center',
    gap: '4px',
    padding: '0 8px',
    backgroundColor: '#fafafa',
    borderBottom: `1px solid ${tokens.colorNeutralStroke2}`,
    flexShrink: 0,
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
    padding: '6px 4px',
    backgroundColor: '#ffffff',
    overflowY: 'auto',
    flexShrink: 0,
  },
  resizeHandle: {
    width: '4px',
    cursor: 'col-resize',
    borderLeft: `1px solid ${tokens.colorNeutralStroke2}`,
    backgroundColor: 'transparent',
    flexShrink: 0,
    touchAction: 'none',
    ':hover': {
      backgroundColor: tokens.colorBrandStroke2,
    },
  },
  treeRow: {
    display: 'flex',
    alignItems: 'center',
    gap: '5px',
    padding: '3px 6px',
    borderRadius: '3px',
    border: 'none',
    backgroundColor: 'transparent',
    cursor: 'pointer',
    textAlign: 'left',
    width: '100%',
    whiteSpace: 'nowrap',
    ':hover': {
      backgroundColor: '#eef4fb',
    },
  },
  treeRowSelected: {
    backgroundColor: '#cce4f7',
    ':hover': {
      backgroundColor: '#cce4f7',
    },
  },
  treeChildRow: {
    paddingLeft: '22px',
  },
  treeSubChildRow: {
    paddingLeft: '40px',
  },
  listPane: {
    flex: 1,
    display: 'flex',
    flexDirection: 'column',
    minWidth: 0,
    overflow: 'hidden',
    backgroundColor: '#ffffff',
  },
  filterBar: {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: '8px',
    padding: '6px 10px',
    borderBottom: `1px solid ${tokens.colorNeutralStroke2}`,
    backgroundColor: '#fcfcfc',
  },
  tableWrap: {
    flex: 1,
    overflowY: 'auto',
  },
  statusBar: {
    height: '24px',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between',
    padding: '0 10px',
    backgroundColor: '#f6f6f6',
    borderTop: `1px solid ${tokens.colorNeutralStroke2}`,
    color: tokens.colorNeutralForeground3,
    flexShrink: 0,
  },
});

function renderAdObjectIcon(type: AdObjectType) {
  if (type === 'Usuário') {
    return <Person16Filled style={{ color: '#0078d4', flexShrink: 0 }} />;
  }
  if (type === 'Grupo de Segurança') {
    return <People16Filled style={{ color: '#2b7a0b', flexShrink: 0 }} />;
  }
  if (type === 'Computador') {
    return <Desktop16Filled style={{ color: '#5c5c5c', flexShrink: 0 }} />;
  }
  return <Folder16Filled style={{ color: '#e6a817', flexShrink: 0 }} />;
}

export function ActiveDirectoryView() {
  const styles = useStyles();
  const [domainName, setDomainName] = useState<string>(
    'Domínio Samba AD (não conectado)'
  );
  const [containers, setContainers] = useState<AdContainerNode[]>(
    DEFAULT_AD_CONTAINERS
  );
  const [selectedNodeDn, setSelectedNodeDn] = useState<string>('CN=Users');
  const [domainExpanded, setDomainExpanded] = useState(true);
  const [savestatesExpanded, setSavestatesExpanded] = useState(false);
  const [objects, setObjects] = useState<AdDirectoryObject[]>([]);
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

  const loadOverview = useCallback(async () => {
    setLoading(true);
    try {
      const overview = await fetchAdOverview();
      setDomainName(overview.domainName);
      if (overview.containers.length > 0) {
        setContainers(overview.containers);
      }
      setError(null);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Não foi possível conectar ao Samba 4 AD DC via backend.'
      );
    } finally {
      setLoading(false);
    }
  }, []);

  const loadNodeObjects = useCallback(async (dn: string) => {
    if (dn === 'savestates') {
      setObjects([]);
      return;
    }
    setLoading(true);
    setSelectedObjectDn(null);
    try {
      const items = await fetchAdObjects(dn);
      setObjects(items);
      setError(null);
    } catch (err) {
      setObjects([]);
      setError(
        err instanceof Error
          ? err.message
          : 'Aguardando endpoints reais do Active Directory (/api/ad/objects).'
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadOverview();
  }, [loadOverview]);

  useEffect(() => {
    void loadNodeObjects(selectedNodeDn);
  }, [selectedNodeDn, loadNodeObjects]);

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
    const q = searchQuery.trim().toLowerCase();
    if (!q) {
      return objects;
    }
    return objects.filter(
      (obj) =>
        obj.name.toLowerCase().includes(q) ||
        obj.type.toLowerCase().includes(q) ||
        obj.description.toLowerCase().includes(q)
    );
  }, [objects, searchQuery]);

  return (
    <div className={styles.root}>
      {/* Barra de menus clássica estilo MMC */}
      <div className={styles.menuBar}>
        <Menu>
          <MenuTrigger disableButtonEnhancement>
            <Button appearance="subtle" className={styles.menuBarBtn}>
              Arquivo
            </Button>
          </MenuTrigger>
          <MenuPopover>
            <MenuList>
              <MenuItem onClick={() => void loadOverview()}>
                Atualizar console
              </MenuItem>
            </MenuList>
          </MenuPopover>
        </Menu>

        <Menu>
          <MenuTrigger disableButtonEnhancement>
            <Button appearance="subtle" className={styles.menuBarBtn}>
              Ação
            </Button>
          </MenuTrigger>
          <MenuPopover>
            <MenuList>
              <MenuItem
                icon={<PersonAdd20Regular />}
                onClick={() => setCreateDialog('user')}
              >
                Novo Usuário
              </MenuItem>
              <MenuItem
                icon={<PeopleAdd20Regular />}
                onClick={() => setCreateDialog('group')}
              >
                Novo Grupo
              </MenuItem>
              <MenuItem
                icon={<FolderAdd20Regular />}
                onClick={() => setCreateDialog('ou')}
              >
                Nova Unidade Organizacional (OU)
              </MenuItem>
            </MenuList>
          </MenuPopover>
        </Menu>

        <Button
          appearance="subtle"
          className={styles.menuBarBtn}
          onClick={() => setSearchOpen((prev) => !prev)}
        >
          Exibir
        </Button>
        <Button appearance="subtle" className={styles.menuBarBtn}>
          Ajuda
        </Button>
      </div>

      {/* Barra de ferramentas com ícones administrativos do Samba AD */}
      <div className={styles.toolbar}>
        <Button
          size="small"
          appearance="subtle"
          icon={<ArrowLeft20Regular />}
          aria-label="Voltar"
          onClick={() => setSelectedNodeDn('CN=Users')}
        />
        <Button
          size="small"
          appearance="subtle"
          icon={<ArrowRight20Regular />}
          aria-label="Avançar"
          disabled
        />
        <Button
          size="small"
          appearance="subtle"
          icon={<ArrowUp20Regular />}
          aria-label="Um nível acima"
          onClick={() => setSelectedNodeDn('domain-root')}
        />

        <Divider vertical style={{ height: '20px', margin: '0 2px' }} />

        <Button
          size="small"
          appearance="subtle"
          icon={loading ? <Spinner size="tiny" /> : <ArrowClockwise20Regular />}
          title="Atualizar"
          aria-label="Atualizar"
          onClick={() => void loadNodeObjects(selectedNodeDn)}
        />
        <Button
          size="small"
          appearance="subtle"
          icon={<Document20Regular />}
          title="Propriedades"
          aria-label="Propriedades"
          disabled={!selectedObjectDn}
        />

        <Divider vertical style={{ height: '20px', margin: '0 2px' }} />

        <Button
          size="small"
          appearance="subtle"
          icon={<PersonAdd20Regular style={{ color: '#0078d4' }} />}
          title="Criar novo usuário no domínio"
          aria-label="Novo Usuário"
          onClick={() => setCreateDialog('user')}
        />
        <Button
          size="small"
          appearance="subtle"
          icon={<PeopleAdd20Regular style={{ color: '#2b7a0b' }} />}
          title="Criar novo grupo"
          aria-label="Novo Grupo"
          onClick={() => setCreateDialog('group')}
        />
        <Button
          size="small"
          appearance="subtle"
          icon={<FolderAdd20Regular style={{ color: '#ca8a04' }} />}
          title="Criar nova Unidade Organizacional"
          aria-label="Nova OU"
          onClick={() => setCreateDialog('ou')}
        />
        <Button
          size="small"
          appearance="subtle"
          icon={<KeyReset20Regular />}
          title="Redefinir senha"
          aria-label="Redefinir senha"
          disabled={!selectedObjectDn}
        />
        <Button
          size="small"
          appearance="subtle"
          icon={<Filter20Regular />}
          title="Filtrar objetos"
          aria-label="Filtrar"
          onClick={() => setSearchOpen((prev) => !prev)}
        />
        <Button
          size="small"
          appearance="subtle"
          icon={<Search20Regular />}
          title="Localizar no Active Directory"
          aria-label="Localizar"
          onClick={() => setSearchOpen(true)}
        />
        <Button
          size="small"
          appearance="subtle"
          icon={<Delete20Regular />}
          title="Remover objeto selecionado"
          aria-label="Remover"
          disabled={!selectedObjectDn}
        />
      </div>

      {/* Painel dividido: árvore à esquerda e objetos à direita */}
      <div className={styles.body}>
        <aside className={styles.treePane} style={{ width: `${treeWidth}px` }}>
          <div className={styles.treeRow}>
            <Folder16Filled style={{ color: '#e6a817', flexShrink: 0 }} />
            <Text size={200} weight="semibold">
              Active Directory Users and Computers
            </Text>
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
              <ChevronDown16Regular />
            ) : (
              <ChevronRight16Regular />
            )}
            <Folder16Filled style={{ color: '#e6a817', flexShrink: 0 }} />
            <Text size={200}>savestates</Text>
          </button>

          <button
            type="button"
            className={`${styles.treeRow} ${styles.treeChildRow} ${
              selectedNodeDn === 'domain-root' ? styles.treeRowSelected : ''
            }`}
            onClick={() => {
              setDomainExpanded((prev) => !prev);
              setSelectedNodeDn('domain-root');
            }}
          >
            {domainExpanded ? (
              <ChevronDown16Regular />
            ) : (
              <ChevronRight16Regular />
            )}
            <Globe16Filled style={{ color: '#0078d4', flexShrink: 0 }} />
            <Text size={200}>{domainName}</Text>
          </button>

          {domainExpanded &&
            containers.map((node) => (
              <button
                key={node.dn}
                type="button"
                className={`${styles.treeRow} ${styles.treeSubChildRow} ${
                  selectedNodeDn === node.dn ? styles.treeRowSelected : ''
                }`}
                onClick={() => setSelectedNodeDn(node.dn)}
              >
                <ChevronRight16Regular />
                <Folder16Filled style={{ color: '#e6a817', flexShrink: 0 }} />
                <Text size={200}>{node.name}</Text>
              </button>
            ))}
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

        <main className={styles.listPane}>
          {searchOpen && (
            <div className={styles.filterBar}>
              <Input
                size="small"
                style={{ width: '280px' }}
                contentBefore={<Search20Regular />}
                placeholder="Filtrar por nome, tipo ou descrição..."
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
                Fechar filtro
              </Button>
            </div>
          )}

          {error && (
            <MessageBar intent="warning" style={{ margin: '8px' }}>
              <MessageBarBody>{error}</MessageBarBody>
            </MessageBar>
          )}

          <div className={styles.tableWrap}>
            <Table size="small">
              <TableHeader>
                <TableRow>
                  <TableHeaderCell>Nome</TableHeaderCell>
                  <TableHeaderCell>Tipo</TableHeaderCell>
                  <TableHeaderCell>Descrição</TableHeaderCell>
                </TableRow>
              </TableHeader>
              <TableBody>
                {filteredObjects.map((obj) => (
                  <TableRow
                    key={obj.dn}
                    onClick={() => setSelectedObjectDn(obj.dn)}
                    style={{
                      backgroundColor:
                        selectedObjectDn === obj.dn ? '#e5f1fb' : undefined,
                    }}
                  >
                    <TableCell>
                      <span
                        style={{
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: '6px',
                        }}
                      >
                        {renderAdObjectIcon(obj.type)}
                        {obj.name}
                      </span>
                    </TableCell>
                    <TableCell>{obj.type}</TableCell>
                    <TableCell>{obj.description || '—'}</TableCell>
                  </TableRow>
                ))}
                {filteredObjects.length === 0 && (
                  <TableRow>
                    <TableCell colSpan={3}>
                      {selectedNodeDn === 'savestates'
                        ? 'Pasta savestates reservada para estados salvos futuros.'
                        : 'Nenhum objeto carregado para este contêiner. Os usuários, grupos e computadores reais serão exibidos após integração com o Samba 4 AD DC.'}
                    </TableCell>
                  </TableRow>
                )}
              </TableBody>
            </Table>
          </div>
        </main>
      </div>

      <div className={styles.statusBar}>
        <Text size={100}>
          {filteredObjects.length}{' '}
          {filteredObjects.length === 1 ? 'objeto' : 'objetos'}
        </Text>
        <Text size={100}>Samba 4 AD DC • {selectedNodeDn}</Text>
      </div>

      <Dialog
        open={createDialog !== null}
        onOpenChange={(_, data) => {
          if (!data.open) {
            setCreateDialog(null);
          }
        }}
      >
        <DialogSurface onClick={(event) => event.stopPropagation()}>
          <DialogBody>
            <DialogTitle>
              {createDialog === 'user' && 'Novo Usuário do Active Directory'}
              {createDialog === 'group' && 'Novo Grupo de Segurança'}
              {createDialog === 'ou' && 'Nova Unidade Organizacional (OU)'}
            </DialogTitle>
            <DialogContent>
              Formulário pronto para envio ao backend FastAPI (`/api/ad/`), integrando diretamente com o Samba 4 AD DC.
            </DialogContent>
            <DialogActions>
              <Button
                appearance="secondary"
                onClick={() => setCreateDialog(null)}
              >
                Fechar
              </Button>
            </DialogActions>
          </DialogBody>
        </DialogSurface>
      </Dialog>
    </div>
  );
}
