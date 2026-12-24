/** The reply of GET /api/health. It must match the Health class in the backend's health.py. */
export type Health = {
  status: 'healthy' | 'unhealthy'
  database: 'connected' | 'unavailable'
  schema_version: string | null
}

/** Ask the backend how it is. Throws if the backend gives no usable answer. */
export async function fetchHealth(signal: AbortSignal): Promise<Health> {
  const response = await fetch('/api/health', { signal })

  // 503 is a real answer: the backend is running and says its database is not.
  // Any other failure, such as Vite's 502 when the backend is stopped, is not an answer.
  if (!response.ok && response.status !== 503) {
    throw new Error(`Unexpected status ${response.status}`)
  }
  return (await response.json()) as Health
}
