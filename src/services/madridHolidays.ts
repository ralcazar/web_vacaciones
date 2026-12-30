import type { Holiday, HolidayScope } from '../domain/models';

type HolidayTuple = [monthDay: string, name: string, scope: HolidayScope];
export type HolidayCoverage = 'complete' | 'partial' | 'unavailable';

// Calendario laboral de Madrid capital. Fuentes para 2027
// https://www.boe.es/eli/es/res/2026/10/08/(1)
// https://www.bocm.es/boletin/CM_Orden_BOCM/2026/10/01/BOCM-20261001-19.PDF
// https://www.bocm.es/boletin/CM_Orden_BOCM/2026/12/14/BOCM-20261214-29.PDF
// https://www.madrid.es/portales/munimadrid/es/Inicio/Actividad-economica-y-hacienda/Empresa-y-comercio/Gestiones-y-tramites/Calendario-oficial-laboral-y-de-dias-inhabiles-y-festivos-2027-para-Madrid?vgnextchannel=b42c6d5ef88fe410VgnVCM1000000b205a0aRCRD&vgnextoid=f67c646ba5011a10VgnVCM100000891ecb1aRCRD
// Los festivos fijos propios del BdE (24 y 31 de diciembre) se gestionan
// por separado en domain/calendar y no forman parte del calendario oficial.
const calendars: Record<number, HolidayTuple[]> = {
  2025: [
    ['01-01','Año Nuevo','national'], ['01-06','Epifanía del Señor','national'], ['04-17','Jueves Santo','regional'],
    ['04-18','Viernes Santo','national'], ['05-01','Fiesta del Trabajo','national'], ['05-02','Fiesta de la Comunidad de Madrid','regional'],
    ['05-15','San Isidro Labrador','local'], ['07-25','Santiago Apóstol','regional'], ['08-15','Asunción de la Virgen','national'],
    ['11-01','Todos los Santos','national'], ['11-10','Nuestra Señora de la Almudena','local'], ['12-06','Día de la Constitución Española','national'],
    ['12-08','Inmaculada Concepción','national'], ['12-25','Natividad del Señor','national'],
  ],
  2026: [
    ['01-01','Año Nuevo','national'], ['01-06','Epifanía del Señor','national'], ['04-02','Jueves Santo','regional'],
    ['04-03','Viernes Santo','national'], ['05-01','Fiesta del Trabajo','national'], ['05-02','Fiesta de la Comunidad de Madrid','regional'],
    ['05-15','San Isidro Labrador','local'], ['08-15','Asunción de la Virgen','national'], ['10-12','Fiesta Nacional de España','national'],
    ['11-02','Todos los Santos (traslado)','regional'], ['11-09','Nuestra Señora de la Almudena','local'],
    ['12-07','Día de la Constitución Española (traslado)','regional'], ['12-08','Inmaculada Concepción','national'], ['12-25','Natividad del Señor','national'],
  ],
  // BOE 2027 identifica el traslado del 15 de agosto como fiesta nacional.
  // San José y Jueves Santo se muestran como regionales por la selección
  // autonómica, siguiendo el criterio de los calendarios anteriores.
  2027: [
    ['01-01','Año Nuevo','national'], ['01-06','Epifanía del Señor','national'],
    ['03-19','San José','regional'], ['03-25','Jueves Santo','regional'], ['03-26','Viernes Santo','national'],
    ['05-01','Fiesta del Trabajo','national'], ['05-15','San Isidro Labrador','local'],
    ['08-16','Asunción de la Virgen (traslado)','national'], ['10-12','Fiesta Nacional de España','national'],
    ['11-01','Todos los Santos','national'], ['11-09','Nuestra Señora de la Almudena','local'],
    ['12-06','Día de la Constitución Española','national'], ['12-08','Inmaculada Concepción','national'], ['12-25','Natividad del Señor','national'],
  ],
};

/** Indica la cobertura del calendario laboral publicado para Madrid capital.
 * En 2028 solo se conoce el 1 de enero por el art. 37.2 del Estatuto.
 */
export function madridHolidayCoverage(year: number): HolidayCoverage {
  if (calendars[year]) return 'complete';
  return year === 2028 ? 'partial' : 'unavailable';
}

export function madridHolidays(year: number): Holiday[] {
  const calendar = calendars[year];
  if (!calendar) throw new Error(`El calendario oficial de Madrid para ${year} no está disponible.`);
  return calendar.map(([monthDay, name, scope]) => ({ date: `${year}-${monthDay}`, name, scope }));
}

/** Vista de enero del año siguiente. El 1 de enero de 2028 es festivo
 * nacional no sustituible (art. 37.2, RDL 2/2015). La selección autonómica
 * y los festivos locales de 2028 quedan pendientes de publicación.
 */
export function madridJanuaryHolidays(year: number): Holiday[] {
  if (calendars[year]) return madridHolidays(year).filter(holiday => holiday.date.startsWith(`${year}-01-`));
  if (year === 2028) return [{ date: '2028-01-01', name: 'Año Nuevo', scope: 'national' }];
  return [];
}

/** Incorpora únicamente fechas oficiales ausentes. Un festivo ya guardado
 * conserva su nombre y ámbito, aunque coincida con una fecha oficial.
 */
export function mergeMadridHolidays(existing: Holiday[], year: number): Holiday[] {
  const byDate = new Map(existing.map(holiday => [holiday.date, holiday]));
  for (const holiday of madridHolidays(year)) {
    if (!byDate.has(holiday.date)) byDate.set(holiday.date, holiday);
  }
  return [...byDate.values()].sort((a, b) => a.date.localeCompare(b.date));
}
