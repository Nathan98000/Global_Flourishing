// The only module allowed to read import.meta.env.
export const API_BASE_URL: string =
  (import.meta.env.VITE_API_BASE_URL as string | undefined) ?? 'http://localhost:8080'

/** A site published with no live data service (VITE_API_BASE_URL=none,
 * ADR-0035) asks for nothing beyond its own files: what only the service
 * could answer reads as offline, at once and without a request. */
export const HAS_LIVE_SERVICE: boolean = API_BASE_URL !== 'none'

/** The pauses between tries while the live service wakes: a second, two,
 * three… up to five apart, `total` ms in all. */
export function wakeDelays(total: number): number[] {
  const delays: number[] = []
  for (let left = total, next = 1000; left > 0; left -= next, next = Math.min(next + 1000, 5000)) {
    delays.push(Math.min(next, left))
  }
  return delays
}

// The service sleeps when nobody asks it anything, and what reaches it
// first may fail while it wakes (ADR-0036). So a request that does not get
// through is tried again for this long before the service counts as
// offline — 3 s unless the release says longer (scripts/release.py), which
// also covers a blip (H6). One more try, at once, under the test runner.
export const API_WAKE_DELAYS_MS: readonly number[] =
  import.meta.env.MODE === 'test'
    ? [0]
    : wakeDelays(Number(import.meta.env.VITE_API_WAKE_MS ?? 3000))

// The static aggregate tier, served from the app's own origin (deploy-web
// rsyncs it into public/data). Overridable for unusual hosting only.
export const STATIC_BASE_URL: string =
  (import.meta.env.VITE_STATIC_BASE_URL as string | undefined) ?? '/data'
