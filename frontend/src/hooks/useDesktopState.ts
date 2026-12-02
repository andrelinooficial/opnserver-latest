import { useCallback, useEffect, useState } from 'react';
import { OPN_MODULES, type OpnModuleId } from '../modules/registry';

export interface GridPosition {
  col: number;
  row: number;
}

export type DesktopPositions = Partial<Record<OpnModuleId, GridPosition>>;

const POSITIONS_STORAGE_KEY = 'opnserver.desktop.positions.v1';
const SHORTCUTS_STORAGE_KEY = 'opnserver.desktop.shortcuts.v1';
const PINNED_STORAGE_KEY = 'opnserver.taskbar.pinned.v1';

export const GRID_CELL_WIDTH = 96;
export const GRID_CELL_HEIGHT = 96;
export const WORKSPACE_PADDING_X = 12;
export const WORKSPACE_PADDING_Y = 16;

function buildDefaultShortcuts(): OpnModuleId[] {
  return OPN_MODULES.filter((mod) => mod.showOnDesktop).map((mod) => mod.id);
}

function buildDefaultPositions(): DesktopPositions {
  const defaults: DesktopPositions = {};
  buildDefaultShortcuts().forEach((id, index) => {
    defaults[id] = { col: 0, row: index };
  });
  return defaults;
}

function loadStoredShortcuts(): OpnModuleId[] {
  try {
    const raw = window.localStorage.getItem(SHORTCUTS_STORAGE_KEY);
    if (!raw) {
      return buildDefaultShortcuts();
    }
    const parsed = JSON.parse(raw) as OpnModuleId[];
    return Array.isArray(parsed) ? parsed : buildDefaultShortcuts();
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

export function gridToPixels(pos: GridPosition) {
  return {
    x: WORKSPACE_PADDING_X + pos.col * GRID_CELL_WIDTH,
    y: WORKSPACE_PADDING_Y + pos.row * GRID_CELL_HEIGHT,
  };
}

export function pixelsToGrid(
  x: number,
  y: number,
  workspaceWidth: number,
  workspaceHeight: number
): GridPosition {
  const maxCol = Math.max(
    0,
    Math.floor(
      (workspaceWidth - WORKSPACE_PADDING_X * 2 - GRID_CELL_WIDTH) /
        GRID_CELL_WIDTH
    )
  );
  const maxRow = Math.max(
    0,
    Math.floor(
      (workspaceHeight - WORKSPACE_PADDING_Y * 2 - GRID_CELL_HEIGHT) /
        GRID_CELL_HEIGHT
    )
  );

  const col = Math.min(
    maxCol,
    Math.max(0, Math.round((x - WORKSPACE_PADDING_X) / GRID_CELL_WIDTH))
  );
  const row = Math.min(
    maxRow,
    Math.max(0, Math.round((y - WORKSPACE_PADDING_Y) / GRID_CELL_HEIGHT))
  );

  return { col, row };
}

export function useDesktopState() {
  const [desktopShortcutIds, setDesktopShortcutIds] =
    useState<OpnModuleId[]>(loadStoredShortcuts);
  const [positions, setPositions] =
    useState<DesktopPositions>(loadStoredPositions);
  const [pinnedModules, setPinnedModules] =
    useState<OpnModuleId[]>(loadStoredPinned);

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

  const moveIcon = useCallback((moduleId: OpnModuleId, target: GridPosition) => {
    setPositions((prev) => {
      const occupiedByOther = Object.entries(prev).find(
        ([id, pos]) =>
          id !== moduleId &&
          pos &&
          pos.col === target.col &&
          pos.row === target.row
      );

      if (!occupiedByOther) {
        return { ...prev, [moduleId]: target };
      }

      const [otherId] = occupiedByOther;
      const previousPos = prev[moduleId];
      return {
        ...prev,
        [moduleId]: target,
        ...(previousPos ? { [otherId]: previousPos } : {}),
      };
    });
  }, []);

  const addDesktopShortcut = useCallback(
    (moduleId: OpnModuleId) => {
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
    setDesktopShortcutIds((prev) => prev.filter((id) => id !== moduleId));
  }, []);

  const pinToTaskbar = useCallback((moduleId: OpnModuleId) => {
    setPinnedModules((prev) =>
      prev.includes(moduleId) ? prev : [...prev, moduleId]
    );
  }, []);

  const unpinFromTaskbar = useCallback((moduleId: OpnModuleId) => {
    setPinnedModules((prev) => prev.filter((id) => id !== moduleId));
  }, []);

  return {
    desktopShortcutIds,
    positions,
    pinnedModules,
    moveIcon,
    addDesktopShortcut,
    removeDesktopShortcut,
    pinToTaskbar,
    unpinFromTaskbar,
  };
}
