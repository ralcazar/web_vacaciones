import type { SupabaseClient } from '@supabase/supabase-js';
import { weekDates, type JornadaDay } from '../domain/jornada';
import { validatedWeekDays, type JornadaRepository } from './JornadaRepository';

type JornadaRow = {
  date: string;
  required_minutes: JornadaDay['required'];
  start_minutes: number;
  end_minutes: number;
  meal: JornadaDay['meal'];
};

export class SupabaseJornadaRepository implements JornadaRepository {
  constructor(private readonly client: SupabaseClient) {}

  async getWeek(monday: string): Promise<JornadaDay[]> {
    const friday = weekDates(monday)[4]!;
    const { data, error } = await this.client.from('jornada_days')
      .select('date,required_minutes,start_minutes,end_minutes,meal')
      .gte('date', monday)
      .lte('date', friday)
      .order('date')
      .returns<JornadaRow[]>();
    if (error) throw error;

    return data.map(row => ({
      date: row.date,
      required: row.required_minutes,
      start: row.start_minutes,
      end: row.end_minutes,
      meal: row.meal,
    }));
  }

  async saveDay(day: JornadaDay): Promise<void> {
    await this.saveWeek([day]);
  }

  async saveWeek(days: JornadaDay[]): Promise<void> {
    const rows: JornadaRow[] = validatedWeekDays(days).map(day => ({
      date: day.date,
      required_minutes: day.required,
      start_minutes: day.start,
      end_minutes: day.end,
      meal: day.meal,
    }));
    if (rows.length === 0) return;

    const { error } = await this.client.from('jornada_days').upsert(rows, { onConflict: 'user_id,date' });
    if (error) throw error;
  }
}
