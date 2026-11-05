import type { JSX } from 'react';
import { chakra } from '@chakra-ui/react';
import logoLight from '@/assets/logo.svg';
import logoDark from '@/assets/logo-dark.svg';

interface LogoProps {
  /** Width and height, in px */
  size: number;
  alt: string;
}

/**
 * The Atridis mark, switched with the app's theme
 */
export function Logo({ size, alt }: LogoProps): JSX.Element {
  // A bare number would read as a spacing token (40 → 10rem).
  const box = { w: `${size}px`, h: `${size}px`, flexShrink: 0 } as const;
  return (
    <>
      <chakra.img src={logoLight} alt={alt} {...box} _dark={{ display: 'none' }} />
      <chakra.img src={logoDark} alt={alt} {...box} display="none" _dark={{ display: 'block' }} />
    </>
  );
}
