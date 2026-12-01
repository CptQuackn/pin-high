/** Everything the client keeps on the device, behind one prefix. Reads never throw (private mode, full disk). */
const PREFIX = 'pinhigh:v2:';

export function read<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(PREFIX + key);
    return raw == null ? fallback : (JSON.parse(raw) as T);
  } catch {
    return fallback;
  }
}

export function write(key: string, value: unknown): void {
  try {
    localStorage.setItem(PREFIX + key, JSON.stringify(value));
  } catch {
    /* storage full or blocked: the game still plays, it just won't remember */
  }
}

export function remove(key: string): void {
  try {
    localStorage.removeItem(PREFIX + key);
  } catch {
    /* ignore */
  }
}

/** Keys under the prefix that start with `start`. */
export function keys(start: string): string[] {
  const out: string[] = [];
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (k && k.startsWith(PREFIX + start)) out.push(k.slice(PREFIX.length));
    }
  } catch {
    /* ignore */
  }
  return out;
}

/** The prototype stored handedness and theme without the v2 prefix; read them once as defaults. */
export function legacy(key: string): string | null {
  try {
    return localStorage.getItem('pinhigh:' + key);
  } catch {
    return null;
  }
}
