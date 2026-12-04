/**Archivo principal del servidor Node.js (punto de entrada index.js).
 * Escucha en el puerto 8105 (Grupo 5), sirve los archivos estáticos del cliente
 * y procesa las peticiones de la API del juego.
 */

const http = require('http');
const fs = require('fs');
const path = require('path');
const storage = require('./storage');
const gameManager = require('./gameManager');

const PORT = 8105; // puerto asignado al Grupo 5 (81XX)

// tipos MIME permitidos para servir los archivos estáticos de la interfaz
const MIME_TYPES = {
    '.html': 'text/html; charset=utf-8',
    '.css':  'text/css; charset=utf-8',
    '.js':   'application/javascript; charset=utf-8',
    '.svg':  'image/svg+xml',
    '.png':  'image/png',
    '.ico':  'image/x-icon'
};

// archivos internos del servidor que nunca deben servirse al navegador
const SERVER_FILES = new Set([
    'index.js',
    'storage.js',
    'gameManager.js',
    'users.json',
    'ranking.json',
    'rankings.json'
]);

// cabeceras comunes para permitir peticiones desde cualquier origen (CORS)
const CORS_HEADERS = {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type'
};

// envía una respuesta en formato JSON con el código HTTP correspondiente (200, 400, 401, 404)
function sendJSON(res, statusCode, payload) {
    res.writeHead(statusCode, {
        ...CORS_HEADERS,
        'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': 'no-cache'
    });
    res.end(JSON.stringify(payload));
}

// lee y parsea el cuerpo JSON enviado en una petición POST
function readJSONBody(req) {
    return new Promise((resolve, reject) => {
        let body = '';
        req.on('data', chunk => {
            body += chunk;
            // límite básico por seguridad para evitar cuerpos gigantes
            if (body.length > 1e6) {
                req.destroy();
                reject(new Error('Payload too large'));
            }
        });
        req.on('end', () => {
            if (!body) {
                reject(new Error('Empty body'));
                return;
            }
            try {
                const parsed = JSON.parse(body);
                if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
                    reject(new Error('Body must be a JSON object'));
                    return;
                }
                resolve(parsed);
            } catch (err) {
                reject(new Error('Invalid JSON'));
            }
        });
        req.on('error', reject);
    });
}

// sirve index.html, hojas CSS y scripts JS del cliente desde la carpeta raíz
function serveStaticFile(res, pathname) {
    const cleanPath = pathname === '/' ? '/index.html' : pathname;

    // bloquear subcarpetas ocultas, rutas relativas (..) o archivos internos del servidor
    if (cleanPath.includes('..') || cleanPath.split('/').some(part => part.startsWith('.'))) {
        return sendJSON(res, 404, { error: 'Not found' });
    }

    const fileName = path.basename(cleanPath);
    // solo permitir archivos que estén directamente en la raíz del proyecto
    if (`/${fileName}` !== cleanPath || SERVER_FILES.has(fileName)) {
        return sendJSON(res, 404, { error: 'Not found' });
    }

    const ext = path.extname(fileName).toLowerCase();
    const contentType = MIME_TYPES[ext];
    if (!contentType) {
        return sendJSON(res, 404, { error: 'Unsupported file type' });
    }

    const filePath = path.join(__dirname, fileName);
    fs.readFile(filePath, (err, content) => {
        if (err) {
            return sendJSON(res, 404, { error: 'File not found' });
        }
        res.writeHead(200, {
            ...CORS_HEADERS,
            'Content-Type': contentType
        });
        res.end(content);
    });
}

// creación del servidor y enrutamiento principal de solicitudes
const server = http.createServer(async (req, res) => {
    let parsedUrl;
    try {
        parsedUrl = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
    } catch (err) {
        return sendJSON(res, 400, { error: 'Malformed URL' });
    }

    const pathname = parsedUrl.pathname;

    // respuesta a preflight CORS del navegador
    if (req.method === 'OPTIONS') {
        res.writeHead(204, CORS_HEADERS);
        return res.end();
    }

    // peticiones POST de la API del juego
    if (req.method === 'POST') {
        // comprobar primero si el endpoint existe para devolver 404 ante rutas desconocidas
        const knownPostRoutes = new Set(['/register', '/ranking', '/join', '/leave', '/notify', '/draw']);
        if (!knownPostRoutes.has(pathname)) {
            return sendJSON(res, 404, { error: `Unknown request: ${pathname}` });
        }

        let data;
        try {
            data = await readJSONBody(req);
        } catch (err) {
            return sendJSON(res, 400, { error: 'Invalid JSON body' });
        }

        // 1. Solicitud register: registra un jugador nuevo o verifica su contraseña
        if (pathname === '/register') {
            const { nick, password } = data;
            if (typeof nick !== 'string' || typeof password !== 'string' || nick.trim() === '' || password === '') {
                return sendJSON(res, 400, { error: 'Invalid arguments: nick and password must be non-empty strings' });
            }

            const result = storage.registerOrVerifyUser(nick.trim(), password);
            if (!result.ok) {
                return sendJSON(res, 401, { error: result.error });
            }
            return sendJSON(res, 200, {});
        }

        // 2. Solicitud ranking: devuelve el top 10 del grupo indicado
        if (pathname === '/ranking') {
            const { group } = data;
            if (typeof group !== 'number' || !Number.isInteger(group) || group < 0) {
                return sendJSON(res, 400, { error: 'Invalid arguments: group must be a valid integer' });
            }

            const ranking = storage.getRanking(group);
            return sendJSON(res, 200, { ranking });
        }

        // 3. Solicitud join: une a dos jugadores o deja al primero en espera
        if (pathname === '/join') {
            const { group, nick, password } = data;
            if (
                typeof group !== 'number' || !Number.isInteger(group) || group < 0 ||
                typeof nick !== 'string' || nick.trim() === '' ||
                typeof password !== 'string' || password === ''
            ) {
                return sendJSON(res, 400, { error: 'Invalid arguments for join' });
            }

            if (!storage.verifyCredentials(nick.trim(), password)) {
                return sendJSON(res, 401, { error: 'Invalid credentials' });
            }

            const result = gameManager.joinGame(group, nick.trim());
            return sendJSON(res, result.status, result.body);
        }

        // 4. Solicitud leave: cancela búsqueda o se rinde en partida activa
        if (pathname === '/leave') {
            const { nick, password, game } = data;
            if (
                typeof nick !== 'string' || nick.trim() === '' ||
                typeof password !== 'string' || password === '' ||
                typeof game !== 'string' || game.trim() === ''
            ) {
                return sendJSON(res, 400, { error: 'Invalid arguments for leave' });
            }

            if (!storage.verifyCredentials(nick.trim(), password)) {
                return sendJSON(res, 401, { error: 'Invalid credentials' });
            }

            const result = gameManager.leaveGame(nick.trim(), game);
            return sendJSON(res, result.status, result.body);
        }

        // 5. Solicitud draw: propone o acepta empate en cualquier momento
        if (pathname === '/draw') {
            const { nick, password, game } = data;
            if (
                typeof nick !== 'string' || nick.trim() === '' ||
                typeof password !== 'string' || password === '' ||
                typeof game !== 'string' || game.trim() === ''
            ) {
                return sendJSON(res, 400, { error: 'Invalid arguments for draw' });
            }

            if (!storage.verifyCredentials(nick.trim(), password)) {
                return sendJSON(res, 401, { error: 'Invalid credentials' });
            }

            const result = gameManager.proposeDraw(nick.trim(), game);
            return sendJSON(res, result.status, result.body);
        }

        // 6. Solicitud notify: notifica al servidor la posición implicada en una jugada
        if (pathname === '/notify') {
            const { nick, password, game, position } = data;
            if (
                typeof nick !== 'string' || nick.trim() === '' ||
                typeof password !== 'string' || password === '' ||
                typeof game !== 'string' || game.trim() === '' ||
                typeof position !== 'object' || position === null
            ) {
                return sendJSON(res, 400, { error: 'Invalid arguments for notify' });
            }

            if (!storage.verifyCredentials(nick.trim(), password)) {
                return sendJSON(res, 401, { error: 'Invalid credentials' });
            }

            const result = gameManager.notifyMove(nick.trim(), game, position);
            return sendJSON(res, result.status, result.body);
        }
    }

    // peticiones GET: suscripción SSE (/update) o archivos estáticos del cliente
    if (req.method === 'GET') {
        if (pathname === '/update') {
            const nick = parsedUrl.searchParams.get('nick');
            const game = parsedUrl.searchParams.get('game');
            if (!nick || !nick.trim() || !game || !game.trim()) {
                return sendJSON(res, 400, { error: 'Missing nick or game parameter' });
            }

            const sseResult = gameManager.attachUpdateStream(nick.trim(), game.trim(), req, res, CORS_HEADERS);
            if (!sseResult.ok) {
                return sendJSON(res, sseResult.status, { error: sseResult.error });
            }
            return;
        }

        return serveStaticFile(res, pathname);
    }

    // cualquier otro método o ruta desconocida
    return sendJSON(res, 404, { error: 'Unknown request' });
});

server.listen(PORT, () => {
    console.log(`Servidor Alquerque (Grupo 5) escuchando en http://localhost:${PORT}`);
});
