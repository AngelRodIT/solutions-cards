-- repaso conflicto cambio intento
--
-- Sin p_version:
-- - Reasignar un repaso guardado a otro intento con la misma fecha, programación y apoyo
--   exige confirmación en vez de sobrescribir la asociación.
-- - Pasar decision_ambigua de 'descartar' a 'yo' o 'equipo' solo añade el hecho y no
--   exige confirmación si no se pierde nada más.

create or replace function public.guardar_historial(p_historial jsonb, p_version uuid default null)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_owner text := (select auth.uid());
  v_caso  text := p_historial ->> 'caso';
  v_prep  uuid;
  v_marca uuid;
  v_nueva boolean;
  v_igual boolean;
  v_pierde boolean;
  v_repasos integer;
begin
  if v_owner is null then
    raise exception 'sin_sesion' using errcode = '42501';
  end if;

  insert into public.preparaciones (caso, origen, puesto, decision_ambigua, version_hechos)
  values (
    v_caso,
    p_historial ->> 'origen',
    p_historial ->> 'puesto',
    p_historial ->> 'decisionAmbigua',
    (p_historial ->> 'versionHechos')::integer
  )
  on conflict (owner_id, caso) do nothing;
  v_nueva := found;

  -- El bloqueo serializa dos guardados simultáneos de la misma preparación.
  select p.id, p.marca into v_prep, v_marca
    from public.preparaciones p
   where p.owner_id = v_owner and p.caso = v_caso
     for update;

  -- Lo que se iba a reemplazar se borró después del aviso.
  if v_nueva and p_version is not null then
    delete from public.preparaciones where id = v_prep;
    return jsonb_build_object('estado', 'conflicto');
  end if;

  if not v_nueva then
    select
      exists (
        select 1 from public.preparaciones p
         where p.id = v_prep
           and p.origen = p_historial ->> 'origen'
           and p.puesto = p_historial ->> 'puesto'
           and p.decision_ambigua = p_historial ->> 'decisionAmbigua'
           and p.version_hechos = (p_historial ->> 'versionHechos')::integer)
      and (
        select coalesce(jsonb_agg(jsonb_build_object(
                 'id', h.hecho_id, 'texto', h.texto, 'version', h.version, 'ambiguo', h.ambiguo,
                 'atribucion', h.atribucion, 'pagina', h.pagina) order by h.posicion), '[]'::jsonb)
          from public.hechos h where h.preparacion_id = v_prep) = p_historial -> 'hechos'
      and (select count(*) from public.intentos i where i.preparacion_id = v_prep)
          = jsonb_array_length(p_historial -> 'intentos')
      and not exists (
        select i.habilidad, i.turno, i.pregunta_id, i.pregunta_en, i.modalidad, i.texto,
               i.apoyo_maximo, i.version_hechos, i.revision, i.creado_en,
               i.dia_local, i.aplicado_a_repaso
          from public.intentos i where i.preparacion_id = v_prep
        except
        select x ->> 'habilidad', x ->> 'turno', x ->> 'preguntaId', x ->> 'preguntaEn',
               x ->> 'modalidad', x ->> 'texto', x ->> 'apoyoMaximo',
               (x ->> 'versionHechos')::integer, x -> 'revision', (x ->> 'creadoEn')::timestamptz,
               (x ->> 'diaLocal')::date, (x ->> 'aplicadoARepaso')::boolean
          from jsonb_array_elements(p_historial -> 'intentos') x)
      and (select count(*) from public.repasos r where r.preparacion_id = v_prep)
          = jsonb_array_length(p_historial -> 'repasos')
      and not exists (
        select r.habilidad, r.fecha, r.programado_en, r.modalidad, r.apoyo_recomendado,
               r.version_hechos, r.intervalo_dias, r.dia_programado, r.progresion,
               i.creado_en, i.pregunta_id
          from public.repasos r
          join public.intentos i on i.id = r.intento_id
         where r.preparacion_id = v_prep
        except
        select r ->> 'habilidad', (r ->> 'fecha')::date, (r ->> 'programadoEn')::timestamptz,
               r ->> 'modalidad', r ->> 'apoyoRecomendado', (r ->> 'versionHechos')::integer,
               (r ->> 'intervaloDias')::integer, (r ->> 'diaProgramado')::date, r ->> 'progresion',
               (x ->> 'creadoEn')::timestamptz, x ->> 'preguntaId'
          from jsonb_array_elements(p_historial -> 'repasos') r
          join jsonb_array_elements(p_historial -> 'intentos') x
            on x ->> 'id' = r ->> 'intentoId')
      into v_igual;

    if v_igual then
      return jsonb_build_object('estado', 'guardado');
    end if;

    if p_version is not null then
      if p_version <> v_marca then
        return jsonb_build_object('estado', 'conflicto', 'version', v_marca);
      end if;
    else
      -- Añadir no pierde nada. Cambiar o quitar algo que ya tenía valor, sí.
      select
        exists (
          select 1 from public.preparaciones p
           where p.id = v_prep and (
             (p.puesto <> '' and p.puesto is distinct from p_historial ->> 'puesto')
             or (p.origen <> 'none' and p.origen is distinct from p_historial ->> 'origen')
             or (p.decision_ambigua <> 'pendiente'
                 and not (p.decision_ambigua = 'descartar'
                          and p_historial ->> 'decisionAmbigua' in ('yo', 'equipo'))
                 and p.decision_ambigua is distinct from p_historial ->> 'decisionAmbigua')))
        or exists (
          select 1 from public.hechos h
           where h.preparacion_id = v_prep and not exists (
             select 1 from jsonb_array_elements(p_historial -> 'hechos') x
              where x ->> 'id' = h.hecho_id
                and x ->> 'texto' = h.texto
                and (h.atribucion is null or x ->> 'atribucion' = h.atribucion)
                and (h.pagina is null or (x ->> 'pagina')::integer = h.pagina)))
        or exists (
          select 1 from public.intentos i
           where i.preparacion_id = v_prep and not exists (
             select 1 from jsonb_array_elements(p_historial -> 'intentos') x
              where (x ->> 'creadoEn')::timestamptz = i.creado_en
                and x ->> 'preguntaId' = i.pregunta_id
                and x ->> 'preguntaEn' = i.pregunta_en
                and x ->> 'habilidad' = i.habilidad
                and x ->> 'turno' = i.turno
                and x ->> 'texto' = i.texto
                and x ->> 'apoyoMaximo' = i.apoyo_maximo
                and (x ->> 'versionHechos')::integer = i.version_hechos
                and (i.dia_local is null or (x ->> 'diaLocal')::date = i.dia_local)
                and (coalesce(i.aplicado_a_repaso, false) = false
                     or coalesce((x ->> 'aplicadoARepaso')::boolean, false) = true)
                and (coalesce(i.revision ->> 'referenceSentenceEn', '') = ''
                     or x -> 'revision' ->> 'referenceSentenceEn'
                        = i.revision ->> 'referenceSentenceEn')
                and (coalesce(i.revision ->> 'nextTurnTip', '') = ''
                     or x -> 'revision' ->> 'nextTurnTip' = i.revision ->> 'nextTurnTip')
                and coalesce(x -> 'revision' -> 'corrections', '[]'::jsonb)
                    @> coalesce(i.revision -> 'corrections', '[]'::jsonb)
                and coalesce(x -> 'revision' -> 'communicatedIdeas', '[]'::jsonb)
                    @> coalesce(i.revision -> 'communicatedIdeas', '[]'::jsonb)
                and coalesce(x -> 'revision' -> 'untranslatedFacts', '[]'::jsonb)
                    @> coalesce(i.revision -> 'untranslatedFacts', '[]'::jsonb)))
        -- Un repaso solo se sustituye por otro programado después; con la misma
        -- programación debe conservar fecha, apoyo, metadatos e intento asociado.
        or exists (
          select 1 from public.repasos r
          join public.intentos ri
            on ri.id = r.intento_id
           and ri.preparacion_id = v_prep
           where r.preparacion_id = v_prep and not exists (
             select 1 from jsonb_array_elements(p_historial -> 'repasos') x
              where x ->> 'habilidad' = r.habilidad
                and ((x ->> 'programadoEn')::timestamptz > r.programado_en
                     or ((x ->> 'programadoEn')::timestamptz = r.programado_en
                         and (x ->> 'fecha')::date = r.fecha
                         and x ->> 'apoyoRecomendado' = r.apoyo_recomendado
                         and (x ->> 'versionHechos')::integer = r.version_hechos
                         and (r.intervalo_dias is null
                              or (x ->> 'intervaloDias')::integer = r.intervalo_dias)
                         and (r.dia_programado is null
                              or (x ->> 'diaProgramado')::date = r.dia_programado)
                         and (r.progresion is null
                              or x ->> 'progresion' = r.progresion)
                         and exists (
                           select 1 from jsonb_array_elements(p_historial -> 'intentos') xi
                            where xi ->> 'id' = x ->> 'intentoId'
                              and (xi ->> 'creadoEn')::timestamptz = ri.creado_en
                              and xi ->> 'preguntaId' = ri.pregunta_id)))))
        into v_pierde;

      if v_pierde then
        return jsonb_build_object('estado', 'conflicto', 'version', v_marca);
      end if;
    end if;
  end if;

  update public.preparaciones
     set origen = p_historial ->> 'origen',
         puesto = p_historial ->> 'puesto',
         decision_ambigua = p_historial ->> 'decisionAmbigua',
         version_hechos = (p_historial ->> 'versionHechos')::integer,
         actualizado_en = now(),
         marca = gen_random_uuid()
   where id = v_prep;

  delete from public.repasos where preparacion_id = v_prep;

  delete from public.intentos i
   where i.preparacion_id = v_prep and not exists (
     select 1 from jsonb_array_elements(p_historial -> 'intentos') x
      where (x ->> 'creadoEn')::timestamptz = i.creado_en
        and x ->> 'preguntaId' = i.pregunta_id);

  delete from public.hechos where preparacion_id = v_prep;

  insert into public.hechos
    (preparacion_id, hecho_id, texto, version, ambiguo, atribucion, pagina, posicion)
  select v_prep, t.x ->> 'id', t.x ->> 'texto', (t.x ->> 'version')::integer,
         (t.x ->> 'ambiguo')::boolean, t.x ->> 'atribucion', (t.x ->> 'pagina')::integer, t.n
    from jsonb_array_elements(p_historial -> 'hechos') with ordinality as t (x, n);

  insert into public.intentos
    (preparacion_id, habilidad, turno, pregunta_id, pregunta_en, modalidad, texto,
     apoyo_maximo, version_hechos, revision, creado_en, dia_local, aplicado_a_repaso)
  select v_prep, x ->> 'habilidad', x ->> 'turno', x ->> 'preguntaId', x ->> 'preguntaEn',
         x ->> 'modalidad', x ->> 'texto', x ->> 'apoyoMaximo',
         (x ->> 'versionHechos')::integer, x -> 'revision', (x ->> 'creadoEn')::timestamptz,
         (x ->> 'diaLocal')::date, (x ->> 'aplicadoARepaso')::boolean
    from jsonb_array_elements(p_historial -> 'intentos') x
  on conflict (owner_id, preparacion_id, creado_en, pregunta_id) do update
    set habilidad         = excluded.habilidad,
        turno             = excluded.turno,
        pregunta_en       = excluded.pregunta_en,
        modalidad         = excluded.modalidad,
        texto             = excluded.texto,
        apoyo_maximo      = excluded.apoyo_maximo,
        version_hechos    = excluded.version_hechos,
        revision          = excluded.revision,
        dia_local         = excluded.dia_local,
        aplicado_a_repaso = excluded.aplicado_a_repaso;

  insert into public.repasos
    (preparacion_id, intento_id, habilidad, fecha, programado_en, modalidad,
     apoyo_recomendado, version_hechos, intervalo_dias, dia_programado, progresion)
  select v_prep, i.id, r ->> 'habilidad', (r ->> 'fecha')::date,
         (r ->> 'programadoEn')::timestamptz, r ->> 'modalidad',
         r ->> 'apoyoRecomendado', (r ->> 'versionHechos')::integer,
         (r ->> 'intervaloDias')::integer, (r ->> 'diaProgramado')::date, r ->> 'progresion'
    from jsonb_array_elements(p_historial -> 'repasos') r
    join jsonb_array_elements(p_historial -> 'intentos') x on x ->> 'id' = r ->> 'intentoId'
    join public.intentos i
      on i.preparacion_id = v_prep
     and i.creado_en = (x ->> 'creadoEn')::timestamptz
     and i.pregunta_id = x ->> 'preguntaId'
     and i.habilidad = r ->> 'habilidad';
  get diagnostics v_repasos = row_count;

  -- Un repaso sin su intento deshace todo el guardado.
  if v_repasos <> jsonb_array_length(p_historial -> 'repasos') then
    raise exception 'historial_incoherente' using errcode = '22023';
  end if;

  return jsonb_build_object('estado', 'guardado');
end;
$$;

revoke execute on function public.guardar_historial(jsonb, uuid) from public, anon;
grant execute on function public.guardar_historial(jsonb, uuid) to authenticated;
