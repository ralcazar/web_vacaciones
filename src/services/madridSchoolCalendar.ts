import type { Holiday } from '../domain/models';
import { madridJanuaryHolidays } from './madridHolidays';

export interface SchoolNonTeachingDay {
  date: string;
  name: string;
}

type SchoolDayTuple = [monthDay: string, name: string];
type JanuaryCalendar = { holidays: Holiday[] };
export type SchoolCalendarCoverage = 'complete' | 'partial' | 'unavailable';

// Días comunes de vacaciones y otros días no lectivos para colegios e
// institutos. Los festivos laborales se muestran por separado. El verano
// queda fuera de esta vista por las diferencias entre enseñanzas.
// BOCM curso 2025/26
// https://bocm.es/boletin/CM_Orden_BOCM/2025/05/13/BOCM-20250513-17.PDF
// BOCM curso 2026/27, Orden 2034/2026
// https://www.comunidad.madrid/docs/2026-06/bocm-131-04-06-2026_orden-2034-calendario-escolar-curso-2026-27.pdf?VersionId=po3LajAo9m6cZG1aVthUe8TvIXMRUAjs
const schoolCalendars: Record<number, SchoolDayTuple[]> = {
  2025: [
    ['01-02', 'Vacaciones de Navidad'], ['01-03', 'Vacaciones de Navidad'],
    ['01-07', 'Vacaciones de Navidad'], ['02-28', 'Día no lectivo'],
    ['03-03', 'Día no lectivo'], ['04-11', 'Vacaciones de Semana Santa'],
    ['04-14', 'Vacaciones de Semana Santa'], ['04-15', 'Vacaciones de Semana Santa'],
    ['04-16', 'Vacaciones de Semana Santa'], ['04-21', 'Vacaciones de Semana Santa'],
    ['10-13', 'Día no lectivo'], ['11-03', 'Día no lectivo'],
    ['12-22', 'Vacaciones de Navidad'], ['12-23', 'Vacaciones de Navidad'],
    ['12-26', 'Vacaciones de Navidad'], ['12-29', 'Vacaciones de Navidad'],
    ['12-30', 'Vacaciones de Navidad'],
  ],
  2026: [
    ['01-02', 'Vacaciones de Navidad'], ['01-05', 'Vacaciones de Navidad'],
    ['01-07', 'Día no lectivo'], ['03-27', 'Día no lectivo'],
    ['03-30', 'Vacaciones de Semana Santa'], ['03-31', 'Vacaciones de Semana Santa'],
    ['04-01', 'Vacaciones de Semana Santa'], ['04-06', 'Día no lectivo'],
    ['04-02', 'Vacaciones de Semana Santa'], ['04-03', 'Vacaciones de Semana Santa'],
    ['12-23', 'Vacaciones de Navidad'], ['12-24', 'Vacaciones de Navidad'],
    ['12-25', 'Vacaciones de Navidad'], ['12-28', 'Vacaciones de Navidad'],
    ['12-29', 'Vacaciones de Navidad'], ['12-30', 'Vacaciones de Navidad'],
    ['12-31', 'Vacaciones de Navidad'],
  ],
  // El curso 2027/28 aún no tiene calendario publicado. No se estiman
  // días de septiembre a diciembre ni las vacaciones de Navidad de 2027.
  2027: [
    ['01-04', 'Vacaciones de Navidad'], ['01-05', 'Vacaciones de Navidad'],
    ['01-07', 'Día no lectivo · Comunidad y Madrid capital'],
    ['01-08', 'Día no lectivo · Comunidad y Madrid capital'],
    ['02-12', 'Día no lectivo'], ['02-15', 'Día no lectivo'],
    ['03-19', 'Día no lectivo'], ['03-22', 'Vacaciones de Semana Santa'],
    ['03-23', 'Vacaciones de Semana Santa'], ['03-24', 'Vacaciones de Semana Santa'],
    ['03-25', 'Vacaciones de Semana Santa'], ['03-26', 'Vacaciones de Semana Santa'],
    ['03-29', 'Día no lectivo'],
  ],
};

/** Cobertura de los días escolares comunes para el año natural, excluido
 * el verano. No contempla ajustes particulares de cada centro.
 */
export function madridSchoolCoverage(year: number): SchoolCalendarCoverage {
  if (!schoolCalendars[year]) return 'unavailable';
  return schoolCalendars[year + 1] ? 'complete' : 'partial';
}

export function madridSchoolNonTeachingDays(year: number): SchoolNonTeachingDay[] {
  const calendar = schoolCalendars[year];
  if (!calendar) throw new Error(`El calendario lectivo de la Comunidad de Madrid para ${year} no está disponible.`);
  return calendar.map(([monthDay, name]) => ({ date: `${year}-${monthDay}`, name }));
}

export function madridJanuaryCalendar(year: number): JanuaryCalendar {
  return { holidays: madridJanuaryHolidays(year) };
}

export function madridJanuaryNonTeachingDays(year: number): SchoolNonTeachingDay[] {
  return (schoolCalendars[year] ?? [])
    .filter(([monthDay]) => monthDay.startsWith('01-'))
    .map(([monthDay, name]) => ({ date: `${year}-${monthDay}`, name }));
}
