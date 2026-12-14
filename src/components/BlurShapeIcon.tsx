import React from 'react';
import type { BlurShape } from '../types/editor';

interface BlurShapeIconProps {
  shape: BlurShape;
  className?: string;
}

export const BlurShapeIcon: React.FC<BlurShapeIconProps> = ({
  shape,
  className = 'w-7 h-7',
}) => {
  return (
    <svg viewBox="0 0 32 32" className={className} fill="currentColor" opacity={0.85}>
      {shape === 'square' && <rect x="6" y="6" width="20" height="20" />}
      {shape === 'rectangle' && <rect x="3" y="8" width="26" height="16" />}
      {shape === 'rounded' && <rect x="4" y="7" width="24" height="18" rx="5" />}
      {shape === 'circle' && <circle cx="16" cy="16" r="10" />}
      {shape === 'oval' && <ellipse cx="16" cy="16" rx="13" ry="8" />}
      {shape === 'diamond' && <polygon points="16,4 28,16 16,28 4,16" />}
      {shape === 'star' && (
        <polygon points="16,3 19.6,11.2 28.5,12.1 21.8,18 23.7,26.8 16,22.2 8.3,26.8 10.2,18 3.5,12.1 12.4,11.2" />
      )}
      {shape === 'heart' && (
        <path d="M16 27s-11-6.8-11-14.2C5 8.8 8.2 6 11.7 6c2 0 3.8 1 4.3 2.5C16.5 7 18.3 6 20.3 6 23.8 6 27 8.8 27 12.8 27 20.2 16 27 16 27z" />
      )}
    </svg>
  );
};
