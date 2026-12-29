export interface Limits {
  /** Najviše obrada istovremeno. */
  concurrency: number;
  /** Niti po obradi, kada ih korisnik nije sam zadao. */
  threadsPerJob: number;
}

/** 8 niti po obradi daje najveći protok uz prihvatljivu memoriju (docs/benchmarks.md). */
const THREADS_PER_JOB = 8;
/** Preko 16 niti jedna obrada postaje sporija. */
const MAX_THREADS = 16;

/** Podešavanja iz okruženja; ono što nije zadato računa se tako da se popune sva jezgra. */
export function readLimits(env: Record<string, string | undefined>, cores: number): Limits {
  const concurrency = positiveInteger(env, "ENLARGE_CONCURRENCY");
  const threads = positiveInteger(env, "ENLARGE_THREADS_PER_JOB");
  const share = (parts: number) => Math.max(1, Math.floor(cores / parts));
  const threadsPerJob =
    threads ??
    (concurrency ? Math.min(MAX_THREADS, share(concurrency)) : Math.min(THREADS_PER_JOB, cores));
  return { concurrency: concurrency ?? share(threadsPerJob), threadsPerJob };
}

function positiveInteger(env: Record<string, string | undefined>, name: string) {
  const text = env[name]?.trim();
  if (!text) return undefined;
  const value = Number(text);
  if (!Number.isInteger(value) || value < 1) {
    throw new Error(`${name} mora biti ceo broj veći od nule, a piše „${text}"`);
  }
  return value;
}
