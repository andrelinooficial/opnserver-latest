interface Win11FolderIconProps {
  size?: number;
}

export function Win11FolderIcon({ size = 20 }: Win11FolderIconProps) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 48 48"
      width={size}
      height={size}
      style={{ flexShrink: 0, display: 'inline-block' }}
      aria-hidden="true"
    >
      <defs>
        <linearGradient id="win11FolderBack" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#f6b91c" />
          <stop offset="100%" stopColor="#df9808" />
        </linearGradient>
        <linearGradient id="win11FolderFront" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#ffe17d" />
          <stop offset="100%" stopColor="#f5c036" />
        </linearGradient>
      </defs>
      {/* Aba traseira da pasta */}
      <path
        d="M5 11.5C5 9.57 6.57 8 8.5 8H17.3c1.1 0 2.13.53 2.77 1.42L22.5 12.8H40c1.66 0 3 1.34 3 3V19H5v-7.5Z"
        fill="url(#win11FolderBack)"
      />
      {/* Folha branca interna discreta */}
      <rect x="7" y="13.5" width="34" height="6" rx="2" fill="#f8fafc" />
      {/* Corpo frontal da pasta */}
      <path
        d="M5 17.5C5 15.84 6.34 14.5 8 14.5h12.2c.92 0 1.8-.34 2.48-.95l1.75-1.58c.66-.6 1.52-.97 2.42-.97H40c1.66 0 3 1.34 3 3v23c0 1.66-1.34 3-3 3H8c-1.66 0-3-1.34-3-3v-19.5Z"
        fill="url(#win11FolderFront)"
      />
      {/* Linha sutil de profundidade inferior */}
      <path
        d="M5 36.5h38v1c0 1.66-1.34 3-3 3H8c-1.66 0-3-1.34-3-3v-1Z"
        fill="#d9940c"
        opacity="0.35"
      />
    </svg>
  );
}
