-- cuenta historial aislado
--
-- Solo hechos confirmados, intentos en texto, ayuda usada y repasos. Nunca el PDF,
-- el texto del CV, la vacante completa ni borradores.
-- Las claves foráneas incluyen owner_id: una fila no puede colgar de otra persona.

create table public.preparaciones (
  id               uuid primary key default gen_random_uuid(),
  owner_id         text not null default auth.uid() references auth."user" (id) on delete cascade,
  caso             text not null check (caso in ('daniela-rios', 'custom')),
  origen           text not null check (origen in ('none', 'sample-pdf', 'uploaded-pdf', 'sin-cv')),
  puesto           text not null default '' check (char_length(puesto) <= 120),
  decision_ambigua text not null check (decision_ambigua in ('pendiente', 'yo', 'equipo', 'descartar')),
  version_hechos   integer not null check (version_hechos >= 1),
  creado_en        timestamptz not null default now(),
  actualizado_en   timestamptz not null default now(),
  -- Cambia en cada guardado: identifica lo que la persona vio antes de confirmar.
  marca            uuid not null default gen_random_uuid(),
  unique (owner_id, caso),
  unique (id, owner_id)
);
create index preparaciones_owner_idx on public.preparaciones (owner_id);

create table public.hechos (
  id             uuid primary key default gen_random_uuid(),
  owner_id       text not null default auth.uid() references auth."user" (id) on delete cascade,
  preparacion_id uuid not null,
  hecho_id       text not null check (char_length(hecho_id) between 1 and 100),
  texto          text not null check (char_length(texto) between 1 and 300),
  version        integer not null check (version >= 1),
  ambiguo        boolean not null,
  atribucion     text check (atribucion in ('yo', 'equipo')),
  pagina         integer check (pagina >= 1),
  posicion       integer not null,
  foreign key (preparacion_id, owner_id)
    references public.preparaciones (id, owner_id) on delete cascade,
  unique (owner_id, preparacion_id, hecho_id)
);
create index hechos_owner_idx on public.hechos (owner_id);
create index hechos_preparacion_idx on public.hechos (preparacion_id, owner_id);

create table public.intentos (
  id             uuid primary key default gen_random_uuid(),
  owner_id       text not null default auth.uid() references auth."user" (id) on delete cascade,
  preparacion_id uuid not null,
  habilidad      text not null check (habilidad in ('presentarse', 'explicar-proyecto')),
  turno          text not null check (turno in ('intento', 'reintento', 'transferencia')),
  pregunta_id    text not null check (char_length(pregunta_id) between 1 and 200),
  pregunta_en    text not null check (char_length(pregunta_en) <= 1000),
  modalidad      text not null check (modalidad = 'escrito'),
  texto          text not null check (char_length(texto) between 1 and 2000),
  apoyo_maximo   text not null check (apoyo_maximo in ('frase-completa', 'palabras-clave', 'sin-pistas')),
  version_hechos integer not null check (version_hechos >= 1),
  revision       jsonb not null check (octet_length(revision::text) <= 40000),
  creado_en      timestamptz not null,
  foreign key (preparacion_id, owner_id)
    references public.preparaciones (id, owner_id) on delete cascade,
  unique (owner_id, preparacion_id, creado_en, pregunta_id),
  unique (id, preparacion_id, owner_id)
);
create index intentos_owner_idx on public.intentos (owner_id);
create index intentos_preparacion_idx on public.intentos (preparacion_id, owner_id);

create table public.repasos (
  id                 uuid primary key default gen_random_uuid(),
  owner_id           text not null default auth.uid() references auth."user" (id) on delete cascade,
  preparacion_id     uuid not null,
  intento_id         uuid not null,
  habilidad          text not null check (habilidad in ('presentarse', 'explicar-proyecto')),
  fecha              date not null,
  programado_en      timestamptz not null,
  modalidad          text not null check (modalidad = 'escrito'),
  apoyo_recomendado  text not null check (apoyo_recomendado in ('frase-completa', 'palabras-clave', 'sin-pistas')),
  version_hechos     integer not null check (version_hechos >= 1),
  foreign key (preparacion_id, owner_id)
    references public.preparaciones (id, owner_id) on delete cascade,
  foreign key (intento_id, preparacion_id, owner_id)
    references public.intentos (id, preparacion_id, owner_id) on delete cascade,
  unique (owner_id, preparacion_id, habilidad)
);
create index repasos_owner_idx on public.repasos (owner_id);
create index repasos_preparacion_idx on public.repasos (preparacion_id, owner_id);
create index repasos_intento_idx on public.repasos (intento_id, preparacion_id, owner_id);

alter table public.preparaciones enable row level security;
alter table public.hechos enable row level security;
alter table public.intentos enable row level security;
alter table public.repasos enable row level security;

create policy "preparaciones_select_own" on public.preparaciones for select
  to authenticated using ((select auth.uid()) = owner_id);
create policy "preparaciones_insert_own" on public.preparaciones for insert
  to authenticated with check ((select auth.uid()) = owner_id);
create policy "preparaciones_update_own" on public.preparaciones for update
  to authenticated using ((select auth.uid()) = owner_id)
  with check ((select auth.uid()) = owner_id);
create policy "preparaciones_delete_own" on public.preparaciones for delete
  to authenticated using ((select auth.uid()) = owner_id);

create policy "hechos_select_own" on public.hechos for select
  to authenticated using ((select auth.uid()) = owner_id);
create policy "hechos_insert_own" on public.hechos for insert
  to authenticated with check ((select auth.uid()) = owner_id);
create policy "hechos_update_own" on public.hechos for update
  to authenticated using ((select auth.uid()) = owner_id)
  with check ((select auth.uid()) = owner_id);
create policy "hechos_delete_own" on public.hechos for delete
  to authenticated using ((select auth.uid()) = owner_id);

create policy "intentos_select_own" on public.intentos for select
  to authenticated using ((select auth.uid()) = owner_id);
create policy "intentos_insert_own" on public.intentos for insert
  to authenticated with check ((select auth.uid()) = owner_id);
create policy "intentos_update_own" on public.intentos for update
  to authenticated using ((select auth.uid()) = owner_id)
  with check ((select auth.uid()) = owner_id);
create policy "intentos_delete_own" on public.intentos for delete
  to authenticated using ((select auth.uid()) = owner_id);

create policy "repasos_select_own" on public.repasos for select
  to authenticated using ((select auth.uid()) = owner_id);
create policy "repasos_insert_own" on public.repasos for insert
  to authenticated with check ((select auth.uid()) = owner_id);
create policy "repasos_update_own" on public.repasos for update
  to authenticated using ((select auth.uid()) = owner_id)
  with check ((select auth.uid()) = owner_id);
create policy "repasos_delete_own" on public.repasos for delete
  to authenticated using ((select auth.uid()) = owner_id);

grant select, insert, update, delete on public.preparaciones to authenticated;
grant select, insert, update, delete on public.hechos to authenticated;
grant select, insert, update, delete on public.intentos to authenticated;
grant select, insert, update, delete on public.repasos to authenticated;

-- Guarda la instantánea de un navegador en una sola transacción. SECURITY INVOKER:
-- las políticas RLS se aplican a quien llama. Lo guardado queda igual a la instantánea.
-- Si ya es igual no se escribe nada. Una versión (p_version) que no sea la vigente se
-- rechaza; sin versión se pide confirmación cuando algo guardado se perdería.
create function public.guardar_historial(p_historial jsonb, p_version uuid default null)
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
               i.apoyo_maximo, i.version_hechos, i.revision, i.creado_en
          from public.intentos i where i.preparacion_id = v_prep
        except
        select x ->> 'habilidad', x ->> 'turno', x ->> 'preguntaId', x ->> 'preguntaEn',
               x ->> 'modalidad', x ->> 'texto', x ->> 'apoyoMaximo',
               (x ->> 'versionHechos')::integer, x -> 'revision', (x ->> 'creadoEn')::timestamptz
          from jsonb_array_elements(p_historial -> 'intentos') x)
      and (select count(*) from public.repasos r where r.preparacion_id = v_prep)
          = jsonb_array_length(p_historial -> 'repasos')
      and not exists (
        select r.habilidad, r.fecha, r.programado_en, r.modalidad, r.apoyo_recomendado,
               r.version_hechos, i.creado_en, i.pregunta_id
          from public.repasos r
          join public.intentos i on i.id = r.intento_id
         where r.preparacion_id = v_prep
        except
        select r ->> 'habilidad', (r ->> 'fecha')::date, (r ->> 'programadoEn')::timestamptz,
               r ->> 'modalidad', r ->> 'apoyoRecomendado', (r ->> 'versionHechos')::integer,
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
        -- Un repaso solo se sustituye por otro programado después.
        or exists (
          select 1 from public.repasos r
           where r.preparacion_id = v_prep and not exists (
             select 1 from jsonb_array_elements(p_historial -> 'repasos') x
              where x ->> 'habilidad' = r.habilidad
                and ((x ->> 'programadoEn')::timestamptz > r.programado_en
                     or ((x ->> 'programadoEn')::timestamptz = r.programado_en
                         and (x ->> 'fecha')::date = r.fecha
                         and x ->> 'apoyoRecomendado' = r.apoyo_recomendado))))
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
     apoyo_maximo, version_hechos, revision, creado_en)
  select v_prep, x ->> 'habilidad', x ->> 'turno', x ->> 'preguntaId', x ->> 'preguntaEn',
         x ->> 'modalidad', x ->> 'texto', x ->> 'apoyoMaximo',
         (x ->> 'versionHechos')::integer, x -> 'revision', (x ->> 'creadoEn')::timestamptz
    from jsonb_array_elements(p_historial -> 'intentos') x
  on conflict (owner_id, preparacion_id, creado_en, pregunta_id) do update
    set habilidad      = excluded.habilidad,
        turno          = excluded.turno,
        pregunta_en    = excluded.pregunta_en,
        modalidad      = excluded.modalidad,
        texto          = excluded.texto,
        apoyo_maximo   = excluded.apoyo_maximo,
        version_hechos = excluded.version_hechos,
        revision       = excluded.revision;

  insert into public.repasos
    (preparacion_id, intento_id, habilidad, fecha, programado_en, modalidad,
     apoyo_recomendado, version_hechos)
  select v_prep, i.id, r ->> 'habilidad', (r ->> 'fecha')::date,
         (r ->> 'programadoEn')::timestamptz, r ->> 'modalidad',
         r ->> 'apoyoRecomendado', (r ->> 'versionHechos')::integer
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
