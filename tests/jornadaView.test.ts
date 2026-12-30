import { describe, expect, it } from 'vitest';
import { HALF_LD_CODE } from '../src/domain/calendar';
import { emptyYear } from '../src/services/yearService';
import { calendarDayStatus, readCalendarRoute, shiftWeek } from '../src/views/jornada';

describe('Jornada semanal y calendario anual', () => {
  it('conserva el año de origen al abrir una semana que cruza diciembre y enero', () => {
    const url = new URL('https://example.test/mi-calendario/?year=2026&week=2026-12-28');
    expect(readCalendarRoute(url, 2027)).toEqual({ year: 2026, monday: '2026-12-28' });
    expect(shiftWeek('2026-12-28', 1)).toBe('2027-01-04');
  });

  it('rechaza fechas inexistentes y reconoce enlaces directos sin año', () => {
    expect(readCalendarRoute(new URL('https://example.test/?week=2027-02-29'), 2026)).toEqual({ year: 2026, monday: undefined });
    expect(readCalendarRoute(new URL('https://example.test/?week=2027-01-06'), 2026)).toEqual({ year: 2027, monday: '2027-01-04' });
  });

  it('distingue el saldo anterior, el teletrabajo y el medio día de libre disposición', () => {
    const previous = emptyYear(2026);
    const current = emptyYear(2027);
    previous.days['2027-01-04'] = { type: 'category', code: 'V60' };
    current.days['2027-01-05'] = { type: 'category', code: 'TT' };
    current.days['2027-01-07'] = { type: 'category', code: HALF_LD_CODE };
    const years = new Map([[2026, previous], [2027, current]]);
    expect(calendarDayStatus('2027-01-04', years).kind).toBe('leave');
    expect(calendarDayStatus('2027-01-05', years).kind).toBe('telework');
    expect(calendarDayStatus('2027-01-07', years).kind).toBe('half-leave');
  });

  it('respeta los festivos guardados y usa los publicados si falta el año', () => {
    const current = emptyYear(2027);
    current.days['2027-12-24'] = { type: 'category', code: 'TT' };
    current.holidays = [{ date: '2027-06-08', scope: 'local', name: 'Festivo personalizado' }];
    const years = new Map([[2027, current]]);
    expect(calendarDayStatus('2027-12-24', years).kind).toBe('holiday');
    expect(calendarDayStatus('2027-06-08', years).label).toBe('Festivo personalizado');
    expect(calendarDayStatus('2027-03-19', years).kind).toBe('office');
    expect(calendarDayStatus('2027-03-19', new Map()).label).toBe('San José');
  });
});
