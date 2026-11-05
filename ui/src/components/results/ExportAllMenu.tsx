import { useState, type JSX } from 'react';
import { Button, Icon, Menu, Portal, type ButtonProps } from '@chakra-ui/react';
import { ChevronDown, PackageOpen } from 'lucide-react';
import { toaster } from '@/components/ui/toaster-instance';
import { downloadBlob } from '@/utils/chartExport';
import { timestamp } from '@/utils/solverResult';
import { buildZip, type ZipEntry } from '@/utils/zip';

interface ExportAllMenuProps<F extends string> {
  formats: { value: F; label: string }[];
  /** Nome do zip, antes do formato e do timestamp */
  archiveName: string;
  /** Todos os arquivos de um formato; lança erro se algum não pode ser gerado */
  collect: (format: F) => Promise<ZipEntry[]>;
  disabled?: boolean;
  /** Estilo do botão, para ele seguir a barra em que está */
  buttonProps?: ButtonProps;
}

/** Zip com todos os gráficos ou planilhas do painel, no formato escolhido */
export function ExportAllMenu<F extends string>({
  formats,
  archiveName,
  collect,
  disabled = false,
  buttonProps,
}: ExportAllMenuProps<F>): JSX.Element {
  const [busy, setBusy] = useState<boolean>(false);

  const handleSelect = async (format: F): Promise<void> => {
    setBusy(true);
    try {
      const entries = await collect(format);
      const zip = await buildZip(entries);
      downloadBlob(zip, `${archiveName}_${format}_${timestamp()}.zip`);
    } catch (e: unknown) {
      toaster.create({
        title: 'Não foi possível exportar tudo',
        description: e instanceof Error ? e.message : String(e),
        type: 'error',
        duration: 6000,
        closable: true,
      });
    } finally {
      setBusy(false);
    }
  };

  return (
    <Menu.Root onSelect={(details) => void handleSelect(details.value as F)}>
      <Menu.Trigger asChild>
        <Button size="xs" variant="outline" colorPalette="gray" {...buttonProps} disabled={disabled} loading={busy}>
          <Icon as={PackageOpen} boxSize={3} /> Exportar tudo
          <Icon as={ChevronDown} boxSize={3} />
        </Button>
      </Menu.Trigger>
      <Portal>
        <Menu.Positioner>
          <Menu.Content minW="10rem">
            {formats.map(format => (
              <Menu.Item key={format.value} value={format.value} fontSize="xs">
                {format.label}
              </Menu.Item>
            ))}
          </Menu.Content>
        </Menu.Positioner>
      </Portal>
    </Menu.Root>
  );
}
