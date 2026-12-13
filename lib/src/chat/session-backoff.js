export const SESSION_BACKOFF = 'AURABOT_SESSION_BACKOFF';
export const isSessionBackoff = (error) => error?.code === SESSION_BACKOFF;
