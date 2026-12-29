/**
 * tools/build.mjs
 * Empacotador atómico com esbuild para gerar ficheiros HTML verdadeiramente standalone em dist/.
 * - Gera hashes SHA-256 exatos para CSP script-src (zero 'unsafe-inline' em scripts).
 * - Valida ausência de handlers inline on* em HTML tags.
 * - Embute áudios de assets/sounds/ em data:audio/mpeg;base64,...
 * - Constrói em pasta temporária e faz troca por renomeação atómica (dist -> dist.old -> nova).
 */

import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import esbuild from 'esbuild';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '..');
const DIST = path.join(ROOT, 'dist');
const TMP_DIST = path.join(ROOT, `.dist-tmp-${process.pid}`);
const OLD_DIST = path.join(ROOT, `.dist-old-${process.pid}`);

const SOUND_NAMES = [
    'certo',
    'errado',
    'mais_um_ponto',
    'menos_um_ponto',
    'rufar',
    'aplausos',
    'palmas',
    'trompetas',
    'sucesso_guitarra'
];

function escapeClosingScript(code) {
    return code.replace(/<\/script>/gi, '<\\/script>');
}

function sha256Base64(content) {
    return crypto.createHash('sha256').update(content, 'utf8').digest('base64');
}

function findInlineEventHandlers(html) {
    // Ignora conteúdo dentro de <script> e <style>
    const stripped = html
        .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, '')
        .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, '')
        .replace(/<!--[\s\S]*?-->/g, '');
    const matches = [];
    const tagRe = /<[a-zA-Z][^>]*>/g;
    let m;
    while ((m = tagRe.exec(stripped)) !== null) {
        const tag = m[0];
        const attrRe = /\s(on[a-z]+)\s*=/gi;
        let am;
        while ((am = attrRe.exec(tag)) !== null) {
            matches.push({ attr: am[1], tag: tag.slice(0, 80) });
        }
    }
    return matches;
}

function loadEmbeddedSounds() {
    const soundsDir = path.join(ROOT, 'assets', 'sounds');
    const map = {};
    for (const name of SOUND_NAMES) {
        const filePath = path.join(soundsDir, `${name}.mp3`);
        if (!fs.existsSync(filePath)) {
            throw new Error(`Som canónico em falta: ${filePath}`);
        }
        const b64 = fs.readFileSync(filePath).toString('base64');
        map[name] = `data:audio/mpeg;base64,${b64}`;
    }
    return map;
}

function bundleJsEntry(entryRelPath, define = {}) {
    const entryPath = path.join(ROOT, entryRelPath);
    const result = esbuild.buildSync({
        entryPoints: [entryPath],
        bundle: true,
        format: 'iife',
        target: ['es2020'],
        platform: 'browser',
        write: false,
        minify: false,
        define
    });
    return escapeClosingScript(result.outputFiles[0].text);
}

function injectCspAndNormalizeFonts(html, { allowExternalImg = false } = {}) {
    // Torna Google Fonts não bloqueantes e sem referrer (sem onload inline)
    let out = html.replace(
        /<link\s+([^>]*href="https:\/\/fonts\.googleapis\.com\/css2[^"]*"[^>]*)>/gi,
        (_m, attrs) => {
            const cleanAttrs = attrs
                .replace(/\s+onload="[^"]*"/gi, '')
                .replace(/\s+media="[^"]*"/gi, '')
                .replace(/\s+referrerpolicy="[^"]*"/gi, '');
            return `<link ${cleanAttrs} media="print" data-async-font="1" referrerpolicy="no-referrer">`;
        }
    );

    const hasAsyncFont = out.includes('data-async-font="1"');
    if (hasAsyncFont) {
        const loaderScript = `<script>(function(){var links=document.querySelectorAll('link[data-async-font="1"]');for(var i=0;i<links.length;i++){(function(l){function show(){l.media='all';}l.addEventListener('load',show);if(l.sheet)show();})(links[i]);}})();</script>`;
        if (out.includes('</head>')) {
            out = out.replace('</head>', `${loaderScript}\n</head>`);
        }
    }

    // Remover CSP antiga se existir
    out = out.replace(/<meta\s+http-equiv="Content-Security-Policy"[^>]*>\s*/gi, '');

    // Calcular SHA-256 de cada bloco <script> inline
    const hashes = [];
    const scriptRe = /<script\b([^>]*)>([\s\S]*?)<\/script>/gi;
    let m;
    while ((m = scriptRe.exec(out)) !== null) {
        const attrs = m[1] || '';
        if (/\bsrc\s*=/i.test(attrs)) continue;
        const body = m[2];
        if (!body.length) continue;
        hashes.push(`'sha256-${sha256Base64(body)}'`);
    }

    const imgSrc = allowExternalImg ? 'data: blob: https: http:' : 'data: blob:';
    const csp = [
        "default-src 'none'",
        `script-src ${hashes.join(' ') || "'none'"}`,
        "style-src 'unsafe-inline' https://fonts.googleapis.com",
        "font-src https://fonts.gstatic.com data:",
        'media-src data:',
        `img-src ${imgSrc}`,
        "connect-src 'none'",
        "object-src 'none'",
        "base-uri 'none'",
        "form-action 'none'"
    ].join('; ');

    const metaTag = `<meta http-equiv="Content-Security-Policy" content="${csp}">`;
    if (/<head[^>]*>/i.test(out)) {
        out = out.replace(/<head[^>]*>/i, (head) => `${head}\n    ${metaTag}`);
    } else {
        out = `${metaTag}\n${out}`;
    }

    return out;
}

function buildTarget({ name, srcHtml, outRel, embedSounds = false, allowExternalImg = false, strictNoInlineHandlers = true }) {
    const srcPath = path.join(ROOT, srcHtml);
    let html = fs.readFileSync(srcPath, 'utf8');

    // Resolver marcadores <!-- BUNDLE_JS:caminho -->
    html = html.replace(/<!--\s*BUNDLE_JS:([^\s]+)\s*-->/g, (_m, entry) => {
        const code = bundleJsEntry(entry);
        return `<script>${code}</script>`;
    });

    // Resolver marcador <!-- EMBED_SOUNDS_JSON -->
    if (embedSounds && html.includes('/*__EMBED_SOUNDS_MAP__*/')) {
        const sounds = loadEmbeddedSounds();
        html = html.replace('/*__EMBED_SOUNDS_MAP__*/', () => JSON.stringify(sounds));
    }

    // Normalizar Google Fonts e injetar CSP com hashes
    html = injectCspAndNormalizeFonts(html, { allowExternalImg });

    // Validações obrigatórias
    if (!/<\/html>\s*$/i.test(html.trim())) {
        throw new Error(`[${name}] HTML não termina com </html> válido.`);
    }
    if (/<!--\s*BUNDLE_JS:/i.test(html)) {
        throw new Error(`[${name}] Marcador BUNDLE_JS por resolver.`);
    }
    if (strictNoInlineHandlers) {
        const handlers = findInlineEventHandlers(html);
        if (handlers.length > 0) {
            throw new Error(
                `[${name}] Encontrados ${handlers.length} handlers inline on* (ex.: ${handlers[0].attr} em ${handlers[0].tag}).`
            );
        }
    }

    const outPath = path.join(TMP_DIST, outRel);
    fs.mkdirSync(path.dirname(outPath), { recursive: true });
    fs.writeFileSync(outPath, html, 'utf8');
    return { name, outRel, bytes: Buffer.byteLength(html, 'utf8') };
}

function atomicSwapDist() {
    let movedOld = false;
    try {
        if (fs.existsSync(OLD_DIST)) {
            fs.rmSync(OLD_DIST, { recursive: true, force: true });
        }
        if (fs.existsSync(DIST)) {
            fs.renameSync(DIST, OLD_DIST);
            movedOld = true;
        }
        fs.renameSync(TMP_DIST, DIST);
        if (movedOld && fs.existsSync(OLD_DIST)) {
            fs.rmSync(OLD_DIST, { recursive: true, force: true });
        }
    } catch (err) {
        // Rollback seguro caso a troca falhe a meio
        if (movedOld && !fs.existsSync(DIST) && fs.existsSync(OLD_DIST)) {
            try { fs.renameSync(OLD_DIST, DIST); } catch { /* manter backup */ }
        }
        throw err;
    }
}

function main() {
    const targets = [
        {
            name: 'slide-classico',
            srcHtml: 'src/apps/slides/classico/index.html',
            outRel: 'slides/futuro-digital-classico.html',
            allowExternalImg: true
        },
        {
            name: 'slide-fluido',
            srcHtml: 'src/apps/slides/fluido/index.html',
            outRel: 'slides/futuro-digital-fluido.html',
            allowExternalImg: true
        },
        {
            name: 'slide-sintonizador',
            srcHtml: 'src/apps/slides/sintonizador/index.html',
            outRel: 'slides/futuro-digital-sintonizador.html',
            allowExternalImg: true
        },
        {
            name: 'slide-broll',
            srcHtml: 'src/apps/slides/broll/index.html',
            outRel: 'slides/futuro-digital-broll.html',
            allowExternalImg: true
        },
        {
            name: 'quadro-branco',
            srcHtml: 'src/apps/quadro-branco/index.html',
            outRel: 'index.html',
            embedSounds: true,
            allowExternalImg: true
        }
    ];

    if (fs.existsSync(TMP_DIST)) {
        fs.rmSync(TMP_DIST, { recursive: true, force: true });
    }
    fs.mkdirSync(TMP_DIST, { recursive: true });

    try {
        const results = [];
        for (const t of targets) {
            if (!fs.existsSync(path.join(ROOT, t.srcHtml))) {
                throw new Error(`Fonte em falta para target "${t.name}": ${t.srcHtml}`);
            }
            results.push(buildTarget(t));
        }

        // Copiar variante predefinida (classico) para dist/futuro-digital.html
        const classicoSrc = path.join(TMP_DIST, 'slides/futuro-digital-classico.html');
        const defaultSlideDst = path.join(TMP_DIST, 'futuro-digital.html');
        fs.copyFileSync(classicoSrc, defaultSlideDst);
        results.push({
            name: 'slide-default (classico)',
            outRel: 'futuro-digital.html',
            bytes: fs.statSync(defaultSlideDst).size
        });

        atomicSwapDist();

        console.log('\nBuild concluído com sucesso (troca atómica em dist/):');
        for (const r of results) {
            console.log(`  - dist/${r.outRel.padEnd(40)} ${(r.bytes / 1024).toFixed(1)} KB`);
        }
    } catch (err) {
        if (fs.existsSync(TMP_DIST)) {
            fs.rmSync(TMP_DIST, { recursive: true, force: true });
        }
        console.error('\nERRO no build (dist/ anterior preservado):', err.message);
        process.exit(1);
    }
}

main();
