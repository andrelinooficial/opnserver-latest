export interface Win11TextFileIconProps {
  size?: number;
}

/**
 * Ícone clássico de arquivo de texto (.txt) estilo Windows:
 * folha branca com dobra superior direita, linhas cinzas e leve sombreamento
 * para manter legibilidade sobre papéis de parede claros ou escuros.
 */
export function Win11TextFileIcon({ size = 38 }: Win11TextFileIconProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 48 48"
      fill="none"
      style={{
        flexShrink: 0,
        filter: 'drop-shadow(0 2px 3px rgba(0, 0, 0, 0.42))',
      }}
    >
      {/* Folha branca com canto dobrado */}
      <path
        d="M10 5H30L38 13V42C38 43.1 37.1 44 36 44H10C8.9 44 8 43.1 8 42V7C8 5.9 8.9 5 10 5Z"
        fill="#FFFFFF"
        stroke="#6B7280"
        strokeWidth="1.4"
        strokeLinejoin="round"
      />
      {/* Dobra superior direita */}
      <path
        d="M30 5V13H38"
        fill="#E5E7EB"
        stroke="#6B7280"
        strokeWidth="1.3"
        strokeLinejoin="round"
      />
      {/* Linhas cinzas do texto */}
      <line x1="13" y1="11" x2="26" y2="11" stroke="#9CA3AF" strokeWidth="1.4" />
      <line x1="13" y1="15" x2="26" y2="15" stroke="#9CA3AF" strokeWidth="1.4" />
      <line x1="13" y1="19" x2="33" y2="19" stroke="#9CA3AF" strokeWidth="1.4" />
      <line x1="13" y1="23" x2="33" y2="23" stroke="#9CA3AF" strokeWidth="1.4" />
      <line x1="13" y1="27" x2="33" y2="27" stroke="#9CA3AF" strokeWidth="1.4" />
      <line x1="13" y1="31" x2="33" y2="31" stroke="#9CA3AF" strokeWidth="1.4" />
      <line x1="13" y1="35" x2="33" y2="35" stroke="#9CA3AF" strokeWidth="1.4" />
      <line x1="13" y1="39" x2="28" y2="39" stroke="#9CA3AF" strokeWidth="1.4" />
    </svg>
  );
}
