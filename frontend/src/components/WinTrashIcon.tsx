interface WinTrashIconProps {
  hasItems?: boolean;
  size?: number;
  className?: string;
}

/**
 * Ícone da Lixeira estilo Windows 11 com dois estados (vazia / com arquivos),
 * corpo translúcido em vidro fosco, papéis amassados visíveis no interior
 * quando cheia e símbolo de reciclagem azul na face frontal.
 */
export function WinTrashIcon({
  hasItems = false,
  size = 20,
  className,
}: WinTrashIconProps) {
  const uid = hasItems ? 'full' : 'empty';
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 48 48"
      fill="none"
      className={className}
      style={{ flexShrink: 0 }}
    >
      <defs>
        <linearGradient
          id={`glassFront-${uid}`}
          x1="10"
          y1="12"
          x2="38"
          y2="43"
          gradientUnits="userSpaceOnUse"
        >
          <stop offset="0%" stopColor="#FFFFFF" stopOpacity="0.62" />
          <stop offset="45%" stopColor="#E2E8F0" stopOpacity="0.44" />
          <stop offset="100%" stopColor="#94A3B8" stopOpacity="0.58" />
        </linearGradient>
        <linearGradient
          id={`glassBack-${uid}`}
          x1="24"
          y1="9"
          x2="24"
          y2="42"
          gradientUnits="userSpaceOnUse"
        >
          <stop offset="0%" stopColor="#64748B" stopOpacity="0.55" />
          <stop offset="100%" stopColor="#475569" stopOpacity="0.45" />
        </linearGradient>
        <linearGradient
          id={`recycleBlue-${uid}`}
          x1="16"
          y1="19"
          x2="32"
          y2="35"
          gradientUnits="userSpaceOnUse"
        >
          <stop offset="0%" stopColor="#28A0F5" />
          <stop offset="100%" stopColor="#006CBE" />
        </linearGradient>
      </defs>

      {/* Sombra sutil na base */}
      <ellipse cx="24" cy="43.8" rx="11.5" ry="2" fill="#0F172A" fillOpacity="0.24" />

      {/* Borda traseira da abertura */}
      <path
        d="M9.5 11.5L12 9.2H36L38.5 11.5H9.5Z"
        fill={`url(#glassBack-${uid})`}
        stroke="#CBD5E1"
        strokeOpacity="0.55"
        strokeWidth="0.8"
        strokeLinejoin="round"
      />

      {/* Papéis amassados no interior e topo quando a lixeira contém arquivos */}
      {hasItems && (
        <g>
          {/* Topo dos papéis acima da borda */}
          <polygon
            points="12,12 14.5,6.8 20.5,8.2 18.5,13"
            fill="#F1F5F9"
            stroke="#CBD5E1"
            strokeWidth="0.7"
            strokeLinejoin="round"
          />
          <polygon
            points="18,12 22.5,5.8 28.5,8.5 25.5,13"
            fill="#FFFFFF"
            stroke="#CBD5E1"
            strokeWidth="0.7"
            strokeLinejoin="round"
          />
          <polygon
            points="25,12 29.5,6.4 35.5,8.2 34,12.8"
            fill="#E2E8F0"
            stroke="#CBD5E1"
            strokeWidth="0.7"
            strokeLinejoin="round"
          />
          {/* Massa de papéis amassados visível através do vidro */}
          <polygon
            points="12,12.5 36,12.5 33.5,39.5 14.5,39.5"
            fill="#F8FAFC"
            fillOpacity="0.88"
          />
          <polygon
            points="13,14 23,19 18,28 14,22"
            fill="#E2E8F0"
            fillOpacity="0.75"
          />
          <polygon
            points="26,13.5 35,17 33,28 24,22"
            fill="#E2E8F0"
            fillOpacity="0.7"
          />
          <polygon
            points="16,29 25,24 32,33 21,39 15,36"
            fill="#CBD5E1"
            fillOpacity="0.65"
          />
        </g>
      )}

      {/* Corpo trapezoidal translúcido estilo Windows 11 */}
      <path
        d="M9.5 11.5H38.5L34.4 41.2C34.2 42.2 33.4 43 32.3 43H15.7C14.6 43 13.8 42.2 13.6 41.2L9.5 11.5Z"
        fill={`url(#glassFront-${uid})`}
        stroke="#E2E8F0"
        strokeOpacity="0.85"
        strokeWidth="1.2"
        strokeLinejoin="round"
      />

      {/* Base inferior reforçada */}
      <path
        d="M14 40.5H34L33.6 42.2C33.4 42.7 32.9 43 32.3 43H15.7C15.1 43 14.6 42.7 14.4 42.2L14 40.5Z"
        fill="#64748B"
        fillOpacity="0.45"
      />

      {/* Reflexo lateral esquerdo no vidro */}
      <path
        d="M11.6 13.5L14.9 40"
        stroke="#FFFFFF"
        strokeOpacity="0.55"
        strokeWidth="1.4"
        strokeLinecap="round"
      />

      {/* Borda superior frontal nítida */}
      <rect
        x="9"
        y="10.8"
        width="30"
        height="2.2"
        rx="1"
        fill="#F8FAFC"
        fillOpacity="0.88"
        stroke="#CBD5E1"
        strokeOpacity="0.7"
        strokeWidth="0.6"
      />

      {/* Símbolo de reciclagem azul (3 setas) na face frontal */}
      <g transform="translate(24 27.5)">
        {/* Seta superior direita */}
        <path
          d="M-2.2 -8.2L2.4 -8.2L5.6 -2.6L7.4 -3.6L5.4 0.8L0.6 -0.2L2.4 -1.2L-0.2 -5.4H-3.6L-2.2 -8.2Z"
          fill={`url(#recycleBlue-${uid})`}
        />
        {/* Seta inferior */}
        <path
          d="M6.8 1.8L4.5 5.8L-2.0 5.8L-2.0 7.8L-5.4 4.2L-2.0 0.6L-2.0 2.6L2.8 2.6L4.5 -0.2L6.8 1.8Z"
          fill="#005EA8"
        />
        {/* Seta esquerda */}
        <path
          d="M-6.4 3.2L-8.7 -0.8L-5.5 -6.3L-7.3 -7.3L-2.5 -8.3L-1.5 -3.5L-3.3 -4.5L-5.6 -0.5L-3.9 2.4L-6.4 3.2Z"
          fill="#28A0F5"
        />
      </g>
    </svg>
  );
}
