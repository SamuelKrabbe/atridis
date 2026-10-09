import type { ClipboardEvent, JSX, KeyboardEvent } from 'react';
import { NumberInput, Text, VStack } from '@chakra-ui/react';
import {
  formatDecimal, normalizePastedNumber, NUMBER_FORMAT_OPTIONS, NUMBER_LOCALE,
} from '@/utils/numberFormat';

/** Width of a number field, for captions and placeholders that must line up with one */
export const FIELD_WIDTH = '140px';

export type NumberFieldProps = {
  value: number;
  onChange: (value: number) => void;
  min?: number;
  max?: number;
  step?: number;
  disabled?: boolean;
  /** Line under the field that reads the value back, e.g. as a percentage */
  formatHint?: (value: number) => string;
  'aria-label'?: string;
};

// pt-BR reads a point as a thousands separator: "0.95" would become 95 and be
// clamped silently. Inserted as text so the field's own input handling runs.
function insertText(text: string): void {
  document.execCommand('insertText', false, text);
}

function typePointAsComma(e: KeyboardEvent<HTMLInputElement>): void {
  if (e.key !== '.') return;
  e.preventDefault();
  insertText(',');
}

function pasteAsNumber(e: ClipboardEvent<HTMLInputElement>): void {
  e.preventDefault();
  insertText(normalizePastedNumber(e.clipboardData.getData('text')));
}

/** A pt-BR number input: decimal comma, no grouping, a typed point taken as the comma */
export function NumberField({
  value,
  onChange,
  min,
  max,
  step = 1,
  disabled = false,
  formatHint,
  'aria-label': ariaLabel,
}: NumberFieldProps): JSX.Element {
  return (
    <VStack align="end" gap={1} width={FIELD_WIDTH}>
      <NumberInput.Root
        // An emptied field holds NaN, which would print into the input as "NaN".
        value={Number.isNaN(value) ? '' : formatDecimal(value)}
        onValueChange={(e) => onChange(e.valueAsNumber)}
        locale={NUMBER_LOCALE}
        formatOptions={NUMBER_FORMAT_OPTIONS}
        min={min}
        max={max}
        step={step}
        disabled={disabled}
        width="100%"
      >
        <NumberInput.Input
          aria-label={ariaLabel}
          onKeyDown={typePointAsComma}
          onPaste={pasteAsNumber}
        />
        <NumberInput.Control>
          <NumberInput.IncrementTrigger />
          <NumberInput.DecrementTrigger />
        </NumberInput.Control>
      </NumberInput.Root>
      {formatHint && (
        <Text fontSize="xs" color="fg.muted">{formatHint(value)}</Text>
      )}
    </VStack>
  );
}
