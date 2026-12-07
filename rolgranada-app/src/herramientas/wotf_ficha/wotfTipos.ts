export type AttrKey = 'fue' | 'des' | 'per' | 'int' | 'pro' | 'alm';
export interface Item { nombre: string; slots: number }
export interface Arma { nombre: string; t: number; dano: string | null; q: number; magia: string } // dano null = el de por defecto según T
export interface FotoPosicion { x: number; y: number; zoom: number }

/** Todo lo que se guarda de un personaje. */
export interface FichaData {
  nombre: string; fotoUrl: string; fotoPosicion: FotoPosicion; pronom: string; clase: string; raza: string; nivel: number; xp: number;
  atributos: Record<AttrKey, number>;
  competencias: Record<string, boolean>;
  rapidezBonus: number; dado: number; dadoBajo: number; vidaActual: number; wpActual: number; vidaBonus: number; wpBonus: number;
  armaduraSlots: number; inventario: Item[]; invBonus: number; dinero: { a: number; b: number; c: number };
  armas: Arma[]; banco: Arma[];
  recursoActual: number; recursoMax: number | null; limite: number | null; // null = valor por defecto
  casting: string; notas: string; diario: string;
  core: { creencia: string; objetivo: string; rasgo: string; exasperacion: string };
}

/** Súbela cuando cambie la estructura de forma incompatible (y migra en `normalizar`). */
export const SCHEMA_VERSION = 1;

export const armaVacia = (): Arma => ({ nombre: '', t: 0, dano: null, q: 0, magia: '' });

export const fichaVacia = (): FichaData => ({
  nombre: '', fotoUrl: '', fotoPosicion: { x: 50, y: 50, zoom: 100 }, pronom: '', clase: 'Guerrero', raza: 'Ninguna', nivel: 1, xp: 0,
  atributos: { fue: 1, des: 1, per: 1, int: 1, pro: 1, alm: 1 },
  competencias: {},
  rapidezBonus: 0, dado: 0, dadoBajo: 0, vidaActual: 0, wpActual: 0, vidaBonus: 0, wpBonus: 0,
  armaduraSlots: 0, inventario: Array.from({ length: 12 }, () => ({ nombre: '', slots: 0 })), invBonus: 0, dinero: { a: 0, b: 0, c: 0 },
  armas: Array.from({ length: 4 }, armaVacia), banco: [],
  recursoActual: 0, recursoMax: null, limite: null,
  casting: '', notas: '', diario: '',
  core: { creencia: '', objetivo: '', rasgo: '', exasperacion: '' },
});

/** Completa con valores por defecto lo que falte (fichas guardadas con una versión anterior). */
export function normalizar(d: Partial<FichaData> | null): FichaData {
  const v = fichaVacia();
  const posicion = d?.fotoPosicion;
  const inventario = d?.inventario;
  const dentroDelRango = (valor: number | undefined, minimo: number, maximo: number, defecto: number) =>
    typeof valor === 'number' && Number.isFinite(valor) ? Math.min(maximo, Math.max(minimo, valor)) : defecto;
  return {
    ...v, ...d,
    fotoUrl: typeof d?.fotoUrl === 'string' ? d.fotoUrl : v.fotoUrl,
    fotoPosicion: {
      x: dentroDelRango(posicion?.x, 0, 100, v.fotoPosicion.x),
      y: dentroDelRango(posicion?.y, 0, 100, v.fotoPosicion.y),
      zoom: dentroDelRango(posicion?.zoom, 100, 300, v.fotoPosicion.zoom),
    },
    diario: typeof d?.diario === 'string' ? d.diario : v.diario,
    vidaBonus: typeof d?.vidaBonus === 'number' && Number.isFinite(d.vidaBonus) ? d.vidaBonus : v.vidaBonus,
    wpBonus: typeof d?.wpBonus === 'number' && Number.isFinite(d.wpBonus) ? d.wpBonus : v.wpBonus,
    atributos: { ...v.atributos, ...d?.atributos },
    inventario: Array.from({ length: 12 }, (_, i) => ({ ...v.inventario[i], ...(inventario?.[i] ?? {}) })),
    dinero: { ...v.dinero, ...d?.dinero },
    core: { ...v.core, ...d?.core },
    competencias: d?.competencias ?? {},
  };
}
