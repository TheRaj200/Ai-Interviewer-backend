import pino from 'pino';

export function createLogger(level: string) {
  return pino({
    level,
    redact: {
      paths: ['apiKey', '*.apiKey', 'ciphertext', '*.ciphertext', 'password', '*.password', 'token', '*.token', 'req.headers.authorization', 'req.headers.cookie', 'req.headers["x-goog-api-key"]', 'res.headers["set-cookie"]'],
      censor: '[REDACTED]',
    },
  });
}
