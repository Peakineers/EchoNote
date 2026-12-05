// scripts/build-web.js
// Prepara la carpeta www/ que Capacitor empaqueta dentro de la app de Android.
//
// index.html usa rutas absolutas (/node_modules/bootstrap/..., /src/css/...), así que en www/ se
// reproduce la misma estructura que tiene el proyecto, y www/index.html solo redirige a /src/index.html
// (Capacitor siempre abre el index.html de la raíz de webDir).
//
// Se ejecuta con "npm run build:web" (y "npm run android" lo hace antes de sincronizar).

const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const OUT = path.join(ROOT, 'www');

// [origen, destino dentro de www/]. Solo lo que la app necesita
const COPIES = [
    ['src', 'src'],
    ['node_modules/bootstrap/dist', 'node_modules/bootstrap/dist'],
];

const REDIRECT = `<!DOCTYPE html>
<html lang="en">
<head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0, viewport-fit=cover">
    <meta http-equiv="refresh" content="0; url=/src/index.html">
    <title>EchoNotes</title>
    <style>html { background: #10151f; }</style>
    <script>location.replace('/src/index.html');</script>
</head>
<body></body>
</html>
`;

fs.rmSync(OUT, { recursive: true, force: true });
fs.mkdirSync(OUT, { recursive: true });

for (const [from, to] of COPIES) {
    const source = path.join(ROOT, from);
    if (!fs.existsSync(source)) {
        console.error(`No se encuentra "${from}". ¿Has ejecutado "npm install"?`);
        process.exit(1);
    }
    // Los .map (depuración de Bootstrap) no hacen falta en la app
    fs.cpSync(source, path.join(OUT, to), { recursive: true, filter: (file) => !file.endsWith('.map') });
}

fs.writeFileSync(path.join(OUT, 'index.html'), REDIRECT);
console.log('www/ listo');