import { validateJornadaDay, weekMonday, type JornadaDay } from '../domain/jornada';

export interface JornadaRepository {
  getWeek(monday: string): Promise<JornadaDay[]>;
  saveDay(day: JornadaDay): Promise<void>;
  saveWeek(days: JornadaDay[]): Promise<void>;
}

export function validatedWeekDays(days: JornadaDay[]): JornadaDay[] {
  const dates = new Set<string>();
  let monday: string | undefined;

  for (const day of days) {
    validateJornadaDay(day);
    const dayMonday = weekMonday(day.date);
    monday ??= dayMonday;
    if (dayMonday !== monday) throw new Error('Todos los días deben corresponder a la misma semana.');
    if (dates.has(day.date)) throw new Error('La semana contiene una fecha repetida.');
    dates.add(day.date);
  }

  return [...days].sort((a, b) => a.date.localeCompare(b.date));
}
