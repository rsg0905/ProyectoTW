//Crea el servidor HTTP, enruta las peticiones y sirve los archivos estáticos
const http = require('http');
const fs = require('fs');
const path = require('path');
const url = require('url');
const storage = require('./storage');

const PORT = 8105; //puerto del servidor HTTP: 81XX (05 grupo 5)

const MIME_TYPES = {
    '.html': 'text/html; charset=utf-8', // Para servir index.html y otros archivos HTML
    '.css':  'text/css; charset=utf-8', // Para servir estilos CSS
    '.js':   'application/javascript; charset=utf-8', // Para servir scripts JS
    '.json': 'application/json; charset=utf-8', // Para servir datos JSON
    '.png':  'image/png', // Para servir imágenes PNG
    '.ico':  'image/x-icon' // Para servir iconos
};

// Enviar respuesta JSON con cabeceras CORS
function sendJSON(res, statusCode, payload) {
    res.writeHead(statusCode, {
        'Content-Type': 'application/json; charset=utf-8',
        'Access-Control-Allow-Origin': '*',
        'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
        'Access-Control-Allow-Headers': 'Content-Type'
    });
    res.end(JSON.stringify(payload));
}

// Leer cuerpo JSON de una petición POST
function readJSONBody(req) {
    return new Promise((resolve, reject) => {
        let body = '';
        req.on('data', chunk => { body += chunk; });
        req.on('end', () => {
            if (!body) return resolve({});
            try {
                resolve(JSON.parse(body));
            } catch {
                reject(new Error('Invalid JSON'));
            }
        });
        req.on('error', reject);
    });
}

// Servir archivos estáticos del cliente (HTML, CSS, JS)
function serveStaticFile(res, pathname) {
    const fileName = pathname === '/' ? 'index.html' : path.basename(pathname);
    const ext = path.extname(fileName);

    // Evitar servir archivos del servidor o datos privados
    const forbidden = ['index.js', 'storage.js', 'gameManager.js', 'users.json', 'rankings.json'];
    if (forbidden.includes(fileName) || !MIME_TYPES[ext]) {
        return sendJSON(res, 404, { error: 'Not found' });
    }

    const filePath = path.join(__dirname, fileName);
    fs.readFile(filePath, (err, content) => {
        if (err) return sendJSON(res, 404, { error: 'File not found' });
        res.writeHead(200, { 'Content-Type': MIME_TYPES[ext] });
        res.end(content);
    });
}

const server = http.createServer(async (req, res) => {
    const parsedUrl = url.parse(req.url, true);
    const pathname = parsedUrl.pathname;

    // Preflight CORS
    if (req.method === 'OPTIONS') {
        res.writeHead(204, {
            'Access-Control-Allow-Origin': '*',
            'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
            'Access-Control-Allow-Headers': 'Content-Type'
        });
        return res.end();
    }

    // Rutas POST de la API
    if (req.method === 'POST') {
        let data;
        try {
            data = await readJSONBody(req);
        } catch {
            return sendJSON(res, 400, { error: 'Invalid JSON body' });
        }

        // 1. POST /register
        if (pathname === '/register') {
            const { nick, password } = data;
            if (typeof nick !== 'string' || typeof password !== 'string' || !nick.trim() || !password) {
                return sendJSON(res, 400, { error: 'Invalid nick or password' });
            }
            const result = storage.registerOrVerifyUser(nick.trim(), password);
            if (!result.ok) {
                return sendJSON(res, 401, { error: result.error });
            }
            return sendJSON(res, 200, {});
        }

        // 2. POST /ranking
        if (pathname === '/ranking') {
            const { group } = data;
            if (!Number.isInteger(group) || group < 0) {
                return sendJSON(res, 400, { error: 'Invalid group' });
            }
            return sendJSON(res, 200, { ranking: storage.getRanking(group) });
        }

        // Aquí añadiremos /join, /leave, /notify y /draw en el Paso 3
        return sendJSON(res, 404, { error: `Unknown request: ${pathname}` });
    }

    // Rutas GET: /update (SSE) o archivos estáticos
    if (req.method === 'GET') {
        return serveStaticFile(res, pathname);
    }
    //error si la ruta no es válida
    sendJSON(res, 404, { error: 'Method not allowed' });
});

server.listen(PORT, () => {
    console.log(`Alquerque server listening on http://localhost:${PORT}`);
});