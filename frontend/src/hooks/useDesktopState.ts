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
  buildDefaultShortcuts().forEach((id, index) => {
    defaults[id] = { col: Math.floor(index / 6), row: index % 6 };
  });
  return defaults;
}

function loadStoredShortcuts(): OpnModuleId[] {
  try {
    const raw = window.localStorage.getItem(SHORTCUTS_STORAGE_KEY);
    if (!raw) {
      const defaults = buildDefaultShortcuts();
      window.localStorage.setItem(
        KNOWN_DEFAULTS_STORAGE_KEY,
        JSON.stringify(defaults)
      );
      return defaults;
    }
    const parsed = JSON.parse(raw) as OpnModuleId[];
    return Array.isArray(parsed)
      ? mergeNewDefaultShortcuts(parsed)
      : buildDefaultShortcuts();
  } catch {
    return buildDefaultShortcuts();
  }
}

function loadStoredPositions(): DesktopPositions {
  try {
    const raw = window.localStorage.getItem(POSITIONS_STORAGE_KEY);
    if (!raw) {
      return buildDefaultPositions();
    }
    const parsed = JSON.parse(raw) as DesktopPositions;
    return { ...buildDefaultPositions(), ...parsed };
  } catch {
    return buildDefaultPositions();
  }
}

function loadStoredPinned(): OpnModuleId[] {
  try {
    const raw = window.localStorage.getItem(PINNED_STORAGE_KEY);
    if (!raw) {
      return [];
    }
    const parsed = JSON.parse(raw) as OpnModuleId[];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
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
    const raw = positions[id] ?? { col: 0, row: 0 };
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
  const username = session?.username ?? 'Administrator';

  const [desktopShortcutIds, setDesktopShortcutIds] =
    useState<OpnModuleId[]>(loadStoredShortcuts);
  const [positions, setPositions] =
    useState<DesktopPositions>(loadStoredPositions);
  const [pinnedModules, setPinnedModules] =
    useState<OpnModuleId[]>(loadStoredPinned);
  const [wallpaperUrl, setWallpaperUrl] = useState<string>(() => {
    try {
      const stored = window.localStorage.getItem(WALLPAPER_STORAGE_KEY);
      if (!stored || stored === '/images/background.jpg') {
        return '/images/wallpapers/bg01.jpg';
      }
      return stored;
    } catch {
      return '/images/wallpapers/bg01.jpg';
    }
  });
  const [startMenuStyle, setStartMenuStyle] = useState<StartMenuStyle>(() => {
    try {
      const stored = window.localStorage.getItem(START_MENU_STYLE_STORAGE_KEY);
      return stored === 'minimal' ? 'minimal' : 'standard';
    } catch {
      return 'standard';
    }
  });

  const prefsMetaRef = useRef<{
    wallpaper_url: string;
    theme_mode: 'light' | 'dark';
  }>({
    wallpaper_url: '/images/wallpapers/bg01.jpg',
    theme_mode: 'light',
  });
  const hasLocalMutationRef = useRef(false);

  // Carrega o layout salvo no SQLite ao iniciar ou trocar de usuário
  const refreshDesktopState = useCallback(async () => {
    try {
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
      setWallpaperUrl(nextWallpaper);
      try {
        window.localStorage.setItem(WALLPAPER_STORAGE_KEY, nextWallpaper);
      } catch {
        // Ignore storage errors
      }

      let resolvedMenuStyle: StartMenuStyle | null = null;
      if (res.desktop_layout_json) {
        const parsed = JSON.parse(
          res.desktop_layout_json
        ) as PersistedDesktopLayout;
        hasLocalMutationRef.current = false;
        if (Array.isArray(parsed.shortcuts)) {
          setDesktopShortcutIds(mergeNewDefaultShortcuts(parsed.shortcuts));
        }
        if (parsed.positions && typeof parsed.positions === 'object') {
          setPositions({ ...buildDefaultPositions(), ...parsed.positions });
        }
        if (Array.isArray(parsed.pinned)) {
          setPinnedModules(parsed.pinned);
        }
        if (
          parsed.startMenuStyle === 'standard' ||
          parsed.startMenuStyle === 'minimal'
        ) {
          resolvedMenuStyle = parsed.startMenuStyle;
        }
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
        // Mantém fallback local caso o servidor esteja temporariamente inacessível
      });
    }, 400);

    return () => window.clearTimeout(timer);
  }, [desktopShortcutIds, positions, pinnedModules, startMenuStyle, username]);

  useEffect(() => {
    try {
      window.localStorage.setItem(
        SHORTCUTS_STORAGE_KEY,
        JSON.stringify(desktopShortcutIds)
      );
    } catch {
      // Ignore storage quota errors
    }
  }, [desktopShortcutIds]);

  useEffect(() => {
    try {
      window.localStorage.setItem(
        POSITIONS_STORAGE_KEY,
        JSON.stringify(positions)
      );
    } catch {
      // Ignore storage quota errors
    }
  }, [positions]);

  useEffect(() => {
    try {
      window.localStorage.setItem(
        PINNED_STORAGE_KEY,
        JSON.stringify(pinnedModules)
      );
    } catch {
      // Ignore storage quota errors
    }
  }, [pinnedModules]);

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

  return {
    desktopShortcutIds,
    positions,
    pinnedModules,
    wallpaperUrl,
    startMenuStyle,
    updateWallpaper,
    moveIcon,
    addDesktopShortcut,
    removeDesktopShortcut,
    removeDesktopShortcuts,
    pinToTaskbar,
    unpinFromTaskbar,
    refreshDesktopState,
  };
}
