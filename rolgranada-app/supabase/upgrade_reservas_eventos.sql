CREATE OR REPLACE FUNCTION public.unirse_partida_evento(p_sesion_id uuid)
RETURNS void
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_user_id uuid := auth.uid();
  v_partida_id uuid;
  v_fecha date;
  v_hora_fin time without time zone;
  v_participantes_max integer;
  v_dm_id uuid;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'Debes iniciar sesión para reservar un sitio.' USING ERRCODE = '42501';
  END IF;

  SELECT sesion.partida_id, evento.fecha, evento.hora_fin,
         partida.participantes_max, partida.dm_id
  INTO v_partida_id, v_fecha, v_hora_fin, v_participantes_max, v_dm_id
  FROM public.sesiones sesion
  JOIN public.eventos_comunidad evento ON evento.id = sesion.evento_comunidad_id
  JOIN public.partidas partida ON partida.id = sesion.partida_id
  WHERE sesion.id = p_sesion_id
  FOR UPDATE OF evento, partida;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'La mesa no pertenece a un evento disponible.' USING ERRCODE = 'P0002';
  END IF;
  IF v_user_id = v_dm_id THEN
    RAISE EXCEPTION 'El DM no puede reservar sitio en su propia mesa.' USING ERRCODE = '22023';
  END IF;
  IF v_fecha < (now() AT TIME ZONE 'Europe/Madrid')::date
    OR (v_fecha + v_hora_fin) AT TIME ZONE 'Europe/Madrid' <= now() THEN
    RAISE EXCEPTION 'Este evento ya ha terminado.' USING ERRCODE = '22023';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.partidas
    WHERE id = v_partida_id AND estado = 'abierta'
  ) THEN
    RAISE EXCEPTION 'La mesa no está abierta para nuevas reservas.' USING ERRCODE = '22023';
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.partida_participantes
    WHERE partida_id = v_partida_id
      AND user_id = v_user_id
      AND lower(trim(coalesce(estado, ''))) = 'aceptado'
  ) THEN
    RETURN;
  END IF;
  IF (
    SELECT count(*) FROM public.partida_participantes
    WHERE partida_id = v_partida_id
      AND lower(trim(coalesce(estado, ''))) = 'aceptado'
  ) >= v_participantes_max THEN
    RAISE EXCEPTION 'La mesa está completa.' USING ERRCODE = '22023';
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.partida_participantes
    WHERE partida_id = v_partida_id AND user_id = v_user_id
  ) THEN
    UPDATE public.partida_participantes
    SET estado = 'aceptado'
    WHERE partida_id = v_partida_id AND user_id = v_user_id;
  ELSE
    INSERT INTO public.partida_participantes (partida_id, user_id, estado)
    VALUES (v_partida_id, v_user_id, 'aceptado');
  END IF;
END;
$$;

ALTER FUNCTION public.unirse_partida_evento(uuid) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.unirse_partida_evento(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.unirse_partida_evento(uuid) TO authenticated, service_role;

NOTIFY pgrst, 'reload schema';
