import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { Dispatch, DragEvent, KeyboardEvent, PointerEvent as ReactPointerEvent, ReactNode, SetStateAction } from 'react';
import { armaVacia } from './wotfTipos';
import type { Arma, AttrKey, FichaData, FotoPosicion, Item } from './wotfTipos';
import './WotfFicha.css';

type Grupo = 'equipada' | 'banco';
type Pos = { grupo: Grupo; i: number };
interface Formula {
  vida: (fue: number, pro: number, niv: number) => number; vidaTxt: string;
  wp: (pro: number, fue: number, arm: number) => number; wpTxt: string;
}

/* ==========================================================================
   Datos y reglas del juego
   ========================================================================== */

const mitad = (n: number) => Math.floor(n / 2);
const FOTO_CENTRADA: FotoPosicion = { x: 50, y: 50, zoom: 100 };

/** Recurso de casting según la clase. */
const CLASES: Record<string, string> = {
  Guerrero: 'Cargas', Chispero: 'Hierro', Fraguador: 'FP', Yuncador: 'Hierro', Consertador: 'FP', Excipiador: 'Control',
};

/** Vida y WP máximos (con su explicación) según la raza. */
const BASE: Formula = { vida: (f, _p, n) => f * 2 + n, vidaTxt: 'FUE×2 + Nivel', wp: (p, _f, a) => mitad(p) + a, wpTxt: '½PRO + Armadura' };
const RAZAS: Record<string, Formula> = {
  Ninguna: { vida: () => 0, vidaTxt: '—', wp: () => 0, wpTxt: '—' },
  Escoria: { vida: (f, p, n) => f * 2 + n + p * 2, vidaTxt: 'FUE×2 + Nivel + PRO×2', wp: (_p, _f, a) => a, wpTxt: 'Armadura' },
  Forjado: { vida: () => 0, vidaTxt: '—', wp: (p, f, a) => mitad(p) + mitad(f) + a, wpTxt: '½PRO + ½FUE + Armadura' },
  Vástagos: { ...BASE, vida: (f) => f * 2, vidaTxt: 'FUE×2' },
  Antiguo: BASE, Mediano: BASE, Ascali: BASE,
};

/** Atributos en el orden en que se muestran (dos columnas). */
const SIMBOLOS_ATTR: Record<AttrKey, string> = {
  fue: '✠', alm: '🙪', des: '⇋', int: '⟡', per: '⌖', pro: '☍',
};
const SIMBOLOS_TIRADA: Record<AttrKey, string> = { ...SIMBOLOS_ATTR, pro: 'ᛝ' };
const ATRIBUTOS: { key: AttrKey; sym: string }[] = [
  { key: 'fue', sym: SIMBOLOS_ATTR.fue }, { key: 'alm', sym: SIMBOLOS_ATTR.alm },
  { key: 'des', sym: SIMBOLOS_ATTR.des }, { key: 'int', sym: SIMBOLOS_ATTR.int },
  { key: 'per', sym: SIMBOLOS_ATTR.per }, { key: 'pro', sym: SIMBOLOS_ATTR.pro },
];

const NOMBRES_ATTR: Record<AttrKey, string> = {
  fue: 'FUE', des: 'DES', per: 'PER', int: 'INT', pro: 'VOL', alm: 'FE',
};
const TIRADAS_STATS: AttrKey[] = ['fue', 'alm', 'des', 'int', 'per', 'pro'];
const TIRADAS_REACCIONES: { key: string; label: string; stats: [AttrKey, AttrKey] }[] = [
  { key: 'aguante', label: 'Aguante', stats: ['fue', 'pro'] },
  { key: 'reflejos', label: 'Reflejos', stats: ['des', 'per'] },
  { key: 'temple', label: 'Temple', stats: ['alm', 'int'] },
];
const TIRADAS_HABILIDADES: { key: string; label: string; stats: [AttrKey, AttrKey] }[] = [
  { key: 'mele', label: 'Melé', stats: ['fue', 'des'] },
  { key: 'distancia', label: 'Distancia', stats: ['fue', 'per'] },
  { key: 'natural', label: 'Intuición', stats: ['per', 'int'] },
  { key: 'influencia', label: 'Influencia', stats: ['int', 'pro'] },
  { key: 'forja', label: 'Forja', stats: ['pro', 'alm'] },
  { key: 'sigilo', label: 'Ocultar', stats: ['des', 'alm'] },
];

const hab = (attr: AttrKey, ...items: [string, string][]) => items.map(([key, label]) => ({ key, label, attr }));
const HAB_IZQ = [
  ...hab('fue', ['poder', 'Poder'], ['mele', 'Melé']),
  ...hab('des', ['sigilo', 'Sigilo'], ['finura', 'Finura']),
  ...hab('per', ['detectar', 'Detectar'], ['supervive', 'Superv.'], ['distancia', 'Distancia']),
];
const HAB_DER = [
  ...hab('alm', ['forja', 'Forja'], ['quebrar', 'Quebrar']),
  ...hab('int', ['conocimi', 'Conoc.'], ['crear', 'Crear'], ['medicina', 'Medicina']),
  ...hab('pro', ['afinidad', 'Afinidad'], ['influencia', 'Influencia']),
];

const SALVACIONES: [string, AttrKey, AttrKey][] = [['⇋ Reflejos ⌖', 'des', 'per'], ['✠ Aguante 🙪', 'fue', 'alm'], ['⟡ Voluntad ᛝ', 'int', 'pro']];
const CORE = [['creencia', 'Creencia'], ['objetivo', 'Objetivo'], ['rasgo', 'Rasgo'], ['exasperacion', 'Exasperación']] as const;

/** Daño por defecto según el tamaño (T) del arma: 0 → 1, 1 → 1d4, 2 → 1d6 ... 6 → 1d20. */
const DANO = ['1', '1d4', '1d6', '1d8', '1d10', '1d12', '1d20'];
const danoDe = (t: number) => DANO[Math.min(6, Math.max(0, Math.round(t)))] ?? '1';

const esVacia = (a: Arma) => !a.nombre && !a.t && !a.q && !a.magia && a.dano === null;
const suma = (nums: number[]) => nums.reduce((acc, n) => acc + (n || 0), 0);

/** Actualiza el elemento i de una lista. */
const patchAt = <T extends object>(i: number, p: Partial<T>) => (prev: T[]) => prev.map((x, k) => (k === i ? { ...x, ...p } : x));

/** Saca el elemento `de` y lo coloca en la posición `a`. */
function mover<T>(lista: T[], de: number, a: number): T[] {
  const copia = [...lista];
  copia.splice(a, 0, copia.splice(de, 1)[0]);
  return copia;
}

/* ==========================================================================
   Componentes pequeños
   ========================================================================== */

/**
 * Campo numérico sin límites que admite quedarse vacío mientras se edita (cuenta como 0).
 * Con `defecto`, el valor puede ser null (= usa el de por defecto) y se puede sobrescribir.
 */
function Num<T extends number | null>({ value, onChange, label, className = '', defecto }: {
  value: T; onChange: (n: T) => void; label: string; className?: string; defecto?: number;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  const custom = defecto !== undefined && value !== null && value !== defecto;
  const emit = (n: number | null) => onChange(n as T);
  return (
    <input
      type="number"
      className={`num ${className}${custom ? ' is-custom' : ''}`}
      value={draft ?? String(value ?? defecto ?? 0)}
      aria-label={label}
      title={defecto === undefined ? undefined : custom
        ? `Personalizado (por defecto: ${defecto}). Vacíalo para volver al valor por defecto`
        : `Por defecto (${defecto}). Escribe para sobrescribirlo`}
      onFocus={(e) => e.target.select()}
      onChange={(e) => {
        setDraft(e.target.value);
        emit(e.target.value === '' ? (defecto === undefined ? 0 : null) : Number(e.target.value));
      }}
      onBlur={() => {
        setDraft(null);
        if (defecto !== undefined && value === defecto) emit(null);
      }}
    />
  );
}

/** Textarea que crece con su contenido, para que nunca se corte el texto. */
function AutoTextarea({ value, onChange, className = '', label }: {
  value: string; onChange: (v: string) => void; className?: string; label?: string;
}) {
  const ref = useRef<HTMLTextAreaElement>(null);
  const ajustar = () => {
    const el = ref.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${el.scrollHeight + el.offsetHeight - el.clientHeight}px`; // scrollHeight no cuenta el borde
  };
  useLayoutEffect(ajustar, [value]);
  useEffect(() => {
    window.addEventListener('resize', ajustar);
    return () => window.removeEventListener('resize', ajustar);
  }, []);
  return <textarea ref={ref} rows={1} className={`auto-textarea ${className}`} value={value} aria-label={label} onChange={(e) => onChange(e.target.value)} />;
}

const Campo = ({ label, className = '', children }: { label: string; className?: string; children: ReactNode }) => (
  <label className={`h-field ${className}`}><span className="h-label">{label}</span>{children}</label>
);

export function FotoPersonaje({ url, alt, className, emptyText, position }: {
  url?: string | null; alt: string; className: string; emptyText: string; position?: FotoPosicion | null;
}) {
  const [error, setError] = useState(false);
  const urlNormalizada = typeof url === 'string' ? url.trim() : '';

  if (!urlNormalizada) {
    return <div className={`foto-placeholder ${className}`} role="img" aria-label={emptyText}>{emptyText}</div>;
  }
  if (error) {
    return <div className={`foto-placeholder ${className} is-error`} role="img" aria-label="No se pudo cargar la foto">No se pudo cargar la foto</div>;
  }
  const encuadre = position ?? FOTO_CENTRADA;
  return (
    <div className={`foto-frame ${className}`}>
      <img
        src={urlNormalizada}
        alt={alt}
        loading="lazy"
        decoding="async"
        referrerPolicy="no-referrer"
        onError={() => setError(true)}
        style={{
          objectPosition: `${encuadre.x}% ${encuadre.y}%`,
          transform: `scale(${encuadre.zoom / 100})`,
          transformOrigin: `${encuadre.x}% ${encuadre.y}%`,
        }}
      />
    </div>
  );
}

/* ==========================================================================
   Ficha
   ========================================================================== */

export default function WotfFicha({ inicial, onChange, experimental = false }: {
  inicial: FichaData; onChange?: (d: FichaData) => void; experimental?: boolean;
}) {
  const [f, setF] = useState(inicial);
  useEffect(() => { if (f !== inicial) onChange?.(f); }, [f]); // avisa de cada cambio (para guardarlo)

  /** Como useState, pero sobre un campo de la ficha. */
  const campo = <K extends keyof FichaData>(k: K): [FichaData[K], Dispatch<SetStateAction<FichaData[K]>>] => [
    f[k],
    (v) => setF((p) => ({ ...p, [k]: typeof v === 'function' ? (v as (x: FichaData[K]) => FichaData[K])(p[k]) : v })),
  ];
  const [nivel, setNivel] = campo('nivel');
  const [xp, setXp] = campo('xp');
  const [atributos, setAtributos] = campo('atributos');
  const [competencias, setCompetencias] = campo('competencias');
  const [rapidezBonus, setRapidezBonus] = campo('rapidezBonus');
  const [dado, setDado] = campo('dado');
  const [dadoBajo, setDadoBajo] = campo('dadoBajo');
  const [vidaActual, setVidaActual] = campo('vidaActual');
  const [wpActual, setWpActual] = campo('wpActual');
  const [vidaBonus, setVidaBonus] = campo('vidaBonus');
  const [wpBonus, setWpBonus] = campo('wpBonus');
  const [armaduraSlots, setArmaduraSlots] = campo('armaduraSlots');
  const [inventario, setInventario] = campo('inventario');
  const [invBonus, setInvBonus] = campo('invBonus');
  const [dinero, setDinero] = campo('dinero');
  const [armas, setArmas] = campo('armas');
  const [banco, setBanco] = campo('banco'); // no ocupan slots; se llena arrastrando
  const [recursoActual, setRecursoActual] = campo('recursoActual');
  const [recursoMax, setRecursoMax] = campo('recursoMax'); // null = 3 × nivel
  const [limite, setLimite] = campo('limite'); // null = 3
  const [casting, setCasting] = campo('casting');
  const [notas, setNotas] = campo('notas');
  const [diario, setDiario] = campo('diario');
  const [core, setCore] = campo('core');
  const [fotoUrl, setFotoUrl] = campo('fotoUrl');
  const [fotoPosicion, setFotoPosicion] = campo('fotoPosicion');
  const posicionFotoActual = fotoPosicion ?? FOTO_CENTRADA;
  const [fotoEditorAbierto, setFotoEditorAbierto] = useState(false);
  const [fotoAjusteAbierto, setFotoAjusteAbierto] = useState(false);
  const [fotoUrlTemporal, setFotoUrlTemporal] = useState('');
  const [fotoPosicionTemporal, setFotoPosicionTemporal] = useState<FotoPosicion>(FOTO_CENTRADA);
  const posicionFotoTemporalActual = fotoPosicionTemporal ?? FOTO_CENTRADA;
  const [fotoErrorAjuste, setFotoErrorAjuste] = useState(false);
  const arrastreFoto = useRef<{ pointerId: number; x: number; y: number } | null>(null);
  const visorFotoRef = useRef<HTMLDivElement | null>(null);
  const [drag, setDrag] = useState<Pos | null>(null);
  const [over, setOver] = useState<Pos | null>(null);

  function abrirEditorFoto() {
    setFotoUrlTemporal(fotoUrl);
    setFotoEditorAbierto(true);
  }

  function cerrarEditorFoto(aplicar: boolean) {
    if (aplicar) {
      const url = fotoUrlTemporal.trim();
      if (url !== fotoUrl) {
        setFotoUrl(url);
        setFotoPosicion({ ...FOTO_CENTRADA });
      }
    }
    setFotoEditorAbierto(false);
  }

  function abrirAjusteFoto() {
    const url = fotoUrlTemporal.trim();
    if (!url) return;
    const nuevaFoto = url !== fotoUrl;
    if (nuevaFoto) {
      setFotoUrl(url);
      setFotoPosicion({ ...FOTO_CENTRADA });
    }
    setFotoPosicionTemporal(nuevaFoto ? FOTO_CENTRADA : posicionFotoActual);
    setFotoErrorAjuste(false);
    setFotoEditorAbierto(false);
    setFotoAjusteAbierto(true);
  }

  function cerrarAjusteFoto(aplicar: boolean) {
    if (aplicar && !fotoErrorAjuste) setFotoPosicion({ ...posicionFotoTemporalActual });
    arrastreFoto.current = null;
    setFotoAjusteAbierto(false);
  }

  function iniciarArrastreFoto(event: ReactPointerEvent<HTMLDivElement>) {
    if (event.button !== 0 || !event.isPrimary) return;
    event.preventDefault();
    arrastreFoto.current = { pointerId: event.pointerId, x: event.clientX, y: event.clientY };
  }

  function ajustarFotoTeclado(event: KeyboardEvent<HTMLDivElement>) {
    const cambios: Record<string, () => void> = {
      ArrowLeft: () => setFotoPosicionTemporal((actual) => ({ ...actual, x: Math.min(100, actual.x + 2) })),
      ArrowRight: () => setFotoPosicionTemporal((actual) => ({ ...actual, x: Math.max(0, actual.x - 2) })),
      ArrowUp: () => setFotoPosicionTemporal((actual) => ({ ...actual, y: Math.min(100, actual.y + 2) })),
      ArrowDown: () => setFotoPosicionTemporal((actual) => ({ ...actual, y: Math.max(0, actual.y - 2) })),
    };
    const ajustar = cambios[event.key];
    if (ajustar) {
      event.preventDefault();
      ajustar();
    }
  }

  useEffect(() => {
    const visor = fotoAjusteAbierto ? visorFotoRef.current : null;
    if (!visor) return;
    const moverFoto = (event: globalThis.PointerEvent) => {
      const posicionArrastre = arrastreFoto.current;
      if (!posicionArrastre || posicionArrastre.pointerId !== event.pointerId) return;
      const limites = visor.getBoundingClientRect();
      const cambioX = ((event.clientX - posicionArrastre.x) / limites.width) * 100;
      const cambioY = ((event.clientY - posicionArrastre.y) / limites.height) * 100;
      setFotoPosicionTemporal((actual) => ({
        ...actual,
        x: Math.min(100, Math.max(0, actual.x - cambioX)),
        y: Math.min(100, Math.max(0, actual.y - cambioY)),
      }));
      posicionArrastre.x = event.clientX;
      posicionArrastre.y = event.clientY;
    };
    const finalizarArrastre = (event: globalThis.PointerEvent) => {
      if (arrastreFoto.current?.pointerId === event.pointerId) arrastreFoto.current = null;
    };
    const ajustarZoom = (event: globalThis.WheelEvent) => {
      event.preventDefault();
      setFotoPosicionTemporal((actual) => ({
        ...actual,
        zoom: Math.min(300, Math.max(100, actual.zoom + (event.deltaY < 0 ? 10 : -10))),
      }));
    };
    window.addEventListener('pointermove', moverFoto);
    window.addEventListener('pointerup', finalizarArrastre);
    window.addEventListener('pointercancel', finalizarArrastre);
    visor.addEventListener('wheel', ajustarZoom, { passive: false });
    return () => {
      arrastreFoto.current = null;
      window.removeEventListener('pointermove', moverFoto);
      window.removeEventListener('pointerup', finalizarArrastre);
      window.removeEventListener('pointercancel', finalizarArrastre);
      visor.removeEventListener('wheel', ajustarZoom);
    };
  }, [fotoAjusteAbierto]);

  /* ---------- Cálculos derivados ---------- */
  const F = RAZAS[f.raza] ?? RAZAS.Ninguna;
  const recurso = CLASES[f.clase] ?? 'Recursos';
  const voluntad = atributos.pro;
  const bonoVida = vidaBonus ?? 0;
  const bonoWp = wpBonus ?? 0;
  const rapidezBase = 5 + Math.floor(atributos.des / 2);
  const invMax = 6 + atributos.fue + invBonus;
  const slotsArmas = suma(armas.map((a) => a.t));
  const totalSlots = armaduraSlots + slotsArmas + suma(inventario.map((i) => i.slots));
  const invLleno = totalSlots > invMax;

  const vitales = [
    { sym: '❤', label: 'Vida', shortLabel: 'HP', val: vidaActual, set: setVidaActual, bonus: bonoVida, setBonus: setVidaBonus, max: F.vida(atributos.fue, voluntad, nivel) + bonoVida, txt: experimental ? F.vidaTxt.replaceAll('PRO', 'VOL') : F.vidaTxt },
    { sym: '⛉', label: 'WP', shortLabel: 'WP', val: wpActual, set: setWpActual, bonus: bonoWp, setBonus: setWpBonus, max: F.wp(voluntad, atributos.fue, armaduraSlots) + bonoWp, txt: experimental ? F.wpTxt.replaceAll('PRO', 'VOL') : F.wpTxt,
    },
  ];

  const renderTirada = (key: string, label: string, stats: AttrKey[], editableStat?: AttrKey, reaction = false) => {
    const competenciaKey = `experimental_${key}`;
    const competencia = !reaction && !!competencias[competenciaKey];
    const base = editableStat
      ? 20 - atributos[editableStat] * 2
      : 20 - suma(stats.map((stat) => atributos[stat]));
    const objetivo = base - (competencia ? 2 : 0);
    return (
      <article
        key={key}
        className={`roll-row ${editableStat ? `is-stat c-${editableStat}` : 'is-skill'}${reaction ? ' is-reaction' : ''}${competencia ? ' is-trained' : ''}`}
        style={editableStat ? undefined : {
          background: `linear-gradient(${reaction ? '180deg' : '90deg'}, var(--roll-${stats[0]}) 0%, var(--roll-${stats[0]}) 40%, color-mix(in srgb, var(--roll-${stats[0]}) 50%, var(--roll-${stats[1]})) 50%, var(--roll-${stats[1]}) 60%, var(--roll-${stats[1]}) 100%)`,
        }}
        title={`${editableStat
          ? `Objetivo ${label}: 20 − 2 × ${atributos[editableStat]}`
          : `Objetivo ${label}: 20 − ${stats.map((stat) => `${NOMBRES_ATTR[stat]} ${atributos[stat]}`).join(' − ')}`}${competencia ? ' − 2 por competencia' : ''}`}
      >
        <span className="roll-name">
          {editableStat && <span className="sym roll-stat-symbol" aria-hidden="true">{SIMBOLOS_TIRADA[editableStat]}</span>}
          {label}
        </span>
        {editableStat ? (
          <span className="roll-edit-value">
            <Num
              value={atributos[editableStat]}
              onChange={(v) => setAtributos((p) => ({ ...p, [editableStat]: v }))}
              label={`Stat ${label}`}
            />
          </span>
        ) : (
          <span className="roll-sources" aria-label={`Stats usados: ${stats.map((stat) => NOMBRES_ATTR[stat]).join(' y ')}`}>
            {stats.map((stat, index) => (
              <span className="roll-source-group" key={stat}>
                <span className="roll-source">
                  <span className="sym roll-source-symbol" aria-hidden="true">{SIMBOLOS_TIRADA[stat]}</span>
                  {NOMBRES_ATTR[stat]}
                </span>
                {index < stats.length - 1 && <span className="roll-join" aria-hidden="true">+</span>}
              </span>
            ))}
          </span>
        )}
        <span className="roll-target skill-val calc" aria-label={`Objetivo ${label}: ${objetivo}`}>
          {objetivo}
        </span>
        {!reaction && (
          <label className="roll-comp">
            <input
              type="checkbox"
              className="trained-check"
              checked={competencia}
              onChange={() => setCompetencias((p) => ({ ...p, [competenciaKey]: !p[competenciaKey] }))}
              aria-label={`Competencia en ${label}`}
            />
          </label>
        )}
      </article>
    );
  };

  /* ---------- Arrastrar armas ---------- */
  const dropProps = (grupo: Grupo, i: number) => ({
    onDragOver: (e: DragEvent<HTMLElement>) => {
      if (!drag) return;
      e.preventDefault();
      if (over?.grupo !== grupo || over.i !== i) setOver({ grupo, i });
    },
    onDrop: (e: DragEvent<HTMLElement>) => { e.preventDefault(); soltar(grupo, i); },
  });

  const soltar = (dest: Grupo, j: number) => {
    if (!drag) return;
    const { grupo: orig, i } = drag;
    setDrag(null);
    setOver(null);
    if (orig === dest) {
      if (i !== j) (dest === 'equipada' ? setArmas : setBanco)((p) => mover(p, i, Math.min(j, p.length - 1)));
    } else if (orig === 'equipada') { // equipada → banco: fila nueva en el banco, la equipada queda vacía
      const arma = armas[i];
      if (esVacia(arma)) return;
      setArmas(patchAt<Arma>(i, armaVacia()));
      setBanco((p) => [...p.slice(0, j), arma, ...p.slice(j)]);
    } else { // banco → equipada: ocupa esa fila; si había un arma, se intercambian
      const arma = banco[i], previa = armas[j];
      setArmas(patchAt<Arma>(j, arma));
      setBanco((p) => (esVacia(previa) ? p.filter((_, k) => k !== i) : patchAt<Arma>(i, previa)(p)));
    }
  };

  /* ---------- Piezas de la tabla de armas ---------- */
  const cabeceraArmas = (titulo: string, tag: ReactNode) => (
    <>
      <th className="th-title">{titulo}</th>
      <th className="center">{tag}</th>
      <th className="center">Daño</th>
      <th className="center">Q</th>
      <th>Magia / Efectos</th>
    </>
  );

  const filaArma = (a: Arma, i: number, grupo: Grupo) => {
    const set: Dispatch<SetStateAction<Arma[]>> = grupo === 'equipada' ? setArmas : setBanco;
    const upd = (p: Partial<Arma>) => set(patchAt<Arma>(i, p));
    const defecto = danoDe(a.t);
    const custom = a.dano !== null && a.dano !== defecto;
    const clases = `${over?.grupo === grupo && over.i === i ? 'is-over' : ''} ${drag?.grupo === grupo && drag.i === i ? 'is-dragging' : ''}`;
    const id = `${i + 1} (${grupo})`;
    return (
      <tr key={`${grupo}-${i}`} className={clases} {...dropProps(grupo, i)}>
        <td>
          <div className="arma-name-wrap">
            <span
              className="drag-handle"
              draggable
              role="button"
              aria-label={`Arrastrar arma ${id}`}
              title="Arrastra para ordenar o mover entre armas y banco"
              onDragStart={(e) => {
                setDrag({ grupo, i });
                e.dataTransfer.effectAllowed = 'move';
                e.dataTransfer.setData('text/plain', 'arma');
                const fila = e.currentTarget.closest('tr');
                if (fila) e.dataTransfer.setDragImage(fila, 12, 12);
              }}
              onDragEnd={() => { setDrag(null); setOver(null); }}
            />
            <input type="text" className="arma-name" aria-label={`Nombre del arma ${id}`} value={a.nombre} onChange={(e) => upd({ nombre: e.target.value })} />
          </div>
        </td>
        <td className="center"><Num value={a.t} onChange={(t) => upd({ t })} label={`Tamaño del arma ${id}`} /></td>
        <td className="center">
          <input
            type="text"
            className={`arma-dano${custom ? ' is-custom' : ''}`}
            aria-label={`Daño del arma ${id}`}
            title={custom ? `Personalizado (por defecto: ${defecto}). Vacíalo para volver al valor por defecto` : `Por defecto según el tamaño (${defecto}). Escribe para sobrescribirlo`}
            value={a.dano ?? defecto}
            onFocus={(e) => e.target.select()}
            onChange={(e) => upd({ dano: e.target.value })}
            onBlur={() => { if (a.dano === '' || a.dano === defecto) upd({ dano: null }); }}
          />
        </td>
        <td className="center"><Num value={a.q} onChange={(q) => upd({ q })} label={`Q del arma ${id}`} /></td>
        <td><AutoTextarea value={a.magia} onChange={(magia) => upd({ magia })} className="magia-input" label={`Efectos del arma ${id}`} /></td>
      </tr>
    );
  };

  const renderHabilidad = ({ key, label, attr }: { key: string; label: string; attr: AttrKey }) => {
    const trained = !!competencias[key];
    return (
      <label key={key} className={`skill-item c-${attr}${trained ? ' is-trained' : ''}`}>
        <span className="skill-name">{label}</span>
        <span className="skill-val calc">{19 - atributos[attr] * (trained ? 2 : 1)}</span>
        <input type="checkbox" className="trained-check" checked={trained} onChange={() => setCompetencias((p) => ({ ...p, [key]: !p[key] }))} />
      </label>
    );
  };

  const txt = (k: 'nombre' | 'pronom' | 'clase' | 'raza') => ({ value: f[k], onChange: (e: { target: { value: string } }) => setF((p) => ({ ...p, [k]: e.target.value })) });

  return (
    <div className={`wotf-sheet${experimental ? ' is-experimental' : ''}`}>
      {/* ===================== Cabecera ===================== */}
      <header className="wotf-card header-card">
        <div className="header-grid">
          <Campo label="Nombre" className="flex-2"><input className="h-name" type="text" {...txt('nombre')} /></Campo>
          <Campo label="Pronom."><input type="text" {...txt('pronom')} /></Campo>
          <Campo label="Clase">
            <select className="h-select" {...txt('clase')}>{Object.keys(CLASES).map((c) => <option key={c}>{c}</option>)}</select>
          </Campo>
          <Campo label="Raza">
            <select className="h-select" {...txt('raza')}>{Object.keys(RAZAS).map((r) => <option key={r}>{r}</option>)}</select>
          </Campo>
          <Campo label="Nivel" className="mini"><Num value={nivel} onChange={setNivel} label="Nivel" /></Campo>
          <Campo label="XP" className="mini"><Num value={xp} onChange={setXp} label="XP" /></Campo>
        </div>
      </header>

      <div className="wotf-main-grid">
        {/* ===================== Columna izquierda ===================== */}
        <div className="wotf-col">
          <section className="wotf-card acc-attr">
            <h4 className="card-title">{experimental ? 'Recursos' : 'Atributos'}</h4>
            {!experimental && (
              <div className="attr-grid">
                {ATRIBUTOS.map(({ key, sym }) => (
                  <div key={key} className={`attr-row c-${key}`}>
                    <span className="attr-name"><span className="sym">{sym}</span>{key.toUpperCase()}</span>
                    <Num value={atributos[key]} onChange={(v) => setAtributos((p) => ({ ...p, [key]: v }))} label={key.toUpperCase()} />
                  </div>
                ))}
              </div>
            )}

            <div className="formula-hint formula-badge">Rapidez: 5 + DES/2 + Bon</div>
            <div className="chips-row">
              <div className="chip chip-rapidez c-des" title={`Base ${rapidezBase} (según DES) + Bon ${rapidezBonus}`}>
                <span className="chip-label"><span className="sym">↠</span>Rap</span>
                <span className="chip-big calc">{rapidezBase + rapidezBonus}</span>
                <label className="chip-bonus"><span>Bon</span><Num value={rapidezBonus} onChange={setRapidezBonus} label="Bonus de rapidez" className="num-sm" /></label>
              </div>
              <div className="chip chip-dado c-alm">
                <span className="emoji">🎲</span><Num value={dado} onChange={setDado} label="Dado" className="num-sm" />
                <span className="sym">▼</span><span className="chip-label chip-loss-label">PERD</span>
                <Num value={dadoBajo} onChange={setDadoBajo} label="Valor ▼" className="num-sm" />
              </div>
            </div>
            <div className="vital-horizontal">
              {vitales.map((v) => (
                <div key={v.label} className={`vital-item ${v.label === 'Vida' ? 'vital-health' : 'vital-wp'}`}>
                  <span className="sym" aria-hidden="true">{v.sym}</span>
                  <span className="vital-label">{v.shortLabel}</span>
                  <Num value={v.val} onChange={v.set} label={v.label} className="num-sm" />
                  <span>/</span>
                  <span className="stat-max-val calc" title={`${v.label} máx = ${v.txt} + bonificación (${v.bonus})`}>{v.max}</span>
                  <label className="vital-bonus" title={`Bonificación de ${v.shortLabel}`}>
                    <span aria-hidden="true">+</span>
                    <Num value={v.bonus} onChange={v.setBonus} label={`Bonificación de ${v.shortLabel}`} className="num-sm" />
                  </label>
                </div>
              ))}
            </div>
            <div className="formula-lines">
              {vitales.map((v) => <span key={v.label}><span className="sym">{v.sym}</span> Máx: {v.txt} + Bon.</span>)}
            </div>
          </section>

          {experimental ? (
            <section className="wotf-card acc-rolls grow">
              <div className="roll-heading">
                <h4 className="card-title">Tiradas</h4>
              </div>
              <div className="roll-legend" aria-label="Reglas para calcular el objetivo">
                <span><strong>Stat</strong> 20 − (2 × valor)</span>
                <span><strong>Habilidad</strong> 20 − stat A − stat B</span>
                <span className="roll-competence-legend">
                  <strong>Competencia</strong>
                  <input type="checkbox" className="trained-check" disabled aria-hidden="true" />
                  marcada: −2
                </span>
              </div>
              <div className="roll-groups">
                <section className="roll-group">
                  <h5 className="roll-group-title">Stats</h5>
                  <div className="roll-grid">
                    {TIRADAS_STATS.map((key) => renderTirada(`stat_${key}`, NOMBRES_ATTR[key], [key], key))}
                  </div>
                </section>
                <section className="roll-group">
                  <h5 className="roll-group-title">Reacciones</h5>
                  <div className="roll-grid roll-reactions-grid">
                    {TIRADAS_REACCIONES.map(({ key, label, stats }) => renderTirada(key, label, stats, undefined, true))}
                  </div>
                </section>
                <section className="roll-group">
                  <h5 className="roll-group-title">Habilidades</h5>
                  <div className="roll-grid">
                    {TIRADAS_HABILIDADES.map(({ key, label, stats }) => renderTirada(key, label, stats))}
                  </div>
                </section>
              </div>
            </section>
          ) : (
            <>
              <section className="wotf-card acc-salv">
                <div className="card-title-between"><h4 className="card-title">Salvación</h4><span className="formula-hint">19 − STAT1 − STAT2</span></div>
                <div className="salv-grid">
                  {SALVACIONES.map(([nombre, a, b]) => (
                    <div key={nombre} className="salv-tile" title={`19 − ${a.toUpperCase()} (${atributos[a]}) − ${b.toUpperCase()} (${atributos[b]})`}>
                      <span>{nombre}</span>
                      <span className="salv-calc-val calc">{19 - atributos[a] - atributos[b]}</span>
                      <span className="salv-stats">{a.toUpperCase()} + {b.toUpperCase()}</span>
                    </div>
                  ))}
                </div>
              </section>

              <section className="wotf-card acc-skills grow">
                <div className="card-title-between"><h4 className="card-title">Habilidades</h4><span className="formula-hint">19−STAT (×2 comp.)</span></div>
                <div className="skills-grid">
                  <div className="skills-col">{HAB_IZQ.map(renderHabilidad)}</div>
                  <div className="skills-col">{HAB_DER.map(renderHabilidad)}</div>
                </div>
              </section>
            </>
          )}
          <section className="wotf-card acc-photo">
              <button type="button" className="photo-open-button" onClick={abrirEditorFoto} aria-label="Añadir o ajustar la foto del personaje">
                <FotoPersonaje
                  key={fotoUrl}
                  url={fotoUrl}
                  alt={`Foto de ${f.nombre || 'personaje'}`}
                  className="photo-preview"
                  emptyText="Añadir foto"
                  position={posicionFotoActual}
                />
                <span>{fotoUrl ? 'Cambiar o ajustar foto' : 'Añadir foto'}</span>
              </button>
              {fotoEditorAbierto && (
                <div className="wotf-photo-overlay" onMouseDown={(event) => event.target === event.currentTarget && cerrarEditorFoto(false)}>
                  <section
                    className="wotf-photo-dialog"
                    role="dialog"
                    aria-modal="true"
                    aria-labelledby="wotf-photo-url-title"
                    onKeyDown={(event) => { if (event.key === 'Escape') cerrarEditorFoto(false); }}
                  >
                    <header className="wotf-photo-dialog-header">
                      <h3 id="wotf-photo-url-title">Foto del personaje</h3>
                      <button type="button" onClick={() => cerrarEditorFoto(false)} aria-label="Cerrar">×</button>
                    </header>
                    <label className="photo-url-field">
                      <span>URL de la foto</span>
                      <input
                        type="url"
                        maxLength={500}
                        value={fotoUrlTemporal}
                        onChange={(event) => setFotoUrlTemporal(event.target.value)}
                        placeholder="https://ejemplo.com/foto.jpg"
                      />
                    </label>
                    <FotoPersonaje
                      key={fotoUrlTemporal}
                      url={fotoUrlTemporal}
                      alt={`Vista previa de ${f.nombre || 'personaje'}`}
                      className="photo-modal-preview"
                      emptyText="Pega una URL para ver la foto"
                      position={fotoUrlTemporal.trim() === fotoUrl ? posicionFotoActual : FOTO_CENTRADA}
                    />
                    <div className="wotf-photo-actions">
                      {fotoUrlTemporal.trim() && (
                        <button type="button" className="secondary" onClick={abrirAjusteFoto}>Ajustar imagen</button>
                      )}
                      <button type="button" className="secondary" onClick={() => cerrarEditorFoto(false)}>Cancelar</button>
                      <button type="button" onClick={() => cerrarEditorFoto(true)}>Aplicar</button>
                    </div>
                  </section>
                </div>
              )}
              {fotoAjusteAbierto && (
                <div className="wotf-photo-overlay" onMouseDown={(event) => event.target === event.currentTarget && cerrarAjusteFoto(false)}>
                  <section
                    className="wotf-photo-dialog"
                    role="dialog"
                    aria-modal="true"
                    aria-labelledby="wotf-photo-crop-title"
                    onKeyDown={(event) => { if (event.key === 'Escape') cerrarAjusteFoto(false); }}
                  >
                    <header className="wotf-photo-dialog-header">
                      <h3 id="wotf-photo-crop-title">Ajustar imagen</h3>
                      <button type="button" onClick={() => cerrarAjusteFoto(false)} aria-label="Cerrar">×</button>
                    </header>
                    <div
                      className="wotf-photo-viewport"
                      role="img"
                      aria-label="Arrastra la imagen para ajustar el encuadre. También puedes usar las flechas del teclado."
                      tabIndex={0}
                      onKeyDown={ajustarFotoTeclado}
                      onPointerDown={iniciarArrastreFoto}
                      ref={visorFotoRef}
                    >
                      <img
                        key={fotoUrl}
                        src={fotoUrl}
                        alt=""
                        draggable={false}
                        referrerPolicy="no-referrer"
                        style={{
                          objectPosition: `${posicionFotoTemporalActual.x}% ${posicionFotoTemporalActual.y}%`,
                          transform: `scale(${posicionFotoTemporalActual.zoom / 100})`,
                          transformOrigin: `${posicionFotoTemporalActual.x}% ${posicionFotoTemporalActual.y}%`,
                        }}
                        onError={() => setFotoErrorAjuste(true)}
                        onLoad={() => setFotoErrorAjuste(false)}
                      />
                    </div>
                    {fotoErrorAjuste && <p className="wotf-photo-error" role="alert">No se pudo cargar la imagen desde esa URL.</p>}
                    <p className="wotf-photo-help">Arrastra la imagen, usa las flechas o la rueda para ajustar el encuadre.</p>
                    <div className="wotf-photo-zoom">
                      <button type="button" onClick={() => setFotoPosicionTemporal((actual) => ({ ...actual, zoom: Math.max(100, actual.zoom - 10) }))} disabled={posicionFotoTemporalActual.zoom <= 100} aria-label="Reducir zoom">−</button>
                      <span>{posicionFotoTemporalActual.zoom}%</span>
                      <button type="button" onClick={() => setFotoPosicionTemporal((actual) => ({ ...actual, zoom: Math.min(300, actual.zoom + 10) }))} disabled={posicionFotoTemporalActual.zoom >= 300} aria-label="Aumentar zoom">+</button>
                    </div>
                    <div className="wotf-photo-actions">
                      <button type="button" className="secondary" onClick={() => cerrarAjusteFoto(false)}>Cancelar</button>
                      <button type="button" onClick={() => cerrarAjusteFoto(true)} disabled={fotoErrorAjuste}>Aplicar encuadre</button>
                    </div>
                  </section>
                </div>
              )}
          </section>
        </div>

        {/* ===================== Columna derecha ===================== */}
        <div className="wotf-col-main-right">
          <section className="wotf-card acc-armas">
            <div className="armas-scroll">
              <table className="armas-table">
                <colgroup><col className="col-nombre" /><col className="col-t" /><col className="col-dano" /><col className="col-q" /><col /></colgroup>
                <thead>
                  <tr>{cabeceraArmas('Armas', <span className="slots-tag" title="Slots que ocupan las armas">Slots · {slotsArmas}</span>)}</tr>
                </thead>
                <tbody>{armas.map((a, i) => filaArma(a, i, 'equipada'))}</tbody>
                <tbody>
                  <tr className={`banco-head${over?.grupo === 'banco' && over.i === 0 ? ' is-over-head' : ''}`} {...dropProps('banco', 0)}>
                    {cabeceraArmas('Armas Guardadas', <span className="slots-tag slots-tag-off" title="Las armas del banco no ocupan slots del inventario">Tamaño</span>)}
                  </tr>
                  {banco.map((a, i) => filaArma(a, i, 'banco'))}
                  <tr className={`banco-drop${over?.grupo === 'banco' && over.i === banco.length ? ' is-over' : ''}`} {...dropProps('banco', banco.length)}>
                    <td colSpan={5}>Arrastra un arma aquí para guardarla en el banco</td>
                  </tr>
                </tbody>
              </table>
            </div>
          </section>

          <div className="wotf-subgrid-2col grow">
            <section className="wotf-card acc-inv inv-full-column grow">
              <div>
                <div className="card-title-between"><h4 className="card-title">Inventario</h4><span className="slots-tag">Slots</span></div>
                <div className="inv-armor c-armadura"><span>Armadura</span><Num value={armaduraSlots} onChange={setArmaduraSlots} label="Armadura" /></div>
                <div className="inv-items">
                  {inventario.map((item, i) => (
                    <div key={i} className="inv-item">
                      <input type="text" className="inv-name" placeholder={`Objeto ${i + 1}`} value={item.nombre} onChange={(e) => setInventario(patchAt<Item>(i, { nombre: e.target.value }))} />
                      <Num value={item.slots} onChange={(slots) => setInventario(patchAt<Item>(i, { slots }))} label={`Slots del objeto ${i + 1}`} />
                    </div>
                  ))}
                </div>
              </div>
              <div className="inv-summary">
                <div className="summary-line">
                  <div className="load-info"><span>Capacidad</span><strong className={invLleno ? 'is-over' : ''}>{totalSlots} / {invMax}</strong></div>
                  <label className="bonus-inline"><span>Bonus</span><Num value={invBonus} onChange={setInvBonus} label="Bonus" className="num-sm" /></label>
                </div>
                <div className={`bar bar-load${invLleno ? ' is-over' : ''}`}><span style={{ width: `${Math.min(100, (totalSlots / invMax) * 100)}%` }} /></div>
                <div className="formula-hint formula-badge">6 + FUE ({atributos.fue}) + Bonus ({invBonus})</div>
                <div className="dinero-grid">
                  <span className="dinero-title">Dinero</span>
                  {(['a', 'b', 'c'] as const).map((k) => (
                    <label key={k} className="dinero-col">
                      <span>{k.toUpperCase()}</span>
                      <Num value={dinero[k]} onChange={(v) => setDinero((p) => ({ ...p, [k]: v }))} label={`Dinero ${k.toUpperCase()}`} />
                    </label>
                  ))}
                </div>
              </div>
            </section>

            <div className="wotf-col right-stacked-col grow">
              <div className="top-right-duo grow">
                <section className="wotf-card acc-casting grow">
                  <div className="card-title-between casting-header-inline">
                    <h4 className="card-title">Casting</h4>
                    <div className="casting-meta">
                      <label className="casting-limit" title={`${recurso} actuales / máximos`}>
                        <span>{recurso}</span>
                        <Num value={recursoActual} onChange={setRecursoActual} label={`${recurso} actuales`} className="num-sm" />
                        <span>/</span>
                        <Num value={recursoMax} defecto={3 * nivel} onChange={setRecursoMax} label={`${recurso} máximos`} className="num-sm" />
                      </label>
                      <label className="casting-limit">
                        <span>Máx/Acción</span>
                        <Num value={limite} defecto={3} onChange={setLimite} label="Límite por acción" className="num-sm" />
                      </label>
                    </div>
                  </div>
                  <textarea className="casting-area" value={casting} onChange={(e) => setCasting(e.target.value)} />
                </section>

                <section className="wotf-card acc-notas grow">
                  <h4 className="card-title">Perks</h4>
                  <textarea className="notas-area" value={notas} onChange={(e) => setNotas(e.target.value)} />
                </section>
              </div>

              <section className="wotf-card acc-core core-compact">
                <h4 className="card-title">C.O.R.E.</h4>
                <div className="core-grid-2x2">
                  {CORE.map(([k, nombre]) => (
                    <div key={k} className="core-item">
                      <label>{nombre}</label>
                      <AutoTextarea value={core[k]} onChange={(v) => setCore((p) => ({ ...p, [k]: v }))} className="core-input" />
                    </div>
                  ))}
                </div>
              </section>
            </div>

            <section className="wotf-card acc-diary">
              <h4 className="card-title">Diario</h4>
              <textarea className="diario-area" value={diario} onChange={(e) => setDiario(e.target.value)} aria-label="Diario del personaje" />
            </section>
          </div>
        </div>
      </div>
    </div>
  );
}