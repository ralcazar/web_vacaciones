# Jornada semanal

La tabla `public.jornada_days` guarda por cuenta y fecha la duración exigida, la entrada, la salida y el lugar para comer. La cuenta se obtiene de la sesión de Supabase Auth y las políticas de seguridad por fila limitan el acceso a su titular. La vista consulta el calendario anual para determinar si hay un festivo, una ausencia, media licencia o teletrabajo.

La vista propone 07:30–14:30, jornada normal de 7 h 36 min y ningún lugar para comer en los días sin registros. La jornada intensiva exige 7 h. Las primeras 7 h trabajadas cuentan completas. Las siguientes cuentan a partir de las 8 h trabajadas. La media licencia reduce a la mitad la duración exigida. Los datos del antiguo HTML siguen en el almacenamiento local de ese navegador.

## Aplicar la migración en Supabase

Aplica [`20261230000001_jornada.sql`](../supabase/migrations/20261230000001_jornada.sql) antes de publicar la vista. En **SQL Editor**, abre una consulta nueva en el proyecto de esta aplicación, pega el archivo completo y ejecútalo una vez. Aplica también las demás migraciones pendientes del repositorio en el orden de sus nombres. Este método requiere reconciliar las versiones aplicadas manualmente en el historial antes de usar `supabase db push` en ese proyecto.

Si el proyecto ya usa el historial de migraciones de la CLI, ejecuta desde la raíz del repositorio `supabase link --project-ref <referencia>` si aún falta vincularlo. Comprueba las migraciones pendientes con `supabase db push --dry-run` y aplícalas con `supabase db push`. Consulta la [referencia de la CLI de Supabase](https://supabase.com/docs/reference/cli/supabase-db-push).
