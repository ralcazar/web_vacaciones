import { weekDates, type JornadaDay } from '../domain/jornada';
import { validatedWeekDays, type JornadaRepository } from './JornadaRepository';

export class InMemoryJornadaRepository implements JornadaRepository {
  private readonly days = new Map<string, JornadaDay>();

  async getWeek(monday: string): Promise<JornadaDay[]> {
    const week: JornadaDay[] = [];
    for (const date of weekDates(monday)) {
      const day = this.days.get(date);
      if (day) week.push({ ...day });
    }
    return week;
  }

  async saveDay(day: JornadaDay): Promise<void> {
    await this.saveWeek([day]);
  }

  async saveWeek(days: JornadaDay[]): Promise<void> {
    for (const { date, required, start, end, meal } of validatedWeekDays(days)) {
      this.days.set(date, { date, required, start, end, meal });
    }
  }
}
