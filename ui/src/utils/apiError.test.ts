import { describe, expect, it } from 'vitest';
import { describeException, failureText, readApiError } from '@/utils/apiError';

function reply(status: number, body?: unknown): Response {
  const text = body === undefined ? 'not json' : JSON.stringify(body);
  return new Response(text, { status, statusText: 'Status' });
}

async function messageOf(status: number, body?: unknown): Promise<string> {
  const failure = await readApiError(reply(status, body));
  expect(failure.kind).toBe('error');
  return failureText(failure);
}

describe('readApiError by status', () => {
  it.each([
    [408, 'O otimizador esgotou o tempo antes de encontrar uma solução. Aumente o tempo máximo das etapas.'],
    [500, 'Erro inesperado no servidor. Tente novamente; se o erro continuar, informe o responsável pelo Atridis.'],
    [502, 'O servidor do Atridis está fora do ar. Tente novamente em alguns minutos; se continuar, informe o responsável pelo Atridis.'],
    [503, 'O servidor do Atridis está indisponível no momento. Tente novamente em alguns minutos.'],
  ])('maps %i without a usable body', async (status, expected) => {
    expect(await messageOf(status)).toBe(expected);
  });

  it('never mentions the API or raw parameter names', async () => {
    for (const status of [400, 404, 408, 409, 413, 429, 500, 502, 503, 504]) {
      expect(await messageOf(status)).not.toMatch(/\bAPI\b|default_max|max_time|relax_obj/);
    }
  });

  it('falls back to the status message for the generic 500 string', async () => {
    expect(await messageOf(500, { detail: 'Erro interno do servidor.' }))
      .toBe(await messageOf(500));
  });

  it('names the status for an unmapped code', async () => {
    expect(await messageOf(418)).toContain('HTTP 418');
  });

  it('keeps the message the server wrote', async () => {
    expect(await messageOf(409, { detail: { message: 'Mensagem do servidor.', errors: [] } }))
      .toBe('Mensagem do servidor.');
    expect(await messageOf(409, { detail: 'Esta execução já terminou.' }))
      .toBe('Esta execução já terminou.');
  });
});

describe('readApiError validation', () => {
  it('returns the problems with their targets', async () => {
    const failure = await readApiError(reply(422, {
      detail: { errors: [{ code: 'V1', problem: 'p', fix: 'f', message: 'm', targets: [] }] },
    }));
    expect(failure.kind).toBe('validation');
    if (failure.kind === 'validation') expect(failure.problems[0].code).toBe('V1');
  });

  it('hides the Pydantic field names behind a generic message', async () => {
    const failure = await readApiError(reply(422, {
      detail: [{ loc: ['query', 'default_max_TO'], msg: 'x', type: 'y' }],
    }));
    expect(failure.kind).toBe('validation');
    expect(failureText(failure)).not.toContain('default_max_TO');
  });
});

describe('describeException', () => {
  it('describes a network failure', () => {
    expect(describeException(new TypeError('Failed to fetch'))).toBe(
      'Não foi possível conectar ao servidor do Atridis. Verifique sua conexão e se o '
      + 'indicador no cabeçalho mostra "Servidor disponível".',
    );
  });

  it('passes other errors through', () => {
    expect(describeException(new Error('x'))).toBe('x');
    expect(describeException('y')).toBe('y');
  });
});
