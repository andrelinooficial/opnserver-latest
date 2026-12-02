import {
  DataTrending24Regular,
  DesktopPulse24Regular,
  Settings24Regular,
  ShieldLock24Regular,
} from '@fluentui/react-icons';
import type { OpnModuleDefinition } from '../modules/registry';

interface ModuleIconProps {
  module: OpnModuleDefinition;
  size?: number;
  className?: string;
}

export function ModuleIcon({
  module,
  size = 24,
  className,
}: ModuleIconProps) {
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
