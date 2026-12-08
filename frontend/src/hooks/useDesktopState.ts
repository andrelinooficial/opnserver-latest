import { useCallback, useEffect, useRef, useState } from 'react';
import { apiRequest } from '../services/apiClient';
import {
  fetchAppearanceSettings,
  type StartMenuStyle,
} from '../services/systemService';
import { useAuth } from './useAuth';
import { OPN_MODULES, type OpnModuleId } from '../modules/registry';

interface UserPreferenceApiResponse {
  ad_username: string;
  wallpaper_url: string;
  theme_mode: 'light' | 'dark';
  desktop_layout_json: string | null;
}

interface PersistedDesktopLayout {
  shortcuts?: OpnModuleId[];
  positions?: DesktopPositions;
  pinned?: OpnModuleId[];
  entryPositions?: Record<string, GridPosition>;
  startMenuStyle?: StartMenuStyle;
}

export interface GridPosition {
  col: number;
  row: number;
}

export type DesktopPositions = Partial<Record<OpnModuleId, GridPosition>>;

const POSITIONS_STORAGE_KEY = 'opnserver.desktop.positions.v1';
const SHORTCUTS_STORAGE_KEY = 'opnserver.desktop.shortcuts.v1';
const KNOWN_DEFAULTS_STORAGE_KEY = 'opnserver.desktop.known_defaults.v1';
const PINNED_STORAGE_KEY = 'opnserver.taskbar.pinned.v1';
const WALLPAPER_STORAGE_KEY = 'opnserver.desktop.wallpaper.v1';
const START_MENU_STYLE_STORAGE_KEY = 'opnserver.desktop.startMenuStyle.v1';

export const ICON_WIDTH = 88;
export const ICON_HEIGHT = 82;
export const GRID_CELL_WIDTH = 92;
export const GRID_CELL_HEIGHT = 90;
export const WORKSPACE_PADDING_X = 8;
export const WORKSPACE_PADDING_Y = 8;

function buildDefaultShortcuts(): OpnModuleId[] {
  return OPN_MODULES.filter((mod) => mod.showOnDesktop).map((mod) => mod.id);
}

function readInitialKnownDefaults(): OpnModuleId[] | null {
  try {
    const rawKnown = window.localStorage.getItem(KNOWN_DEFAULTS_STORAGE_KEY);
    if (!rawKnown) {
      return null;
    }
    const parsed = JSON.parse(rawKnown) as OpnModuleId[];
    return Array.isArray(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

const INITIAL_KNOWN_DEFAULTS = readInitialKnownDefaults();

function mergeNewDefaultShortcuts(existing: OpnModuleId[]): OpnModuleId[] {
  const defaults = buildDefaultShortcuts();
  const known = INITIAL_KNOWN_DEFAULTS ?? existing;

  const newDefaults = defaults.filter(
    (id) =>
      (id === 'trash' && !existing.includes(id)) ||
      (!known.includes(id) && !existing.includes(id))
  );

  try {
    window.localStorage.setItem(
      KNOWN_DEFAULTS_STORAGE_KEY,
      JSON.stringify(defaults)
    );
  } catch {
    // Ignore storage errors
  }

  return newDefaults.length > 0 ? [...existing, ...newDefaults] : existing;
}

function buildDefaultPositions(): DesktopPositions {
  const defaults: DesktopPositions = {};
  let idx = 0;
  buildDefaultShortcuts().forEach((id) => {
    if (id === 'trash') {
      return;
    }
    defaults[id] = { col: Math.floor(idx / 6), row: idx % 6 };
    idx += 1;
  });
  return defaults;
}

function findNextFreeCell(
  positions: DesktopPositions,
  activeIds: OpnModuleId[]
): GridPosition {
  const occupied = new Set(
    activeIds
      .map((id) => positions[id])
      .filter((pos): pos is GridPosition => Boolean(pos))
      .map((pos) => `${pos.col}:${pos.row}`)
  );

  for (let col = 0; col < 12; col += 1) {
    for (let row = 0; row < 6; row += 1) {
      if (!occupied.has(`${col}:${row}`)) {
        return { col, row };
      }
    }
  }
  return { col: 0, row: 0 };
}

export function getGridMetrics(workspaceWidth: number, workspaceHeight: number) {
  const usableWidth = Math.max(ICON_WIDTH, workspaceWidth - WORKSPACE_PADDING_X * 2);
  const usableHeight = Math.max(ICON_HEIGHT, workspaceHeight - WORKSPACE_PADDING_Y * 2);

  const maxCol = Math.max(
    0,
    Math.floor((usableWidth - ICON_WIDTH) / GRID_CELL_WIDTH)
  );
  const maxRow = Math.max(
    0,
    Math.floor((usableHeight - ICON_HEIGHT) / GRID_CELL_HEIGHT)
  );

  const stepX = maxCol > 0 ? (usableWidth - ICON_WIDTH) / maxCol : GRID_CELL_WIDTH;
  const stepY = maxRow > 0 ? (usableHeight - ICON_HEIGHT) / maxRow : GRID_CELL_HEIGHT;

  return { maxCol, maxRow, stepX, stepY };
}

export function getGridBounds(workspaceWidth: number, workspaceHeight: number) {
  const { maxCol, maxRow } = getGridMetrics(workspaceWidth, workspaceHeight);
  return { maxCol, maxRow };
}

export function findNearestFreeCell(
  desired: GridPosition,
  occupied: Set<string>,
  maxCol: number,
  maxRow: number
): GridPosition {
  const clampedCol = Math.min(maxCol, Math.max(0, desired.col));
  const clampedRow = Math.min(maxRow, Math.max(0, desired.row));
  if (!occupied.has(`${clampedCol}:${clampedRow}`)) {
    return { col: clampedCol, row: clampedRow };
  }

  const maxDist = maxCol + maxRow + 2;
  for (let dist = 1; dist <= maxDist; dist += 1) {
    for (let dc = -dist; dc <= dist; dc += 1) {
      const drAbs = dist - Math.abs(dc);
      const rowCandidates = drAbs === 0 ? [0] : [-drAbs, drAbs];
      for (const dr of rowCandidates) {
        const c = clampedCol + dc;
        const r = clampedRow + dr;
        if (c < 0 || c > maxCol || r < 0 || r > maxRow) {
          continue;
        }
        if (!occupied.has(`${c}:${r}`)) {
          return { col: c, row: r };
        }
      }
    }
  }

  for (let col = 0; col <= maxCol; col += 1) {
    for (let row = 0; row <= maxRow; row += 1) {
      if (!occupied.has(`${col}:${row}`)) {
        return { col, row };
      }
    }
  }
  return { col: 0, row: 0 };
}

export function resolveDesktopPositions(
  positions: DesktopPositions,
  activeIds: OpnModuleId[],
  workspaceWidth: number,
  workspaceHeight: number
): DesktopPositions {
  const { maxCol, maxRow } = getGridBounds(workspaceWidth, workspaceHeight);
  const resolved: DesktopPositions = {};
  const occupied = new Set<string>();
  const deferred: OpnModuleId[] = [];

  for (const id of activeIds) {
    const pos = positions[id];
    if (
      pos &&
      pos.col >= 0 &&
      pos.col <= maxCol &&
      pos.row >= 0 &&
      pos.row <= maxRow &&
      !occupied.has(`${pos.col}:${pos.row}`)
    ) {
      resolved[id] = pos;
      occupied.add(`${pos.col}:${pos.row}`);
    } else {
      deferred.push(id);
    }
  }

  for (const id of deferred) {
    const raw =
      positions[id] ??
      (id === 'trash' ? { col: 0, row: maxRow } : { col: 0, row: 0 });
    const free = findNearestFreeCell(raw, occupied, maxCol, maxRow);
    resolved[id] = free;
    occupied.add(`${free.col}:${free.row}`);
  }

  return resolved;
}

export function gridToPixels(
  pos: GridPosition,
  workspaceWidth = 1280,
  workspaceHeight = 720
) {
  const { stepX, stepY } = getGridMetrics(workspaceWidth, workspaceHeight);
  return {
    x: Math.round(WORKSPACE_PADDING_X + pos.col * stepX),
    y: Math.round(WORKSPACE_PADDING_Y + pos.row * stepY),
  };
}

export function pixelsToGrid(
  x: number,
  y: number,
  workspaceWidth: number,
  workspaceHeight: number
): GridPosition {
  const { maxCol, maxRow, stepX, stepY } = getGridMetrics(
    workspaceWidth,
    workspaceHeight
  );

  const col = Math.min(
    maxCol,
    Math.max(0, Math.round((x - WORKSPACE_PADDING_X) / stepX))
  );
  const row = Math.min(
    maxRow,
    Math.max(0, Math.round((y - WORKSPACE_PADDING_Y) / stepY))
  );

  return { col, row };
}

export function useDesktopState() {
  const { session } = useAuth();
  const username = session?.username ?? 'opnserver';

  const [desktopShortcutIds, setDesktopShortcutIds] =
    useState<OpnModuleId[]>(buildDefaultShortcuts);
  const [positions, setPositions] =
    useState<DesktopPositions>(buildDefaultPositions);
  const [pinnedModules, setPinnedModules] = useState<OpnModuleId[]>([]);
  const [entryPositions, setEntryPositions] = useState<
    Record<string, GridPosition>
  >({});
  const [wallpaperUrl, setWallpaperUrl] = useState<string>(() => {
    try {
      return (
        window.sessionStorage.getItem(
          `opnserver.desktop.wallpaper.${username.toLowerCase()}`
        ) || ''
      );
    } catch {
      return '';
    }
  });
  const [startMenuStyle, setStartMenuStyle] =
    useState<StartMenuStyle>('standard');

  const prefsMetaRef = useRef<{
    wallpaper_url: string;
    theme_mode: 'light' | 'dark';
  }>({
    wallpaper_url: '/images/wallpapers/bg01.jpg',
    theme_mode: 'light',
  });
  const hasLocalMutationRef = useRef(false);

  // Carrega o layout salvo no SQLite ao iniciar ou trocar de usuário (SQLite é a fonte única da verdade)
  const refreshDesktopState = useCallback(async () => {
    try {
      try {
        window.localStorage.removeItem(SHORTCUTS_STORAGE_KEY);
        window.localStorage.removeItem(POSITIONS_STORAGE_KEY);
        window.localStorage.removeItem(KNOWN_DEFAULTS_STORAGE_KEY);
        window.localStorage.removeItem(PINNED_STORAGE_KEY);
        window.localStorage.removeItem('opnserver.desktop.entry_positions.v1');
      } catch {
        // Ignore storage errors
      }

      const res = await apiRequest<UserPreferenceApiResponse>(
        `/system/preferences?username=${encodeURIComponent(username)}`
      );
      const rawWp = res.wallpaper_url;
      const nextWallpaper =
        !rawWp || rawWp === '/images/background.jpg'
          ? '/images/wallpapers/bg01.jpg'
          : rawWp;
      prefsMetaRef.current = {
        wallpaper_url: nextWallpaper,
        theme_mode: res.theme_mode === 'dark' ? 'dark' : 'light',
      };
      try {
        window.sessionStorage.setItem(
          `opnserver.desktop.wallpaper.${username.toLowerCase()}`,
          nextWallpaper
        );
      } catch {
        // Ignore storage errors
      }
      setWallpaperUrl(nextWallpaper);

      let resolvedMenuStyle: StartMenuStyle | null = null;
      if (res.desktop_layout_json) {
        const parsed = JSON.parse(
          res.desktop_layout_json
        ) as PersistedDesktopLayout;
        hasLocalMutationRef.current = false;
        setDesktopShortcutIds(
          Array.isArray(parsed.shortcuts)
            ? mergeNewDefaultShortcuts(parsed.shortcuts)
            : buildDefaultShortcuts()
        );
        setPositions(
          parsed.positions && typeof parsed.positions === 'object'
            ? { ...buildDefaultPositions(), ...parsed.positions }
            : buildDefaultPositions()
        );
        setPinnedModules(Array.isArray(parsed.pinned) ? parsed.pinned : []);
        setEntryPositions(
          parsed.entryPositions && typeof parsed.entryPositions === 'object'
            ? parsed.entryPositions
            : {}
        );
        if (
          parsed.startMenuStyle === 'standard' ||
          parsed.startMenuStyle === 'minimal'
        ) {
          resolvedMenuStyle = parsed.startMenuStyle;
        }
      } else {
        hasLocalMutationRef.current = false;
        setDesktopShortcutIds(buildDefaultShortcuts());
        setPositions(buildDefaultPositions());
        setPinnedModules([]);
        setEntryPositions({});
      }

      if (!resolvedMenuStyle) {
        const appearance = await fetchAppearanceSettings().catch(() => null);
        if (
          appearance?.startMenuStyle === 'standard' ||
          appearance?.startMenuStyle === 'minimal'
        ) {
          resolvedMenuStyle = appearance.startMenuStyle;
        }
      }

      if (resolvedMenuStyle) {
        setStartMenuStyle(resolvedMenuStyle);
        try {
          window.localStorage.setItem(
            START_MENU_STYLE_STORAGE_KEY,
            resolvedMenuStyle
          );
        } catch {
          // Ignore storage errors
        }
      }
    } catch {
      // Fallback silencioso para localStorage caso o backend esteja indisponível
    }
  }, [username]);

  useEffect(() => {
    void refreshDesktopState();
  }, [refreshDesktopState]);

  useEffect(() => {
    function handleExternalWallpaperChange(event: Event) {
      const custom = event as CustomEvent<string>;
      if (typeof custom.detail === 'string' && custom.detail) {
        prefsMetaRef.current.wallpaper_url = custom.detail;
        setWallpaperUrl(custom.detail);
        try {
          window.localStorage.setItem(WALLPAPER_STORAGE_KEY, custom.detail);
        } catch {
          // Ignore storage errors
        }
      }
    }
    function handleExternalStartMenuChange(event: Event) {
      const custom = event as CustomEvent<StartMenuStyle>;
      if (custom.detail === 'standard' || custom.detail === 'minimal') {
        setStartMenuStyle(custom.detail);
        try {
          window.localStorage.setItem(
            START_MENU_STYLE_STORAGE_KEY,
            custom.detail
          );
        } catch {
          // Ignore storage errors
        }
      }
    }
    window.addEventListener(
      'opnserver:wallpaper-updated',
      handleExternalWallpaperChange
    );
    window.addEventListener(
      'opnserver:start-menu-updated',
      handleExternalStartMenuChange
    );
    return () => {
      window.removeEventListener(
        'opnserver:wallpaper-updated',
        handleExternalWallpaperChange
      );
      window.removeEventListener(
        'opnserver:start-menu-updated',
        handleExternalStartMenuChange
      );
    };
  }, []);

  // Persiste alterações reais no SQLite com debounce para evitar excesso de requisições durante arraste
  useEffect(() => {
    if (!hasLocalMutationRef.current) {
      return;
    }

    const timer = window.setTimeout(() => {
      const payload = {
        wallpaper_url: prefsMetaRef.current.wallpaper_url,
        theme_mode: prefsMetaRef.current.theme_mode,
        desktop_layout_json: JSON.stringify({
          shortcuts: desktopShortcutIds,
          positions,
          pinned: pinnedModules,
          entryPositions,
          startMenuStyle,
        }),
      };

      void apiRequest<UserPreferenceApiResponse>(
        `/system/preferences?username=${encodeURIComponent(username)}`,
        {
          method: 'PUT',
          body: JSON.stringify(payload),
        }
      ).catch(() => {
        // Mantém estado atual caso o servidor esteja temporariamente inacessível
      });
    }, 400);

    return () => window.clearTimeout(timer);
  }, [
    desktopShortcutIds,
    entryPositions,
    positions,
    pinnedModules,
    startMenuStyle,
    username,
  ]);

  const moveIcon = useCallback(
    (
      moduleId: OpnModuleId,
      target: GridPosition,
      fallbackPrevious?: GridPosition
    ) => {
      hasLocalMutationRef.current = true;
      setPositions((prev) => {
        const occupiedByOther = desktopShortcutIds
          .filter((id) => id !== moduleId)
          .map((id) => [id, prev[id]] as const)
          .find(
            ([, pos]) =>
              pos && pos.col === target.col && pos.row === target.row
          );

        if (!occupiedByOther) {
          return { ...prev, [moduleId]: target };
        }

        const [otherId] = occupiedByOther;
        const previousPos = prev[moduleId] ?? fallbackPrevious;
        return {
          ...prev,
          [moduleId]: target,
          ...(previousPos ? { [otherId]: previousPos } : {}),
        };
      });
    },
    [desktopShortcutIds]
  );

  const addDesktopShortcut = useCallback(
    (moduleId: OpnModuleId) => {
      hasLocalMutationRef.current = true;
      setDesktopShortcutIds((prevIds) => {
        if (prevIds.includes(moduleId)) {
          return prevIds;
        }
        setPositions((prevPos) => ({
          ...prevPos,
          [moduleId]: findNextFreeCell(prevPos, prevIds),
        }));
        return [...prevIds, moduleId];
      });
    },
    []
  );

  const removeDesktopShortcut = useCallback((moduleId: OpnModuleId) => {
    if (moduleId === 'trash') {
      return;
    }
    hasLocalMutationRef.current = true;
    setDesktopShortcutIds((prev) => prev.filter((id) => id !== moduleId));
  }, []);

  const removeDesktopShortcuts = useCallback((moduleIds: OpnModuleId[]) => {
    const targets = new Set<OpnModuleId>(
      moduleIds.filter((id) => id !== 'trash')
    );
    if (targets.size === 0) {
      return;
    }
    hasLocalMutationRef.current = true;
    setDesktopShortcutIds((prev) => prev.filter((id) => !targets.has(id)));
  }, []);

  const pinToTaskbar = useCallback((moduleId: OpnModuleId) => {
    hasLocalMutationRef.current = true;
    setPinnedModules((prev) =>
      prev.includes(moduleId) ? prev : [...prev, moduleId]
    );
  }, []);

  const unpinFromTaskbar = useCallback((moduleId: OpnModuleId) => {
    hasLocalMutationRef.current = true;
    setPinnedModules((prev) => prev.filter((id) => id !== moduleId));
  }, []);

  const updateWallpaper = useCallback((nextUrl: string) => {
    prefsMetaRef.current.wallpaper_url = nextUrl;
    setWallpaperUrl(nextUrl);
    try {
      window.localStorage.setItem(WALLPAPER_STORAGE_KEY, nextUrl);
    } catch {
      // Ignore storage errors
    }
  }, []);

  const updateEntryPositions = useCallback(
    (
      updater: (
        prev: Record<string, GridPosition>
      ) => Record<string, GridPosition>
    ) => {
      hasLocalMutationRef.current = true;
      setEntryPositions((prev) => updater(prev));
    },
    []
  );

  return {
    desktopShortcutIds,
    positions,
    entryPositions,
    pinnedModules,
    wallpaperUrl,
    startMenuStyle,
    updateWallpaper,
    updateEntryPositions,
    moveIcon,
    addDesktopShortcut,
    removeDesktopShortcut,
    removeDesktopShortcuts,
    pinToTaskbar,
    unpinFromTaskbar,
    refreshDesktopState,
  };
}
