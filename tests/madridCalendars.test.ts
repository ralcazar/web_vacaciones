import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { InMemoryCalendarRepository } from '../src/repositories/InMemoryCalendarRepository';
import { madridHolidayCoverage, madridHolidays, mergeMadridHolidays } from '../src/services/madridHolidays';
import { madridJanuaryCalendar, madridJanuaryNonTeachingDays, madridSchoolCoverage, madridSchoolNonTeachingDays } from '../src/services/madridSchoolCalendar';
import { emptyYear, loadOrCreateYear } from '../src/services/yearService';

describe('calendario laboral de Madrid capital', () => {
  it('incluye las 12 fiestas autonómicas/nacionales y las dos locales de 2027', () => {
    const holidays = madridHolidays(2027);
    expect(holidays).toHaveLength(14);
    expect(new Set(holidays.map(h => h.date)).size).toBe(14);
    expect(holidays.filter(h => h.scope === 'local').map(h => h.date)).toEqual(['2027-05-15', '2027-11-09']);
    expect(holidays.map(h => h.date.slice(5))).toEqual([
      '01-01', '01-06', '03-19', '03-25', '03-26', '05-01', '05-15',
      '08-16', '10-12', '11-01', '11-09', '12-06', '12-08', '12-25',
    ]);
  });

  it('distingue el año completo de la información legal disponible para enero de 2028', () => {
    expect(madridHolidayCoverage(2027)).toBe('complete');
    expect(madridHolidayCoverage(2028)).toBe('partial');
    expect(madridHolidayCoverage(2030)).toBe('unavailable');
    expect(madridJanuaryCalendar(2028).holidays).toEqual([{ date: '2028-01-01', name: 'Año Nuevo', scope: 'national' }]);
    expect(() => madridHolidays(2028)).toThrow('no está disponible');
  });

  it('conserva los festivos manuales al incorporar los oficiales', () => {
    const manual = [
      { date: '2027-01-01', name: 'Nombre personalizado', scope: 'local' as const },
      { date: '2027-06-10', name: 'Festivo propio', scope: 'local' as const },
    ];
    const result = mergeMadridHolidays(manual, 2027);
    expect(result).toHaveLength(15);
    expect(result).toContainEqual(manual[0]);
    expect(result).toContainEqual(manual[1]);
    expect(mergeMadridHolidays(result, 2027)).toEqual(result);
  });

  it('inicializa años nuevos y conserva intactos los años guardados', async () => {
    const repository = new InMemoryCalendarRepository();
    const created = await loadOrCreateYear(repository, 2027);
    expect(created.holidays).toEqual(madridHolidays(2027));
    created.holidays = [{ date: '2027-01-01', name: 'Personalizado', scope: 'local' }];
    await repository.saveYear(created);
    expect((await loadOrCreateYear(repository, 2027)).holidays).toEqual(created.holidays);
    expect((await loadOrCreateYear(repository, 2028)).holidays).toEqual([]);
    expect(emptyYear(2027).holidays).toEqual([]);
  });

  it('mantiene sincronizada la migración de 2027 con el calendario publicado', () => {
    const sql = readFileSync(new URL('../supabase/migrations/20261230233012_holidays_2027.sql', import.meta.url), 'utf8');
    const rows = [...sql.matchAll(/\('(2027-\d\d-\d\d)', '([^']+)', '(national|regional|local)'\)/g)]
      .map(([, date, name, scope]) => ({ date, name, scope }));
    expect(rows).toEqual(madridHolidays(2027));
    expect(sql).toContain('on conflict (user_id, date) do nothing');
  });
});

describe('calendario escolar de Madrid', () => {
  it('respeta los días oficiales del curso 2026/27', () => {
    const days = madridSchoolNonTeachingDays(2027);
    for (const date of ['2027-01-07', '2027-01-08', '2027-02-12', '2027-02-15', '2027-03-19', '2027-03-29']) {
      expect(days).toContainEqual(expect.objectContaining({ date, name: expect.stringContaining('no lectivo') }));
    }
    expect(days).toContainEqual({ date: '2027-03-22', name: 'Vacaciones de Semana Santa' });
    expect(days).toContainEqual({ date: '2027-03-26', name: 'Vacaciones de Semana Santa' });
    expect(days.every(day => day.date < '2027-07-01')).toBe(true);
    expect(madridSchoolNonTeachingDays(2026)).toContainEqual({ date: '2026-04-06', name: 'Día no lectivo' });
    expect(madridSchoolNonTeachingDays(2026).some(day => day.date === '2026-02-27')).toBe(false);
  });

  it('no inventa días del curso 2027/28 ni de enero de 2028', () => {
    expect(madridSchoolCoverage(2026)).toBe('complete');
    expect(madridSchoolCoverage(2027)).toBe('partial');
    expect(madridSchoolCoverage(2028)).toBe('unavailable');
    expect(madridJanuaryNonTeachingDays(2028)).toEqual([]);
    expect(() => madridSchoolNonTeachingDays(2028)).toThrow('no está disponible');
  });
});
