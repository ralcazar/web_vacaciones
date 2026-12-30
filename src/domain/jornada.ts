export type JornadaRequired = 420 | 456;
export type JornadaMeal = '' | 'C' | 'T';

export type JornadaDay = {
  date: string;
  required: JornadaRequired;
  start: number;
  end: number;
  meal: JornadaMeal;
};

function parseIsoDate(date: string): Date {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || date.startsWith('0000-')) {
    throw new Error('La fecha debe tener el formato AAAA-MM-DD.');
  }
  const parsed = new Date(`${date}T00:00:00Z`);
  if (!Number.isFinite(parsed.getTime()) || formatIsoDate(parsed) !== date) {
    throw new Error('La fecha no es válida.');
  }
  return parsed;
}

function formatIsoDate(date: Date): string {
  return date.toISOString().slice(0, 10);
}

export function weekMonday(date: string): string {
  const monday = parseIsoDate(date);
  const daysSinceMonday = (monday.getUTCDay() + 6) % 7;
  monday.setUTCDate(monday.getUTCDate() - daysSinceMonday);
  return formatIsoDate(monday);
}

export function weekDates(monday: string): string[] {
  const date = parseIsoDate(monday);
  if (date.getUTCDay() !== 1) throw new Error('La semana debe empezar en lunes.');

  return Array.from({ length: 5 }, (_, offset) => {
    const weekday = new Date(date);
    weekday.setUTCDate(date.getUTCDate() + offset);
    return formatIsoDate(weekday);
  });
}

export function validateJornadaDay(day: JornadaDay): void {
  const weekday = parseIsoDate(day.date).getUTCDay();
  if (weekday === 0 || weekday === 6) throw new Error('La jornada debe corresponder a un día laborable de lunes a viernes.');
  if (day.required !== 420 && day.required !== 456) throw new Error('La duración exigida debe ser de 7 h o 7 h 36 min.');
  if (!isQuarterHour(day.start, 450, 540) || !isQuarterHour(day.end, 840, 1200)) {
    throw new Error('Elige una entrada entre las 07:30 y las 09:00 y una salida entre las 14:00 y las 20:00, en intervalos de 15 minutos.');
  }
  if (day.meal !== '' && day.meal !== 'C' && day.meal !== 'T') throw new Error('La opción de comida no es válida.');
}

function isQuarterHour(value: number, min: number, max: number): boolean {
  return Number.isInteger(value) && value >= min && value <= max && value % 15 === 0;
}

export function defaultJornadaDay(date: string, required: JornadaRequired = 456): JornadaDay {
  const day: JornadaDay = { date, required, start: 450, end: 870, meal: '' };
  validateJornadaDay(day);
  return day;
}

export function calculateJornadaDay(day: JornadaDay, absent: boolean, halfLeave = false): { worked: number; effective: number; required: number } {
  if (absent) return { worked: 0, effective: 0, required: 0 };

  const worked = day.end - day.start;
  const effective = Math.min(worked, 420) + Math.max(0, worked - 480);
  const required = halfLeave ? day.required / 2 : day.required;
  return { worked, effective, required };
}
