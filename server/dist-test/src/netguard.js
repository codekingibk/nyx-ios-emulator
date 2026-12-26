import dns from 'node:dns/promises';
import net from 'node:net';
import { HttpError } from './http.js';
const BLOCKED_HOST_SUFFIXES = ['.local', '.internal', '.localhost', '.home.arpa', '.lan'];
const ALLOWED_PORTS = new Set([80, 443, 8080, 8443]);
function ipv4IsPrivate(ip) {
    const parts = ip.split('.').map(Number);
    if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255))
        return true;
    const [a, b] = parts;
    if (a === 0 || a === 10 || a === 127)
        return true;
    if (a === 100 && b >= 64 && b <= 127)
        return true; // CGNAT
    if (a === 169 && b === 254)
        return true; // link-local / cloud metadata
    if (a === 172 && b >= 16 && b <= 31)
        return true;
    if (a === 192 && b === 168)
        return true;
    if (a === 192 && b === 0 && (parts[2] === 0 || parts[2] === 2))
        return true;
    if (a === 198 && (b === 18 || b === 19))
        return true;
    if (a === 198 && b === 51 && parts[2] === 100)
        return true;
    if (a === 203 && b === 0 && parts[2] === 113)
        return true;
    if (a >= 224)
        return true; // multicast + reserved + broadcast
    return false;
}
export function isPrivateIp(rawIp) {
    const ip = rawIp.toLowerCase().split('%')[0];
    const version = net.isIP(ip);
    if (version === 4)
        return ipv4IsPrivate(ip);
    if (version === 6) {
        if (ip === '::' || ip === '::1')
            return true;
        // IPv4-mapped: ::ffff:127.0.0.1 or ::ffff:7f00:1
        const mappedDotted = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/.exec(ip);
        if (mappedDotted)
            return ipv4IsPrivate(mappedDotted[1]);
        const mappedHex = /^::ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/.exec(ip);
        if (mappedHex) {
            const hi = parseInt(mappedHex[1], 16);
            const lo = parseInt(mappedHex[2], 16);
            return ipv4IsPrivate(`${hi >> 8}.${hi & 255}.${lo >> 8}.${lo & 255}`);
        }
        const first16 = parseInt(ip.split(':')[0] || '0', 16);
        if ((first16 & 0xfe00) === 0xfc00)
            return true; // unique local fc00::/7
        if ((first16 & 0xffc0) === 0xfe80)
            return true; // link-local fe80::/10
        if ((first16 & 0xff00) === 0xff00)
            return true; // multicast
        if (first16 === 0x2001 && ip.startsWith('2001:db8:'))
            return true; // doc
        if (ip.startsWith('64:ff9b:') || ip.startsWith('100::'))
            return true; // NAT64 / discard
        return false;
    }
    return true;
}
export async function assertPublicUrl(raw) {
    let url;
    try {
        url = new URL(raw);
    }
    catch {
        throw new HttpError(400, 'invalid_url', 'URL is not valid');
    }
    if (url.protocol !== 'http:' && url.protocol !== 'https:') {
        throw new HttpError(400, 'invalid_url', 'Only http and https URLs are allowed');
    }
    if (url.username || url.password)
        throw new HttpError(400, 'invalid_url', 'Credentials in URLs are not allowed');
    const port = url.port ? Number(url.port) : url.protocol === 'https:' ? 443 : 80;
    if (!ALLOWED_PORTS.has(port))
        throw new HttpError(400, 'invalid_url', 'Port is not allowed');
    const host = url.hostname.toLowerCase().replace(/^\[|\]$/g, '');
    if (host === 'localhost' || BLOCKED_HOST_SUFFIXES.some((s) => host.endsWith(s))) {
        throw new HttpError(400, 'blocked_host', 'Local network hosts are blocked');
    }
    if (net.isIP(host)) {
        if (isPrivateIp(host))
            throw new HttpError(400, 'blocked_host', 'Private network addresses are blocked');
        return url;
    }
    let addresses;
    try {
        addresses = await dns.lookup(host, { all: true, verbatim: true });
    }
    catch {
        throw new HttpError(502, 'dns_failed', `Could not resolve host ${host}`);
    }
    if (addresses.length === 0)
        throw new HttpError(502, 'dns_failed', `Could not resolve host ${host}`);
    for (const addr of addresses) {
        if (isPrivateIp(addr.address))
            throw new HttpError(400, 'blocked_host', 'Host resolves to a private address');
    }
    return url;
}
export async function safeFetch(rawUrl, opts) {
    let current = rawUrl;
    const maxRedirects = opts.maxRedirects ?? 4;
    for (let hop = 0; hop <= maxRedirects; hop++) {
        const url = await assertPublicUrl(current);
        let res;
        try {
            res = await fetch(url, {
                redirect: 'manual',
                signal: AbortSignal.timeout(opts.timeoutMs),
                headers: {
                    'user-agent': 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.2 Mobile/15E148 Safari/604.1',
                    accept: opts.accept || 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
                    'accept-language': 'en-US,en;q=0.9',
                },
            });
        }
        catch (err) {
            const msg = err.name === 'TimeoutError' ? 'Request timed out' : 'Network request failed';
            throw new HttpError(502, 'upstream_failed', msg);
        }
        if (res.status >= 300 && res.status < 400) {
            const location = res.headers.get('location');
            if (!location)
                throw new HttpError(502, 'upstream_failed', 'Redirect without location');
            if (hop === maxRedirects)
                throw new HttpError(502, 'too_many_redirects', 'Too many redirects');
            current = new URL(location, url).toString();
            continue;
        }
        const contentType = (res.headers.get('content-type') || 'application/octet-stream').toLowerCase();
        const reader = res.body?.getReader();
        if (!reader)
            return { status: res.status, finalUrl: url.toString(), contentType, body: Buffer.alloc(0), truncated: false };
        const chunks = [];
        let total = 0;
        let truncated = false;
        try {
            for (;;) {
                const { done, value } = await reader.read();
                if (done)
                    break;
                if (!value)
                    continue;
                const remaining = opts.maxBytes - total;
                if (value.byteLength > remaining) {
                    if (remaining > 0) {
                        chunks.push(value.subarray(0, remaining));
                        total += remaining;
                    }
                    truncated = true;
                    if (!opts.truncate) {
                        await reader.cancel().catch(() => { });
                        throw new HttpError(413, 'response_too_large', 'Upstream response is too large');
                    }
                    await reader.cancel().catch(() => { });
                    break;
                }
                chunks.push(value);
                total += value.byteLength;
            }
        }
        catch (err) {
            if (err instanceof HttpError)
                throw err;
            throw new HttpError(502, 'upstream_failed', 'Failed while reading upstream response');
        }
        return { status: res.status, finalUrl: url.toString(), contentType, body: Buffer.concat(chunks), truncated };
    }
    throw new HttpError(502, 'too_many_redirects', 'Too many redirects');
}
