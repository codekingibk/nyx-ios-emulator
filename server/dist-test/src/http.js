import crypto from 'node:crypto';
export class HttpError extends Error {
    status;
    code;
    details;
    constructor(status, code, message, details) {
        super(message || code);
        this.status = status;
        this.code = code;
        this.details = details;
    }
}
export function asyncRoute(fn) {
    return (req, res, next) => {
        Promise.resolve(fn(req, res, next)).catch(next);
    };
}
export function parseWith(schema, data) {
    const result = schema.safeParse(data);
    if (!result.success) {
        throw new HttpError(400, 'validation_error', 'Invalid request payload', result.error.flatten());
    }
    return result.data;
}
export function sha256Hex(input) {
    return crypto.createHash('sha256').update(input).digest('hex');
}
export function clientIp(req) {
    const fwd = req.headers['x-forwarded-for'];
    const raw = Array.isArray(fwd) ? fwd[0] : fwd || req.socket.remoteAddress || 'unknown';
    return String(raw).split(',')[0].trim();
}
export function ipHash(ip) {
    return sha256Hex(`nyxos-ip:${ip}`).slice(0, 24);
}
export function log(level, msg, extra) {
    const line = JSON.stringify({ t: new Date().toISOString(), level, msg, ...extra });
    if (level === 'error')
        console.error(line);
    else
        console.log(line);
}
