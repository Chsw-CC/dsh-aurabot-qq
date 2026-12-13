export class DeliveryError extends Error {
    code = 'AURABOT_DELIVERY';
    outcome;
    constructor(message, outcome) {
        super(message);
        this.name = 'DeliveryError';
        this.outcome = outcome;
    }
}
export function isDefiniteFailure(error) {
    return (error instanceof Error &&
        'code' in error &&
        error.code === 'AURABOT_DELIVERY' &&
        'outcome' in error &&
        error.outcome === 'rejected');
}
