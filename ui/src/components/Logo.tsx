import type { JSX } from 'react';
import { chakra } from '@chakra-ui/react';
import logoLight from '@/assets/logo.svg';
import logoDark from '@/assets/logo-dark.svg';

interface LogoProps {
  /** Largura e altura, em px */
  size: number;
  alt: string;
}

/** Logo do Atridis na versão do tema atual */
export function Logo({ size, alt }: LogoProps): JSX.Element {
  // Um número solto seria lido como token de espaçamento (40 → 10rem).
  const box = { w: `${size}px`, h: `${size}px`, flexShrink: 0 } as const;
  return (
    <>
      <chakra.img src={logoLight} alt={alt} {...box} _dark={{ display: 'none' }} />
      <chakra.img src={logoDark} alt={alt} {...box} display="none" _dark={{ display: 'block' }} />
    </>
  );
}
