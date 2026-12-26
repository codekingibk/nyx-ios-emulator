import * as cheerio from 'cheerio';
import { HttpError, log } from './http.js';
import { safeFetch } from './netguard.js';
const RAW_ALLOWED = /^(image\/|text\/css|font\/|audio\/|video\/|application\/(font|octet-stream|x-font))/;
const HTML_MAX = 2_500_000;
const RAW_MAX = 4_000_000;
export function publicBase(req, cfg) {
    const fixed = process.env.PUBLIC_BASE_URL;
    if (fixed)
        return fixed.replace(/\/$/, '');
    const proto = req.headers['x-forwarded-proto']?.split(',')[0] || req.protocol || 'https';
    const host = req.headers['x-forwarded-host']?.split(',')[0] || req.get('host') || 'localhost';
    return `${proto}://${host}`;
}
export function proxyUrl(proxyBase, target, token, raw = false) {
    return `${proxyBase}/api/proxy?url=${encodeURIComponent(target)}&t=${encodeURIComponent(token)}${raw ? '&raw=1' : ''}`;
}
function resolveHttp(raw, base) {
    if (!raw)
        return null;
    const trimmed = raw.trim();
    if (!trimmed || trimmed.startsWith('#') || /^(javascript|data|blob|about|mailto|tel):/i.test(trimmed))
        return null;
    try {
        const u = new URL(trimmed, base);
        if (u.protocol !== 'http:' && u.protocol !== 'https:')
            return null;
        u.hash = '';
        return u.toString();
    }
    catch {
        return null;
    }
}
function rewriteCss(css, base, proxyBase, token) {
    return css.replace(/url\(\s*(['"]?)([^'")]+)\1\s*\)/gi, (whole, _q, inner) => {
        if (/^data:/i.test(inner))
            return whole;
        const abs = resolveHttp(inner, base);
        if (!abs)
            return whole;
        return `url("${proxyUrl(proxyBase, abs, token, true)}")`;
    });
}
export function rewriteHtml(html, finalUrl, proxyBase, token) {
    const base = new URL(finalUrl);
    const $ = cheerio.load(html);
    $('script, noscript, iframe, frame, frameset, object, embed, applet, base, portal, template').remove();
    $('meta[http-equiv]').each((_, el) => {
        const equiv = ($(el).attr('http-equiv') || '').toLowerCase();
        if (equiv === 'refresh' || equiv.includes('security'))
            $(el).remove();
    });
    $('link').each((_, el) => {
        const rel = ($(el).attr('rel') || '').toLowerCase();
        if (!rel.includes('stylesheet'))
            $(el).remove();
    });
    $('*').each((_, el) => {
        const attribs = el.attribs;
        if (!attribs)
            return;
        for (const name of Object.keys(attribs)) {
            const lower = name.toLowerCase();
            if (lower.startsWith('on') || lower === 'srcdoc' || lower === 'ping' || lower === 'integrity' || lower === 'nonce') {
                $(el).removeAttr(name);
            }
        }
    });
    const rewriteAttr = (selector, attr, raw) => {
        $(selector).each((_, el) => {
            const value = $(el).attr(attr);
            if (!value)
                return;
            if (/^data:/i.test(value.trim()))
                return;
            const abs = resolveHttp(value, base);
            if (!abs) {
                $(el).removeAttr(attr);
                return;
            }
            $(el).attr(attr, proxyUrl(proxyBase, abs, token, raw));
        });
    };
    rewriteAttr('a[href]', 'href', false);
    rewriteAttr('area[href]', 'href', false);
    rewriteAttr('img[src]', 'src', true);
    rewriteAttr('input[type="image"][src]', 'src', true);
    rewriteAttr('video[poster]', 'poster', true);
    rewriteAttr('source[src]', 'src', true);
    rewriteAttr('link[rel~="stylesheet"][href]', 'href', true);
    $('img[srcset], source[srcset]').removeAttr('srcset');
    $('form').each((_, el) => {
        $(el).attr('action', `${proxyBase}/api/proxy`);
        $(el).attr('method', 'get');
        $(el).attr('target', '_self');
    });
    $('style').each((_, el) => {
        const text = $(el).html() || '';
        $(el).html(rewriteCss(text, base, proxyBase, token));
    });
    $('[style]').each((_, el) => {
        const style = $(el).attr('style') || '';
        if (style.includes('url('))
            $(el).attr('style', rewriteCss(style, base, proxyBase, token));
    });
    const head = $('head');
    const injection = `
    <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
    <style>
      html { -webkit-text-size-adjust: 100%; }
      body { word-wrap: break-word; overflow-wrap: anywhere; }
      img, video, canvas, svg { max-width: 100%; height: auto; }
      a { -webkit-tap-highlight-color: rgba(10,132,255,.2); }
      .nyx-reader-note { display:none; }
    </style>`;
    if (head.length)
        head.prepend(injection);
    else
        $('html').prepend(`<head>${injection}</head>`);
    return $.html();
}
export function errorPage(title, message) {
    const esc = (s) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
    return `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
  <style>
    body{margin:0;font:15px/1.5 -apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif;background:#f2f2f7;color:#1c1c1e;display:flex;align-items:center;justify-content:center;min-height:100vh;padding:28px;text-align:center}
    .card{max-width:320px} h1{font-size:20px;margin:0 0 8px} p{color:#6c6c70;margin:0}
  </style></head><body><div class="card"><h1>${esc(title)}</h1><p>${esc(message)}</p></div></body></html>`;
}
function sendHtml(res, status, html) {
    res.status(status);
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('Content-Security-Policy', "default-src 'none'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; font-src 'self' data:; media-src 'self' data:; frame-src 'none'; form-action 'self'; base-uri 'none'");
    res.send(html);
}
/**
 * Sanitized external web proxy used by the emulator's Safari app.
 * Auth is via short-lived HMAC token in the query string (an iframe cannot
 * send Authorization headers). Scripts are stripped and a strict CSP is set.
 */
export async function handleProxy(req, res, cfg, verifyToken) {
    const token = typeof req.query.t === 'string' ? req.query.t : undefined;
    if (!verifyToken(token)) {
        sendHtml(res, 401, errorPage('Session expired', 'Reload Safari to get a fresh browsing token.'));
        return;
    }
    const rawTarget = typeof req.query.url === 'string' ? req.query.url : '';
    if (!rawTarget) {
        sendHtml(res, 400, errorPage('Bad request', 'No URL was supplied.'));
        return;
    }
    const isRaw = req.query.raw === '1';
    const proxyBase = publicBase(req, cfg);
    try {
        if (isRaw) {
            const result = await safeFetch(rawTarget, {
                timeoutMs: cfg.proxyTimeoutMs,
                maxBytes: RAW_MAX,
                accept: 'image/avif,image/webp,image/apng,image/*,text/css,*/*;q=0.5',
            });
            const type = result.contentType.split(';')[0].trim();
            if (!RAW_ALLOWED.test(type))
                throw new HttpError(415, 'unsupported_type', 'This resource type is not proxied');
            res.status(200);
            res.setHeader('Content-Type', result.contentType);
            res.setHeader('Cache-Control', 'private, max-age=300');
            res.setHeader('X-Content-Type-Options', 'nosniff');
            res.send(result.body);
            return;
        }
        const wantsSearch = req.query.q && !rawTarget;
        void wantsSearch;
        const result = await safeFetch(rawTarget, {
            timeoutMs: cfg.proxyTimeoutMs,
            maxBytes: HTML_MAX,
            truncate: true,
        });
        const type = result.contentType.split(';')[0].trim();
        if (type === 'text/html' || type === 'application/xhtml+xml') {
            const html = rewriteHtml(result.body.toString('utf8'), result.finalUrl, proxyBase, token || '');
            sendHtml(res, result.status >= 400 ? result.status : 200, html);
            return;
        }
        if (type === 'text/plain' || type === 'application/json' || type === 'text/markdown') {
            const text = result.body.toString('utf8');
            const esc = text.replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[c] || c);
            sendHtml(res, 200, `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>body{margin:0;padding:16px;font:13px/1.5 ui-monospace,SFMono-Regular,Menlo,monospace;white-space:pre-wrap;word-break:break-word;background:#fff;color:#111}</style></head><body>${esc}</body></html>`);
            return;
        }
        if (type.startsWith('image/') || type.startsWith('application/pdf')) {
            if (result.body.byteLength > RAW_MAX)
                throw new HttpError(413, 'response_too_large', 'Resource too large');
            res.status(200);
            res.setHeader('Content-Type', result.contentType);
            res.setHeader('Cache-Control', 'private, max-age=300');
            res.setHeader('X-Content-Type-Options', 'nosniff');
            res.send(result.body);
            return;
        }
        sendHtml(res, 415, errorPage('Can’t display this page', 'Safari can’t show this type of content inside the emulator.'));
    }
    catch (err) {
        if (err instanceof HttpError) {
            if (err.code === 'blocked_host' || err.code === 'invalid_url') {
                sendHtml(res, 400, errorPage('Safari can’t open this page', 'That address isn’t allowed for safety reasons.'));
            }
            else if (err.code === 'response_too_large') {
                sendHtml(res, 413, errorPage('Page too large', 'This page is too large to display in the emulator.'));
            }
            else {
                sendHtml(res, 502, errorPage('Safari can’t open this page', 'The server stopped responding, or the page could not be reached.'));
            }
        }
        else {
            log('error', 'proxy failure', { error: err.message });
            sendHtml(res, 502, errorPage('Safari can’t open this page', 'The page could not be reached.'));
        }
    }
}
