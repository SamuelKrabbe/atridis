import type { ClipboardEvent, JSX, KeyboardEvent } from 'react';
import { NumberInput, Text, VStack } from '@chakra-ui/react';
import {
  formatDecimal, isFilled, normalizePastedNumber, NUMBER_FORMAT_OPTIONS, NUMBER_LOCALE,
} from '@/utils/numberFormat';

/** Largura do campo numérico, para alinhar legendas e placeholders com ele */
export const FIELD_WIDTH = '140px';

export type NumberFieldProps = {
  /** NaN ou null contam como campo vazio */
  value: number;
  /** Recebe NaN quando o usuário esvazia o campo */
  onChange: (value: number) => void;
  min?: number;
  max?: number;
  step?: number;
  disabled?: boolean;
  /** Linha sob o campo que mostra o valor interpretado, ex.: em porcentagem */
  formatHint?: (value: number) => string;
  'aria-label'?: string;
};

// Em pt-BR o ponto separa milhar: "0.95" viraria 95 e seria cortado sem aviso. A vírgula
// entra como texto digitado para o próprio campo tratá-la.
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

/** Campo numérico pt-BR: vírgula decimal, sem agrupamento, ponto digitado vira vírgula */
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
        value={isFilled(value) ? formatDecimal(value) : ''}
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
      {formatHint && isFilled(value) && (
        <Text fontSize="xs" color="fg.muted">{formatHint(value)}</Text>
      )}
    </VStack>
  );
}
