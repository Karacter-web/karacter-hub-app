export class HttpError extends Error {
  readonly statusCode: number

  constructor(message: string, statusCode: number) {
    super(message)
    this.name = 'HttpError'
    this.statusCode = statusCode
  }
}

export class AuthError extends HttpError {
  constructor(message: string) {
    super(message, 401)
    this.name = 'AuthError'
  }
}

export class UsageLimitError extends HttpError {
  constructor(message: string) {
    super(message, 429)
    this.name = 'UsageLimitError'
  }
}

export class ProcessLimitError extends HttpError {
  constructor(message: string) {
    super(message, 429)
    this.name = 'ProcessLimitError'
  }
}
