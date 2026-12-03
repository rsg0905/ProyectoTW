//Lectura y escritura de users.json y ranking.json con fs, y cifrado de contraseñas con crypto.
//se encarga de persistir los datos en JSON usando fs y de cifrar las contraseñas con crypto antes de guardarlas. 
const fs = require('fs'); 
const path = require('path');
const crypto = require('crypto');

const USERS_FILE = path.join(__dirname, 'users.json'); 
const RANKINGS_FILE = path.join(__dirname, 'ranking.json');

//CARGAR ARCHIVO JSON DE FORMA SEGURA. 
function loadJsonFile(filePath, defaultValue) {
    try {
        if(!fs.existsSync(filePath)) return defaultValue;
        const raw = fs.readFileSync(filePath, 'utf8');
        return raw ? JSON.parse(raw): defaultValue;
    } catch (e) {
        console.error(`Error loading ${filePath}:`, e);
        return defaultValue;
    }
}

function saveJsonFile(filePath, data) {
    fs.writeFileSync(filePath, JSON.stringify(data, null, 2), 'utf8');
}

// Cifrar contraseña con crypto
function hashPassword(password) {
    return crypto.createHash('sha256').update(password).digest('hex');
}


// Generar identificador único de partida (MD5 con datos + hora)
function generateGameId(seed) {
    const value = `${seed}-${Date.now()}-${Math.random()}`;
    return crypto.createHash('md5').update(value).digest('hex');
}

// Registrar usuario o verificar contraseña si ya existe
function registerOrVerifyUser(nick, password) {
    const users = loadJSON(USERS_FILE, {});
    const hashed = hashPassword(password);

    if (!users[nick]) {
        users[nick] = hashed;
        saveJsonFile(USERS_FILE, users);
        return { ok: true };
    }

    if (users[nick] === hashed) {
        return { ok: true };
    }

    return { ok: false, error: 'User registered with a different password' };
}

// Verificar credenciales para peticiones autenticadas (join, notify, leave, draw)
function verifyCredentials(nick, password) {
    const users = loadJsonFile(USERS_FILE, {});
    return Boolean(users[nick] && users[nick] === hashPassword(password));
}

// Obtener Top 10 de un grupo ordenado por victorias
function getRanking(group) {
    const rankings = loadJsonFile(RANKINGS_FILE, {});
    const groupData = rankings[group] || {};

    return Object.entries(groupData)
        .map(([nick, stats]) => ({
            nick,
            victories: stats.victories,
            games: stats.games
        }))
        .sort((a, b) => b.victories - a.victories || a.games - b.games)
        .slice(0, 10);
}

// Actualizar estadísticas tras terminar una partida
function recordMatchResult(group, players, winner) {
    const rankings = loadJsonFile(RANKINGS_FILE, {});
    if (!rankings[group]) rankings[group] = {};

    for (const nick of players) {
        if (!rankings[group][nick]) {
            rankings[group][nick] = { victories: 0, games: 0 };
        }
        rankings[group][nick].games += 1;
        if (winner === nick) {
            rankings[group][nick].victories += 1;
        }
    }

    saveJsonFile(RANKINGS_FILE, rankings);
}

module.exports = {
    generateGameId,
    registerOrVerifyUser,
    verifyCredentials,
    getRanking,
    recordMatchResult
};