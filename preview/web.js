// Хөтчийн Response нь set-cookie-г нуудаг тул worker-т энгийн орлуулагч өгнө.
export class Headers {
  constructor(h) { this.m = new Map(h instanceof Headers ? h.m : Object.entries(h || {}).map(([k, v]) => [k.toLowerCase(), String(v)])) }
  get(k) { return this.m.get(k.toLowerCase()) ?? null }
  set(k, v) { this.m.set(k.toLowerCase(), String(v)) }
}
export class Response {
  constructor(body, { status = 200, headers } = {}) { this.body = body ?? null; this.status = status; this.headers = new Headers(headers) }
}
