import type { JSX } from 'react';
import { Button, Icon } from '@chakra-ui/react';
import { Download, FileJson } from 'lucide-react';

interface DownloadButtonsProps {
  onDownload: (format: 'csv' | 'json') => void;
  disabled?: boolean;
}

/** Par de botões CSV e JSON que exportam uma tabela de resultado */
export function DownloadButtons({ onDownload, disabled = false }: DownloadButtonsProps): JSX.Element {
  return (
    <>
      <Button
        size="xs" variant="outline" colorPalette="gray"
        onClick={() => onDownload('csv')} disabled={disabled}
      >
        <Icon as={Download} boxSize={3} /> CSV
      </Button>
      <Button
        size="xs" variant="outline" colorPalette="gray"
        onClick={() => onDownload('json')} disabled={disabled}
      >
        <Icon as={FileJson} boxSize={3} /> JSON
      </Button>
    </>
  );
}
