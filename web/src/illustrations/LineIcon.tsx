import React from 'react';
import { AccentKey, IconId } from '../engine/types';

interface LineIconProps {
  icon: IconId;
  size?: number;
  stroke?: string;
  strokeWidth?: number;
  className?: string;
  framed?: boolean;
  accent?: AccentKey;
}

export const LineIcon: React.FC<LineIconProps> = ({
  icon,
  size = 20,
  stroke = 'currentColor',
  strokeWidth,
  className,
  framed = false,
  accent = 'stone',
}) => {
  const resolvedStrokeWidth = strokeWidth ?? (size >= 22 ? 2.0 : 1.9);
  const renderPaths = () => {
    switch (icon) {
      case 'speech':
        return (
          <>
            <path d="M4 6.5A2.5 2.5 0 0 1 6.5 4h11A2.5 2.5 0 0 1 20 6.5v7a2.5 2.5 0 0 1-2.5 2.5H10.5l-4.3 3.4V16H6.5A2.5 2.5 0 0 1 4 13.5v-7Z" />
            <line x1="8" y1="9" x2="16" y2="9" />
            <line x1="8" y1="12.2" x2="13.2" y2="12.2" />
          </>
        );
      case 'cup':
        return (
          <>
            <path d="M5 8.5h11v5.5a5 5 0 0 1-5 5H10a5 5 0 0 1-5-5V8.5Z" />
            <path d="M16 9.8h1.9a2.3 2.3 0 0 1 0 4.6H16" />
            <line x1="8.2" y1="4.2" x2="8.2" y2="6.3" />
            <line x1="11" y1="3.8" x2="11" y2="6.3" />
            <line x1="13.8" y1="4.2" x2="13.8" y2="6.3" />
          </>
        );
      case 'medical':
        return (
          <>
            <path d="M12 19.4s-7-4.4-7-9.5a4.1 4.1 0 0 1 7-2.9 4.1 4.1 0 0 1 7 2.9c0 5.1-7 9.5-7 9.5Z" />
            <polyline points="7.8,11.5 10.1,11.5 11.3,9.2 12.8,13.8 14,11.5 16.2,11.5" />
          </>
        );
      case 'wave':
        return (
          <>
            <circle cx="9" cy="8.2" r="2.3" />
            <path d="M4.5 18.2a4.6 4.6 0 0 1 9 0" />
            <circle cx="15.8" cy="9" r="1.9" />
            <path d="M14.2 18.2a3.8 3.8 0 0 1 5.3-3.1" />
          </>
        );
      case 'compass':
        return (
          <>
            <circle cx="12" cy="12" r="8.2" />
            <ellipse cx="12" cy="12" rx="3.6" ry="8.2" />
            <line x1="4" y1="12" x2="20" y2="12" />
          </>
        );
      case 'clock':
        return (
          <>
            <circle cx="12" cy="12" r="8" />
            <polyline points="12,7.5 12,12 15.2,13.8" />
          </>
        );
      case 'undo':
        return (
          <>
            <polyline points="8,7 4,11 8,15" />
            <path d="M4 11h10.5a5 5 0 0 1 0 10H11" />
          </>
        );
      case 'question':
        return (
          <>
            <circle cx="12" cy="12" r="8.5" />
            <path d="M9.6 9.5a2.5 2.5 0 1 1 3.6 2.2c-.8.4-1.2.9-1.2 1.8" />
            <circle cx="12" cy="16.8" r="0.6" fill={stroke} />
          </>
        );
      case 'ear':
        return (
          <>
            <path d="M7.5 10.5a4.8 4.8 0 1 1 8.8 2.6c-.9 1.5-1.8 2.3-2.2 3.8a2.2 2.2 0 0 1-4.2-.6" />
            <path d="M10.2 10.5a2 2 0 1 1 3.6 1.2" />
          </>
        );
      case 'check':
        return (
          <>
            <circle cx="12" cy="12" r="8.2" />
            <polyline points="8.3,12.3 10.9,14.9 15.8,9.5" />
          </>
        );
      case 'stop':
        return (
          <>
            <polygon points="8.5,4 15.5,4 20,8.5 20,15.5 15.5,20 8.5,20 4,15.5 4,8.5" />
            <line x1="9" y1="12" x2="15" y2="12" />
          </>
        );
      case 'rest':
        return (
          <>
            <path d="M15.5 4.8a7.5 7.5 0 1 0 3.7 13.5A6.5 6.5 0 0 1 15.5 4.8Z" />
          </>
        );
      case 'hand':
        return (
          <>
            <path d="M7 13V7.5a1.5 1.5 0 0 1 3 0V12" />
            <path d="M10 11.5V6a1.5 1.5 0 0 1 3 0v5.5" />
            <path d="M13 11.5V7a1.5 1.5 0 0 1 3 0v7a5 5 0 0 1-5 5H9.5A4.5 4.5 0 0 1 5 14.5v-2a1.5 1.5 0 0 1 2 0" />
          </>
        );
      case 'chair':
        return (
          <>
            <path d="M6.5 6.5A1.5 1.5 0 0 1 8 5h8a1.5 1.5 0 0 1 1.5 1.5V12" />
            <path d="M5 10.5v4.5h14v-4.5" />
            <line x1="7" y1="15" x2="7" y2="19" />
            <line x1="17" y1="15" x2="17" y2="19" />
          </>
        );
      case 'sensor':
        return (
          <>
            <rect x="4.5" y="5" width="15" height="14" rx="2.8" />
            <polyline points="7,13 9.5,10.5 11.8,13.2 14.5,9.2 17,12" />
          </>
        );
      case 'heart':
        return (
          <>
            <path d="M12 19.2s-6.8-4.3-6.8-9.3a4 4 0 0 1 6.8-2.8 4 4 0 0 1 6.8 2.8c0 5-6.8 9.3-6.8 9.3Z" />
          </>
        );
      case 'note':
        return (
          <>
            <rect x="5" y="4" width="14" height="16" rx="2" />
            <line x1="8.5" y1="9" x2="15.5" y2="9" />
            <line x1="8.5" y1="12.5" x2="15.5" y2="12.5" />
            <line x1="8.5" y1="16" x2="12.5" y2="16" />
          </>
        );
      case 'plate':
        return (
          <>
            <circle cx="12" cy="12" r="7.5" />
            <circle cx="12" cy="12" r="4" />
          </>
        );
      case 'door':
        return (
          <>
            <path d="M7 20V5.5A1.5 1.5 0 0 1 8.5 4h7A1.5 1.5 0 0 1 17 5.5V20" />
            <line x1="4" y1="20" x2="20" y2="20" />
            <circle cx="14.2" cy="12" r="0.8" fill={stroke} />
          </>
        );
      case 'sun':
        return (
          <>
            <circle cx="12" cy="12" r="4" />
            <line x1="12" y1="3.5" x2="12" y2="5.5" />
            <line x1="12" y1="18.5" x2="12" y2="20.5" />
            <line x1="3.5" y1="12" x2="5.5" y2="12" />
            <line x1="18.5" y1="12" x2="20.5" y2="12" />
            <line x1="6.2" y1="6.2" x2="7.6" y2="7.6" />
            <line x1="16.4" y1="16.4" x2="17.8" y2="17.8" />
          </>
        );
      case 'glasses':
        return (
          <>
            <circle cx="7.5" cy="13.5" r="3.5" />
            <circle cx="16.5" cy="13.5" r="3.5" />
            <path d="M11 13.2a2 2 0 0 1 2 0" />
            <path d="M4 13.2 5.5 8" />
            <path d="M20 13.2 18.5 8" />
          </>
        );
      case 'pill':
        return (
          <>
            <rect
              x="5"
              y="8.5"
              width="14"
              height="7"
              rx="3.5"
              transform="rotate(-35 12 12)"
            />
            <line x1="9.5" y1="9.5" x2="14.5" y2="14.5" />
          </>
        );
      case 'alert':
        return (
          <>
            <path d="M10.4 5.2a1.8 1.8 0 0 1 3.2 0l6.2 11.5A1.8 1.8 0 0 1 18.2 19H5.8a1.8 1.8 0 0 1-1.6-2.3l6.2-11.5Z" />
            <line x1="12" y1="9.5" x2="12" y2="13.5" />
            <circle cx="12" cy="16.2" r="0.7" fill={stroke} />
          </>
        );
      case 'bell':
        return (
          <>
            <path d="M6.5 16h11l-1.3-2.2V10a4.2 4.2 0 0 0-8.4 0v3.8L6.5 16Z" />
            <path d="M10.3 18.2a2 2 0 0 0 3.4 0" />
          </>
        );
      case 'music':
        return (
          <>
            <path d="M9 17V6.5l9-2V15" />
            <circle cx="6.8" cy="17" r="2.2" />
            <circle cx="15.8" cy="15" r="2.2" />
          </>
        );
      case 'star':
        return (
          <>
            <polygon points="12,4 14.4,9 19.8,9.7 15.8,13.5 16.8,19 12,16.3 7.2,19 8.2,13.5 4.2,9.7 9.6,9" />
          </>
        );
      case 'back':
        return (
          <>
            <polyline points="11,6 5,12 11,18" />
            <line x1="5" y1="12" x2="19" y2="12" />
          </>
        );
      case 'home':
        return (
          <>
            <polyline points="4,11 12,4.5 20,11" />
            <path d="M6.5 9.5V19h11V9.5" />
          </>
        );
      case 'more':
        return (
          <>
            <polyline points="9,6 15,12 9,18" />
          </>
        );
      case 'prev':
        return (
          <>
            <polyline points="15,6 9,12 15,18" />
          </>
        );
      case 'spark':
        return (
          <>
            <path d="M12 4.5 13.8 9.8 19.2 11.5 13.8 13.2 12 18.5 10.2 13.2 4.8 11.5 10.2 9.8Z" />
          </>
        );
      case 'settings':
        return (
          <>
            <circle cx="12" cy="12" r="3.2" />
            <path d="M12 3.5v2.2M12 18.3v2.2M3.5 12h2.2M18.3 12h2.2M6 6l1.6 1.6M16.4 16.4 18 18M18 6l-1.6 1.6M7.6 16.4 6 18" />
          </>
        );
    }
  };

  const svgEl = (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke={framed ? 'currentColor' : stroke}
      strokeWidth={resolvedStrokeWidth}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={framed ? undefined : className}
      aria-hidden="true"
    >
      {renderPaths()}
    </svg>
  );

  if (!framed) return svgEl;

  return (
    <span
      className={`cs3-picto-block ${accent} ${className ?? ''}`}
      style={{ width: size + 6, height: size + 6 }}
      aria-hidden="true"
    >
      {svgEl}
    </span>
  );
};
