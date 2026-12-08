import {
  DataTrending24Regular,
  DesktopPulse24Regular,
  Server24Filled,
  Settings24Regular,
  ShieldLock24Regular,
} from '@fluentui/react-icons';
import type { OpnModuleDefinition } from '../modules/registry';
import { WinTrashIcon } from './WinTrashIcon';

interface ModuleIconProps {
  module: OpnModuleDefinition;
  size?: number;
  className?: string;
  trashHasItems?: boolean;
}

export function ModuleIcon({
  module,
  size = 24,
  className,
  trashHasItems = false,
}: ModuleIconProps) {
  if (module.id === 'trash') {
    return (
      <WinTrashIcon
        hasItems={trashHasItems}
        size={size}
        className={className}
      />
    );
  }

  if (module.iconSrc) {
    return (
      <img
        src={module.iconSrc}
        alt={module.title}
        className={className}
        style={{ width: `${size}px`, height: `${size}px`, objectFit: 'contain' }}
        draggable={false}
      />
    );
  }

  const iconStyle = {
    width: `${size}px`,
    height: `${size}px`,
    display: 'inline-flex',
    alignItems: 'center',
    justifyContent: 'center',
    color: '#0078d4',
    flexShrink: 0,
  };

  if (module.id === 'fileserver') {
    return (
      <span
        style={{ ...iconStyle, color: '#038387' }}
        className={className}
      >
        <Server24Filled style={{ width: `${size}px`, height: `${size}px` }} />
      </span>
    );
  }
  if (module.id === 'dashboard') {
    return (
      <span style={iconStyle} className={className}>
        <DesktopPulse24Regular />
      </span>
    );
  }
  if (module.id === 'system') {
    return (
      <span style={iconStyle} className={className}>
        <Settings24Regular />
      </span>
    );
  }
  if (module.id === 'task-manager') {
    return (
      <span style={iconStyle} className={className}>
        <DataTrending24Regular />
      </span>
    );
  }

  return (
    <span style={iconStyle} className={className}>
      <ShieldLock24Regular />
    </span>
  );
}
