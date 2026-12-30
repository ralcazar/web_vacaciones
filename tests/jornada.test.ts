import { createClient } from '@supabase/supabase-js';
import { describe, expect, it, vi } from 'vitest';
import { calculateJornadaDay, defaultJornadaDay, validateJornadaDay, weekDates, weekMonday, type JornadaDay } from '../src/domain/jornada';
import { InMemoryJornadaRepository } from '../src/repositories/InMemoryJornadaRepository';
import { SupabaseJornadaRepository } from '../src/repositories/SupabaseJornadaRepository';

const monday = '2026-12-28';
const mondayDay = defaultJornadaDay(monday);

describe('fechas de jornada', () => {
  it('encuentra el lunes de un domingo y devuelve cinco fechas cruzando el año', () => {
    expect(weekMonday('2027-01-03')).toBe(monday);
    expect(weekDates(monday)).toEqual(['2026-12-28', '2026-12-29', '2026-12-30', '2026-12-31', '2027-01-01']);
    expect(weekMonday('2027-03-28')).toBe('2027-03-22');
    expect(weekMonday('2027-10-31')).toBe('2027-10-25');
  });

  it('rechaza fechas inexistentes, fechas mal formadas e inicios que no sean lunes', () => {
    expect(() => weekMonday('2027-02-29')).toThrow();
    expect(() => weekMonday('2027-1-04')).toThrow();
    expect(() => weekDates('2027-01-01')).toThrow();
  });
});

describe('cálculo de jornada', () => {
  it('conserva los valores iniciales normal e intensivo', () => {
    expect(mondayDay).toEqual({ date: monday, required: 456, start: 450, end: 870, meal: '' });
    expect(defaultJornadaDay(monday, 420)).toEqual({ ...mondayDay, required: 420 });
  });

  it.each([[855, 405, 405], [870, 420, 420], [900, 450, 420], [930, 480, 420], [945, 495, 435]])(
    'calcula la pausa automática con salida en el minuto %s', (end, worked, effective) => {
      expect(calculateJornadaDay({ ...mondayDay, end }, false)).toEqual({ worked, effective, required: 456 });
    },
  );

  it('ajusta la duración exigida con media licencia y excluye días ausentes', () => {
    expect(calculateJornadaDay(mondayDay, false, true)).toEqual({ worked: 420, effective: 420, required: 228 });
    expect(calculateJornadaDay({ ...mondayDay, required: 420 }, false, true).required).toBe(210);
    expect(calculateJornadaDay(mondayDay, true, true)).toEqual({ worked: 0, effective: 0, required: 0 });
  });

  it.each([
    { date: '2027-01-02' }, { start: 455 }, { start: 555 }, { end: 839 }, { end: 1205 },
    { end: 845 }, { required: 450 }, { meal: 'X' },
  ])('rechaza valores de entrada inválidos (%j)', values => {
    expect(() => validateJornadaDay({ ...mondayDay, ...values } as JornadaDay)).toThrow();
  });
});

describe('repositorio de jornada', () => {
  it('devuelve los días guardados en la semana en orden y permite editarlos', async () => {
    const repository = new InMemoryJornadaRepository();
    const friday = defaultJornadaDay('2027-01-01');
    await repository.saveWeek([friday, mondayDay]);
    await repository.saveDay({ ...mondayDay, meal: 'C' });
    await repository.saveDay(defaultJornadaDay('2027-01-04'));
    expect(await repository.getWeek(monday)).toEqual([{ ...mondayDay, meal: 'C' }, friday]);
  });

  it('valida todo el lote antes de guardar ningún día', async () => {
    const repository = new InMemoryJornadaRepository();
    await expect(repository.saveWeek([mondayDay, { ...mondayDay, date: '2026-12-29', start: 451 }])).rejects.toThrow();
    await expect(repository.saveWeek([mondayDay, mondayDay])).rejects.toThrow();
    await expect(repository.saveWeek([mondayDay, defaultJornadaDay('2027-01-04')])).rejects.toThrow();
    expect(await repository.getWeek(monday)).toEqual([]);
  });

  it('lee por intervalo y guarda en una sola petición usando la clave de cuenta y fecha', async () => {
    const row = { date: monday, required_minutes: 456, start_minutes: 450, end_minutes: 870, meal: '' };
    const fetch = vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => init?.method === 'POST'
      ? new Response(null, { status: 201 })
      : Response.json([row]));
    const repository = new SupabaseJornadaRepository(createClient('https://example.test', 'public-key', {
      auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
      global: { fetch },
    }));
    expect(await repository.getWeek(monday)).toEqual([mondayDay]);
    const readUrl = new URL(String(fetch.mock.calls[0]?.[0]));
    expect(readUrl.pathname).toBe('/rest/v1/jornada_days');
    expect(readUrl.searchParams.getAll('date')).toEqual(['gte.2026-12-28', 'lte.2027-01-01']);

    await repository.saveWeek([defaultJornadaDay('2027-01-01', 420), mondayDay]);
    expect(fetch).toHaveBeenCalledTimes(2);
    const [writeInput, writeInit] = fetch.mock.calls[1]!;
    expect(new URL(String(writeInput)).searchParams.get('on_conflict')).toBe('user_id,date');
    expect(writeInit?.method).toBe('POST');
    expect(JSON.parse(String(writeInit?.body))).toEqual([row, { ...row, date: '2027-01-01', required_minutes: 420 }]);
  });
});
