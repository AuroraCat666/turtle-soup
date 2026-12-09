export class ApiError extends Error {
  status: number

  constructor(status: number, message: string) {
    super(message)
    this.status = status
  }
}

async function parseResponse<T>(response: Response): Promise<T> {
  const contentType = response.headers.get('content-type') || ''
  const payload = contentType.includes('application/json') ? await response.json() : null
  if (!response.ok) {
    const message =
      payload && typeof payload.error === 'string' ? payload.error : `请求失败（${response.status}）`
    throw new ApiError(response.status, message)
  }
  return payload as T
}

export async function apiGet<T>(url: string): Promise<T> {
  const response = await fetch(url, { credentials: 'same-origin' })
  return parseResponse<T>(response)
}

export async function apiPost<T>(url: string, body?: unknown): Promise<T> {
  const response = await fetch(url, {
    method: 'POST',
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
  return parseResponse<T>(response)
}

export async function apiPut<T>(url: string, body: unknown): Promise<T> {
  const response = await fetch(url, {
    method: 'PUT',
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
  return parseResponse<T>(response)
}

export async function apiDelete<T>(url: string): Promise<T> {
  const response = await fetch(url, { method: 'DELETE', credentials: 'same-origin' })
  return parseResponse<T>(response)
}

export function errorMessage(error: unknown): string {
  if (error instanceof Error) return error.message
  return '网络连接异常，请稍后重试'
}
