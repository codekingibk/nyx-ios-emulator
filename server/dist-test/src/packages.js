import fs from 'node:fs';
import path from 'node:path';
import { z } from 'zod';
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import { HttpError, log, sha256Hex } from './http.js';
export const PERMISSIONS = [
    'camera',
    'photos',
    'contacts',
    'calendar',
    'reminders',
    'notifications',
    'microphone',
    'location',
    'files',
    'clipboard',
    'motion',
];
export const manifestSchema = z.object({
    id: z.string().regex(/^[a-z][a-z0-9]*(\.[a-z0-9][a-z0-9-]*)+$/, 'id must be reverse-DNS, e.g. com.dev.app'),
    name: z.string().min(1).max(40),
    version: z.string().regex(/^\d+\.\d+\.\d+$/, 'version must be semver x.y.z'),
    build: z.string().max(20).optional(),
    developer: z.string().min(1).max(60),
    category: z.string().min(1).max(30),
    tagline: z.string().max(90).optional(),
    description: z.string().max(4000).optional(),
    accent: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional(),
    icon: z.string().max(24_000).optional(),
    permissions: z.array(z.enum(PERMISSIONS)).max(PERMISSIONS.length).optional(),
    backgroundModes: z.array(z.enum(['audio', 'refresh'])).max(2).optional(),
    minOSVersion: z.string().max(12).optional(),
    entry: z.literal('index.html').optional(),
    screenshots: z.array(z.string().max(8000)).max(6).optional(),
});
const MAX_ZIP_BYTES = 1.6 * 1024 * 1024;
const MAX_UNZIPPED_BYTES = 4 * 1024 * 1024;
const MAX_FILES = 60;
export function compareVersions(a, b) {
    const pa = a.split('.').map(Number);
    const pb = b.split('.').map(Number);
    for (let i = 0; i < 3; i++) {
        const d = (pa[i] || 0) - (pb[i] || 0);
        if (d !== 0)
            return d;
    }
    return 0;
}
export function parsePackage(zipBytes) {
    if (zipBytes.byteLength === 0 || zipBytes.byteLength > MAX_ZIP_BYTES) {
        throw new HttpError(400, 'package_too_large', `Package must be between 1 byte and ${MAX_ZIP_BYTES} bytes`);
    }
    let files;
    try {
        files = unzipSync(zipBytes, {
            filter: (file) => {
                if (file.name.startsWith('/') || file.name.includes('\\') || file.name.split('/').includes('..')) {
                    throw new HttpError(400, 'invalid_package', `Unsafe path in package: ${file.name}`);
                }
                return true;
            },
        });
    }
    catch (err) {
        if (err instanceof HttpError)
            throw err;
        throw new HttpError(400, 'invalid_package', 'Package is not a valid .nyxapp (zip) archive');
    }
    const names = Object.keys(files);
    if (names.length === 0 || names.length > MAX_FILES) {
        throw new HttpError(400, 'invalid_package', `Package must contain 1..${MAX_FILES} files`);
    }
    let total = 0;
    for (const name of names) {
        const data = files[name];
        total += data.byteLength;
        if (total > MAX_UNZIPPED_BYTES)
            throw new HttpError(400, 'package_too_large', 'Unpacked package exceeds 4 MB');
        if (name.startsWith('__MACOSX/') || name.endsWith('.DS_Store'))
            delete files[name];
    }
    const manifestRaw = files['manifest.json'];
    if (!manifestRaw)
        throw new HttpError(400, 'invalid_package', 'manifest.json is missing');
    let manifestJson;
    try {
        manifestJson = JSON.parse(strFromU8(manifestRaw));
    }
    catch {
        throw new HttpError(400, 'invalid_package', 'manifest.json is not valid JSON');
    }
    const parsed = manifestSchema.safeParse(manifestJson);
    if (!parsed.success) {
        throw new HttpError(400, 'invalid_manifest', 'manifest.json failed validation', parsed.error.flatten());
    }
    const index = files['index.html'];
    if (!index)
        throw new HttpError(400, 'invalid_package', 'index.html is missing');
    const indexHtml = strFromU8(index);
    if (indexHtml.length > 400_000)
        throw new HttpError(400, 'invalid_package', 'index.html exceeds 400 KB');
    if (/<script[^>]+src\s*=\s*["']https?:/i.test(indexHtml)) {
        throw new HttpError(400, 'invalid_package', 'External scripts are not allowed in packages');
    }
    return {
        manifest: parsed.data,
        files,
        sha256: sha256Hex(zipBytes),
        sizeBytes: zipBytes.byteLength,
        indexHtml,
    };
}
export function buildPackage(manifest, indexHtml, extra = {}) {
    const entries = {
        'manifest.json': strToU8(JSON.stringify(manifest, null, 2)),
        'index.html': strToU8(indexHtml),
    };
    for (const [name, content] of Object.entries(extra))
        entries[name] = strToU8(content);
    return zipSync(entries, { level: 9 });
}
export function serializeApp(row, includePackage = false) {
    return {
        id: row.id,
        name: row.name,
        version: row.version,
        build: row.build,
        developer: row.developer,
        category: row.category,
        tagline: row.tagline,
        description: row.description,
        icon: row.icon_svg,
        accent: row.accent,
        screenshots: row.screenshots,
        permissions: row.permissions,
        backgroundModes: row.background_modes,
        sizeBytes: row.size_bytes,
        sha256: row.sha256,
        source: row.source,
        manifest: row.manifest,
        publishedAt: new Date(row.published_at).toISOString(),
        updatedAt: new Date(row.updated_at).toISOString(),
        downloads: row.downloads,
        ...(includePackage && row.package ? { packageBase64: Buffer.from(row.package).toString('base64') } : {}),
    };
}
export const APP_COLUMNS = 'id, name, version, build, developer, category, tagline, description, icon_svg, accent, screenshots, permissions, background_modes, size_bytes, sha256, manifest, source, published_at, updated_at, downloads';
export async function upsertApp(db, pkg, zipBytes, source, opts = {}) {
    const m = pkg.manifest;
    const existing = await db.query('SELECT version, source FROM apps WHERE id = $1', [m.id]);
    const row = existing.rows[0];
    if (row && !opts.allowDowngrade && compareVersions(m.version, row.version) <= 0 && source !== 'seed') {
        throw new HttpError(409, 'version_conflict', `Version ${m.version} must be greater than installed catalog version ${row.version}`);
    }
    const icon = m.icon || '';
    const screenshots = JSON.stringify(opts.screenshots ?? m.screenshots ?? []);
    await db.query(`INSERT INTO apps (id, name, version, build, developer, category, tagline, description, icon_svg, accent,
        screenshots, permissions, background_modes, size_bytes, sha256, package, manifest, source, updated_at)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11::jsonb,$12::jsonb,$13::jsonb,$14,$15,$16,$17::jsonb,$18,now())
     ON CONFLICT (id) DO UPDATE SET
       name = EXCLUDED.name, version = EXCLUDED.version, build = EXCLUDED.build, developer = EXCLUDED.developer,
       category = EXCLUDED.category, tagline = EXCLUDED.tagline, description = EXCLUDED.description,
       icon_svg = EXCLUDED.icon_svg, accent = EXCLUDED.accent, screenshots = EXCLUDED.screenshots,
       permissions = EXCLUDED.permissions, background_modes = EXCLUDED.background_modes,
       size_bytes = EXCLUDED.size_bytes, sha256 = EXCLUDED.sha256, package = EXCLUDED.package,
       manifest = EXCLUDED.manifest, source = EXCLUDED.source, updated_at = now()`, [
        m.id,
        m.name,
        m.version,
        m.build || null,
        m.developer,
        m.category,
        m.tagline || '',
        m.description || '',
        icon,
        m.accent || '#0a84ff',
        screenshots,
        JSON.stringify(m.permissions || []),
        JSON.stringify(m.backgroundModes || []),
        pkg.sizeBytes,
        pkg.sha256,
        Buffer.from(zipBytes),
        JSON.stringify(m),
        source,
    ]);
    return { created: !row, version: m.version };
}
export async function seedPackagesFromDir(db, dir) {
    if (!fs.existsSync(dir)) {
        log('warn', 'packages directory missing, skipping seed', { dir });
        return 0;
    }
    let count = 0;
    for (const file of fs.readdirSync(dir).sort()) {
        if (!file.endsWith('.nyxapp'))
            continue;
        try {
            const zip = new Uint8Array(fs.readFileSync(path.join(dir, file)));
            const pkg = parsePackage(zip);
            const existing = await db.query('SELECT version, sha256 FROM apps WHERE id = $1', [pkg.manifest.id]);
            const row = existing.rows[0];
            if (row && row.sha256 === pkg.sha256)
                continue;
            const res = await upsertApp(db, pkg, zip, 'seed', { allowDowngrade: true });
            count++;
            log('info', 'seeded package', { id: pkg.manifest.id, version: res.version });
        }
        catch (err) {
            log('error', 'failed to seed package', { file, error: err.message });
        }
    }
    return count;
}
