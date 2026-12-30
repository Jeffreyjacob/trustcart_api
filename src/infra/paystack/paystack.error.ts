export class PaystackApiError extends Error {
  constructor(
    readonly httpStatus: number,
    message: string,
  ) {
    super(message);
    this.name = 'PaystackApiError';
  }
}

export class PaystackUnavailableError extends Error {}
export class PaystackConflictError extends Error {
  constructor(message?: string) {
    super(message ?? 'Paystack report a conflict');
    this.name = 'PaystackConflictError';
  }
}
