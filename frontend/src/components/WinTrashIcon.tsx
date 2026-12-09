interface WinTrashIconProps {
  hasItems?: boolean;
  size?: number;
  className?: string;
}

/**
 * Ícone da Lixeira padrão OPNServer com dois estados (vazia / cheia),
 * utilizando os SVGs da biblioteca oficial em /icons/interface/.
 */
export function WinTrashIcon({
  hasItems = false,
  size = 20,
  className,
}: WinTrashIconProps) {
  return (
    <img
      src={
        hasItems
          ? '/icons/interface/recycle-bin-full.svg'
          : '/icons/interface/recycle-bin-empty.svg'
      }
      alt=""
      aria-hidden="true"
      width={size}
      height={size}
      className={className}
      draggable={false}
      style={{
        width: `${size}px`,
        height: `${size}px`,
        objectFit: 'contain',
        flexShrink: 0,
        display: 'block',
      }}
    />
  );
}
