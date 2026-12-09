import React from 'react';

interface CopticCrossProps {
  className?: string;
  size?: number;
  variant?: 'gold' | 'navy' | 'white';
}

export const CopticCross: React.FC<CopticCrossProps> = ({
  className = '',
  size = 28,
  variant = 'gold',
}) => {
  const getFill = () => {
    switch (variant) {
      case 'gold':
        return '#d4af37';
      case 'navy':
        return '#0f2744';
      case 'white':
        return '#ffffff';
      default:
        return 'currentColor';
    }
  };

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 100 100"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={`inline-block ${className}`}
      aria-label="الصليب القبطي الأرثوذكسي"
    >
      {/* Coptic Orthodox Cross pattern with ornamental ends and circle of eternity */}
      <circle
        cx="50"
        cy="50"
        r="38"
        stroke={getFill()}
        strokeWidth="3.5"
        strokeDasharray="4 3"
        opacity="0.8"
      />
      {/* Central Cross Beam */}
      <rect x="44" y="10" width="12" height="80" rx="3" fill={getFill()} />
      <rect x="10" y="44" width="80" height="12" rx="3" fill={getFill()} />
      
      {/* Trefoils / Trinitarian ends */}
      {/* Top */}
      <circle cx="50" cy="9" r="6" fill={getFill()} />
      <circle cx="41" cy="14" r="4.5" fill={getFill()} />
      <circle cx="59" cy="14" r="4.5" fill={getFill()} />

      {/* Bottom */}
      <circle cx="50" cy="91" r="6" fill={getFill()} />
      <circle cx="41" cy="86" r="4.5" fill={getFill()} />
      <circle cx="59" cy="86" r="4.5" fill={getFill()} />

      {/* Left */}
      <circle cx="9" cy="50" r="6" fill={getFill()} />
      <circle cx="14" cy="41" r="4.5" fill={getFill()} />
      <circle cx="14" cy="59" r="4.5" fill={getFill()} />

      {/* Right */}
      <circle cx="91" cy="50" r="6" fill={getFill()} />
      <circle cx="86" cy="41" r="4.5" fill={getFill()} />
      <circle cx="86" cy="59" r="4.5" fill={getFill()} />

      {/* Center rosette */}
      <circle cx="50" cy="50" r="8" fill="#ffffff" stroke={getFill()} strokeWidth="3" />
      <circle cx="50" cy="50" r="3" fill={getFill()} />
    </svg>
  );
};
