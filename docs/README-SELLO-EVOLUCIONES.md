# Sello server-side de evoluciones bloqueadas (F-C)

## Qué resuelve

El bloqueo permanente de evoluciones (requisito legal, Ley 20.584) era solo
cliente: `PatientEvolutionTab` escribe `locked` / `locked_at` / `locked_by`
dentro de `patients.data` JSONB, pero un `UPDATE` directo por API (con el
token de cualquier usuario autenticado de la clínica) podía editar o borrar
una evolución sellada sin que nada lo impidiera server-side.

`supabase/migrations/20261213140000_evolution_seal.sql` agrega el trigger
`patients_evolution_seal` (BEFORE UPDATE OR DELETE sobre `public.patients`)
que para todo caller que NO sea `service_role` ni el master:

| Operación sobre una evolución sellada (`locked: true`) | Resultado |
|---|---|
| Editar su `content` | RECHAZADA: `EVOLUCION_SELLADA` |
| Quitarle `locked` (desbloquear) | RECHAZADA: `EVOLUCION_SELLADA` |
| Eliminarla del array | RECHAZADA: `EVOLUCION_SELLADA` |
| Eliminar el paciente que porta sellos (DELETE) | RECHAZADA: `EVOLUCION_SELLADA` |

Permitido sin restricción (verificado con tests 4-10, 14):

- Añadir evoluciones nuevas (así funciona la errata, ver abajo).
- Editar evoluciones no bloqueadas (`locked: false` o `locked: null` — el
  demo y las fichas legacy siguen funcionando igual que hoy).
- Tocar todo el resto del JSONB (`personal`, agenda, etc.) y hacer UPDATE
  con el JSONB completo sin tocar las selladas (el flujo real del cliente:
  `savePatientData` reenvía `data` completo y el sello deja pasar porque
  las entradas selladas viajan idénticas).

`service_role` (edge functions, webhooks, mantenimiento/portabilidad de
datos) y el master (God Mode) quedan fuera del sello por diseño.

## Política de erratas (decisión del usuario)

Una vez bloqueada, una evolución **NUNCA** se desbloquea. Las erratas
futuras se registran como **entrada nueva tipo folio**: se añade una
evolución nueva (desbloqueada) que refiere la corrección
(`"ERRATA: la evolución del ... dice 16, corresponde 26"`). El registro
original no se toca, no se edita y no se elimina. Esta política está
documentada en el `COMMENT ON TRIGGER` de la migración.

## Cómo se identifica al que sella (cliente, sin cambios)

`PatientEvolutionTab.lockEvolution` escribe `locked_by:
session?.user?.email || 'Desconocido'`. El trigger NO valida ese campo:
vigila inmutabilidad del contenido, no la identidad del que selló. No hay
cambios en el cliente para esta migración.

## Aplicación

SQL Editor de Supabase (o `supabase db push`), archivo:

    supabase/migrations/20261213140000_evolution_seal.sql

Es idempotente (`CREATE OR REPLACE FUNCTION` + `DROP TRIGGER IF EXISTS` +
`CREATE TRIGGER`).

## Queries de prueba (verificadas en PostgreSQL 15)

Las siguientes pruebas se corrieron contra PostgreSQL 15 con la tabla
`patients` real (id `text`, `data` jsonb), una policy de aislamiento
`admin_email = auth.jwt()->>'email'` y el JWT de una clínica común
(`role: authenticated`). En el SQL Editor de Supabase NO sirven tal cual
(allí eres `postgres` y el sello no aplica: bypass); hay que
ejecutarlas como cliente autenticado, por ejemplo con supabase-js o
psql suplantando el rol:

```sql
-- Estado de partida: una evolución sellada (id 3), una abierta (id 2)
-- y una legacy con locked:null (id 1). p1 pertenece a clinica@test.cl.

SET ROLE authenticated;
SET request.jwt.claims TO '{"sub":"u1","email":"clinica@test.cl","role":"authenticated"}';

-- 1) Malicioso: desbloquear la sellada -> FALLA
UPDATE patients SET data = jsonb_set(data, '{clinical,evolutions,0,locked}', 'false'::jsonb)
WHERE id = 'p1';
-- ERROR: EVOLUCION_SELLADA: la evolución 3 está sellada y no puede desbloquearse

-- 2) Malicioso: editar el content de la sellada -> FALLA
UPDATE patients SET data = jsonb_set(data, '{clinical,evolutions,0,content}', '"cambio indebido"'::jsonb)
WHERE id = 'p1';
-- ERROR: EVOLUCION_SELLADA: la evolución 3 está sellada y su contenido es inmutable ...

-- 3) Malicioso: eliminar la sellada del array -> FALLA
UPDATE patients SET data = jsonb_set(data, '{clinical,evolutions}', (data #> '{clinical,evolutions}') - 0)
WHERE id = 'p1';
-- ERROR: EVOLUCION_SELLADA: la evolución 3 está sellada y no puede eliminarse de la ficha

-- 4) Errata tipo folio: añadir una evolución nueva -> OK (UPDATE 1)
UPDATE patients SET data = jsonb_set(data, '{clinical,evolutions}',
  (data #> '{clinical,evolutions}') || '[{"id":4,"date":"2026-12-13T12:00:00Z","content":"ERRATA: la evolucion 3 dice 16, corresponde 26","dentist":"clinica@test.cl","locked":false}]'::jsonb)
WHERE id = 'p1';

-- 5) Editar una desbloqueada -> OK (UPDATE 1)
UPDATE patients SET data = jsonb_set(data, '{clinical,evolutions,1,content}', '"abierta editada"'::jsonb)
WHERE id = 'p1';

-- 6) Flujo real del cliente (reenvía data completo) -> OK (UPDATE 1)
UPDATE patients SET data = data || '{"extra":1}'::jsonb WHERE id = 'p1';

-- 7) DELETE del paciente con sellos -> FALLA
DELETE FROM patients WHERE id = 'p1';
-- ERROR: EVOLUCION_SELLADA: el paciente tiene evoluciones selladas ...

-- 8) DELETE de un paciente SIN sellos -> OK (DELETE 1)
DELETE FROM patients WHERE id = 'p9';
```

Bypass verificado (tests 11-13): con `role: service_role` y con el email
del master, el desbloqueo y el DELETE pasan sin excepción.

## Notas de compatibilidad

- Comparación por `id` en texto (`e->>'id'`): inmune a que el cliente use
  `Date.now()` numérico.
- `locked: null` o ausente se trata como NO sellado (`COALESCE(..., false)`):
  los registros del demo/legacy no se rompen.
- La clave legacy `clinical.evolution` (singular) la migra el propio cliente
  al primer guardado; el sello vigila `clinical.evolutions`, que es donde
  escribe el cliente hoy.
- El sello NO impide tocar `locked_at`/`locked_by` de una sellada mientras
  `locked` y `content` no cambien (test 4). Si se quisiera congelar también
  esos dos campos, es una línea extra en el trigger (no pedido).
