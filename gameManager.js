/**Módulo gameManager: gestiona el emparejamiento por grupos, las partidas activas en memoria,
 * la validación en el servidor de todas las reglas del Alquerque (movimientos, capturas múltiples
 * y regla del soplo), el tiempo límite de 2 minutos y el envío de eventos SSE (update).
 */

const storage = require('./storage');

const TURN_TIMEOUT_MS = 2 * 60 * 1000; // 2 minutos máximos sin actividad

// partidas activas indexadas por su hash gameId y cola de espera por grupo
const games = new Map();
const waitingByGroup = new Map();

// genera la matriz inicial 5x5 ("Red" arriba en fila 0, "Blue" abajo en fila 4 y centro vacío)
function createInitialPieces() {
    return [
        ['Red',  'Red',  'Red',  'Red',  'Red' ],
        ['Red',  'Red',  'Red',  'Red',  'Red' ],
        ['Red',  'Red',  null,   'Blue', 'Blue'],
        ['Blue', 'Blue', 'Blue', 'Blue', 'Blue'],
        ['Blue', 'Blue', 'Blue', 'Blue', 'Blue']
    ];
}

function clonePieces(pieces) {
    return pieces.map(row => [...row]);
}

// comprueba si dos casillas adyacentes están unidas por una línea del tablero 5x5
function areConnected(r1, c1, r2, c2) {
    const dr = Math.abs(r1 - r2);
    const dc = Math.abs(c1 - c2);
    if (dr > 1 || dc > 1 || (dr === 0 && dc === 0)) return false;
    if (dr === 1 && dc === 1) {
        return (r1 + c1) % 2 === 0; // solo las posiciones con suma par tienen diagonales
    }
    return true;
}

// valida un movimiento simple sin captura según el color ('Red' avanza hacia fila 4, 'Blue' hacia fila 0)
function isValidNormalMove(pieces, fromR, fromC, toR, toC, color) {
    if (toR < 0 || toR >= 5 || toC < 0 || toC >= 5) return false;
    if (pieces[fromR][fromC] !== color || pieces[toR][toC] !== null) return false;
    if (!areConnected(fromR, fromC, toR, toC)) return false;

    const advanceR = toR - fromR;
    if (color === 'Red') {
        if (advanceR < 0) return false; // Red no puede retroceder hacia fila 0
        if (fromR === 4 && advanceR !== 0) return false; // en línea de fondo solo horizontal
    } else {
        if (advanceR > 0) return false; // Blue no puede retroceder hacia fila 4
        if (fromR === 0 && advanceR !== 0) return false; // en línea de fondo solo horizontal
    }
    return true;
}

// valida un salto de captura sobre una pieza rival hacia una casilla vacía
function isValidCapture(pieces, fromR, fromC, toR, toC, color) {
    if (toR < 0 || toR >= 5 || toC < 0 || toC >= 5) return false;
    if (pieces[fromR][fromC] !== color || pieces[toR][toC] !== null) return false;

    const dr = toR - fromR;
    const dc = toC - fromC;
    if ((Math.abs(dr) !== 2 && dr !== 0) || (Math.abs(dc) !== 2 && dc !== 0)) return false;
    if (dr === 0 && dc === 0) return false;

    const midR = fromR + dr / 2;
    const midC = fromC + dc / 2;
    if (!areConnected(fromR, fromC, midR, midC)) return false;

    const rivalColor = color === 'Red' ? 'Blue' : 'Red';
    return pieces[midR][midC] === rivalColor;
}

// devuelve todas las posiciones {row, column} de un color que tienen al menos una captura disponible
function getCapturingPieces(pieces, color) {
    const result = [];
    const jumps = [[-2, 0], [2, 0], [0, -2], [0, 2], [-2, -2], [-2, 2], [2, -2], [2, 2]];

    for (let r = 0; r < 5; r++) {
        for (let c = 0; c < 5; c++) {
            if (pieces[r][c] === color) {
                for (const [jr, jc] of jumps) {
                    if (isValidCapture(pieces, r, c, r + jr, c + jc, color)) {
                        result.push({ row: r, column: c });
                        break;
                    }
                }
            }
        }
    }
    return result;
}

// comprueba si desde (r, c) la pieza puede encadenar otra captura sin pisar casillas ya visitadas
function canContinueCapture(pieces, r, c, color, visitedChain) {
    const jumps = [[-2, 0], [2, 0], [0, -2], [0, 2], [-2, -2], [-2, 2], [2, -2], [2, 2]];
    for (const [jr, jc] of jumps) {
        const destR = r + jr;
        const destC = c + jc;
        const visited = visitedChain.some(pos => pos.row === destR && pos.column === destC);
        if (!visited && isValidCapture(pieces, r, c, destR, destC, color)) {
            return true;
        }
    }
    return false;
}

// comprueba si al jugador del color indicado le quedan fichas y al menos una jugada legal
function hasAnyValidAction(pieces, color) {
    if (getCapturingPieces(pieces, color).length > 0) return true;

    const dirs = [[-1, 0], [1, 0], [0, -1], [0, 1], [-1, -1], [-1, 1], [1, -1], [1, 1]];
    for (let r = 0; r < 5; r++) {
        for (let c = 0; c < 5; c++) {
            if (pieces[r][c] === color) {
                for (const [dr, dc] of dirs) {
                    if (isValidNormalMove(pieces, r, c, r + dr, c + dc, color)) {
                        return true;
                    }
                }
            }
        }
    }
    return false;
}

function getOpponentNick(game, nick) {
    return Object.keys(game.players).find(p => p !== nick) || null;
}

// envía un objeto JSON a todos los clientes conectados por SSE a esta partida
function broadcastUpdate(game, payload) {
    const message = `data: ${JSON.stringify(payload)}\n\n`;
    for (const [, clientRes] of game.sseClients.entries()) {
        try {
            clientRes.write(message);
        } catch (err) {
            // ignorar si el socket ya se cerró
        }
    }
}

// limpia el temporizador de inactividad de una partida
function clearGameTimer(game) {
    if (game.timeoutId) {
        clearTimeout(game.timeoutId);
        game.timeoutId = null;
    }
}

// cierra la partida, guarda el resultado en ranking.json si ya había empezado y notifica el ganador
function finishGame(game, winner, extraFields = {}) {
    clearGameTimer(game);
    const wasPlaying = game.status === 'playing';
    game.status = 'finished';
    game.winner = winner;

    if (waitingByGroup.get(game.group) === game.id) {
        waitingByGroup.delete(game.group);
    }

    // solo se contabiliza en el ranking si realmente llegaron a emparejarse dos jugadores
    if (wasPlaying) {
        storage.recordMatchResult(game.group, Object.keys(game.players), winner);
    }

    const payload = {
        ...extraFields,
        winner
    };
    if (game.pieces) {
        payload.pieces = game.pieces;
    }
    if (game.acceptedDraw && game.acceptedDraw.length > 0) {
        payload.acceptedDraw = [...game.acceptedDraw];
    }

    broadcastUpdate(game, payload);

    // liberar la partida de memoria pasado un breve margen tras notificar
    setTimeout(() => {
        for (const [, clientRes] of game.sseClients.entries()) {
            try { clientRes.end(); } catch (e) { /* ignorar */ }
        }
        game.sseClients.clear();
        games.delete(game.id);
    }, 5000);
}

// reinicia el contador de 2 minutos; si vence, ejecuta salida automática
function resetGameTimer(game) {
    clearGameTimer(game);
    game.timeoutId = setTimeout(() => {
        if (game.status === 'waiting') {
            finishGame(game, null);
        } else if (game.status === 'playing') {
            const loser = game.turn;
            const winner = getOpponentNick(game, loser);
            finishGame(game, winner);
        }
    }, TURN_TIMEOUT_MS);
}

// 1. Emparejar jugadores (POST /join)
function joinGame(group, nick) {
    const waitingId = waitingByGroup.get(group);

    if (waitingId && games.has(waitingId)) {
        const game = games.get(waitingId);

        // si el mismo jugador vuelve a llamar a join mientras espera, devolvemos su misma partida
        if (game.players[nick]) {
            return { status: 200, body: { game: game.id } };
        }

        // emparejar con el segundo jugador e iniciar la partida
        waitingByGroup.delete(group);
        game.players[nick] = 'Red';
        game.status = 'playing';
        game.pieces = createInitialPieces();
        game.turn = game.initial;
        game.turnPhase = 'idle';
        game.selectedOrigin = null;
        game.pendingPieces = null;
        game.captureChain = [];
        game.huffCandidates = [];
        game.acceptedDraw = [];

        resetGameTimer(game);

        broadcastUpdate(game, {
            pieces: game.pieces,
            initial: game.initial,
            turn: game.turn,
            players: game.players
        });

        return { status: 200, body: { game: game.id } };
    }

    // no hay nadie esperando en este grupo: crear partida en espera con hash MD5
    const gameId = storage.generateGameId(`${group}-${nick}`);
    const newGame = {
        id: gameId,
        group,
        status: 'waiting',
        initial: nick,
        players: { [nick]: 'Blue' },
        pieces: null,
        turn: null,
        turnPhase: 'idle',
        selectedOrigin: null,
        pendingPieces: null,
        captureChain: [],
        huffCandidates: [],
        acceptedDraw: [],
        sseClients: new Map(),
        timeoutId: null,
        winner: null
    };

    games.set(gameId, newGame);
    waitingByGroup.set(group, gameId);
    resetGameTimer(newGame);

    return { status: 200, body: { game: gameId } };
}

// 2. Conectar cliente a Server-Sent Events (GET /update?nick=...&game=...)
function attachUpdateStream(nick, gameId, req, res, corsHeaders) {
    const game = games.get(gameId);
    if (!game || !game.players[nick]) {
        return { ok: false, status: 400, error: 'Invalid game reference or player' };
    }

    res.writeHead(200, {
        ...corsHeaders,
        'Content-Type': 'text/event-stream; charset=utf-8',
        'Cache-Control': 'no-cache',
        'Connection': 'keep-alive'
    });

    game.sseClients.set(nick, res);

    // si la partida ya está en marcha o terminada, enviar el estado actual nada más conectar
    if (game.status === 'playing') {
        const initialEvent = {
            pieces: game.pieces,
            initial: game.initial,
            turn: game.turn,
            players: game.players
        };
        if (game.acceptedDraw.length > 0) {
            initialEvent.acceptedDraw = [...game.acceptedDraw];
        }
        res.write(`data: ${JSON.stringify(initialEvent)}\n\n`);
    } else if (game.status === 'finished') {
        res.write(`data: ${JSON.stringify({ winner: game.winner })}\n\n`);
    }

    req.on('close', () => {
        if (game.sseClients.get(nick) === res) {
            game.sseClients.delete(nick);
        }
    });

    return { ok: true };
}

// 3. Abandonar espera o rendirse (POST /leave)
function leaveGame(nick, gameId) {
    const game = games.get(gameId);
    if (!game || !game.players[nick] || game.status === 'finished') {
        return { status: 400, body: { error: 'Invalid game identifier' } };
    }

    if (game.status === 'waiting') {
        finishGame(game, null);
        return { status: 200, body: {} };
    }

    const winner = getOpponentNick(game, nick);
    finishGame(game, winner);
    return { status: 200, body: {} };
}

// 4. Proponer o aceptar empate en cualquier momento (POST /draw)
function proposeDraw(nick, gameId) {
    const game = games.get(gameId);
    if (!game || !game.players[nick] || game.status !== 'playing') {
        return { status: 400, body: { error: 'Invalid game identifier' } };
    }

    if (!game.acceptedDraw.includes(nick)) {
        game.acceptedDraw.push(nick);
    }

    if (game.acceptedDraw.length >= 2) {
        finishGame(game, null, {
            initial: game.initial,
            turn: game.turn,
            players: game.players
        });
        return { status: 200, body: {} };
    }

    broadcastUpdate(game, {
        pieces: game.pieces,
        initial: game.initial,
        turn: game.turn,
        players: game.players,
        acceptedDraw: [...game.acceptedDraw]
    });

    return { status: 200, body: {} };
}

// 5. Procesar clic en una casilla del tablero (POST /notify)
function notifyMove(nick, gameId, position) {
    const game = games.get(gameId);
    if (!game || !game.players[nick] || game.status !== 'playing') {
        return { status: 400, body: { error: 'Invalid game identifier' } };
    }

    if (
        !position ||
        typeof position !== 'object' ||
        !Number.isInteger(position.row) ||
        !Number.isInteger(position.column) ||
        position.row < 0 || position.row > 4 ||
        position.column < 0 || position.column > 4
    ) {
        return { status: 400, body: { error: 'Invalid position coordinates' } };
    }

    if (game.turn !== nick) {
        return { status: 400, body: { error: 'Not your turn' } };
    }

    const { row, column } = position;
    const myColor = game.players[nick];
    const rivalColor = myColor === 'Red' ? 'Blue' : 'Red';
    const rivalNick = getOpponentNick(game, nick);

    // Fase A: inicio del turno (soplar pieza infractora o seleccionar pieza propia)
    if (game.turnPhase === 'idle') {
        // comprobar regla del soplo si el jugador clica una ficha rival penalizable
        if (
            game.huffCandidates.length > 0 &&
            game.pieces[row][column] === rivalColor &&
            game.huffCandidates.some(p => p.row === row && p.column === column)
        ) {
            game.pieces[row][column] = null;
            game.huffCandidates = [];
            game.acceptedDraw = [];
            resetGameTimer(game);

            // si al soplar esa pieza el rival se queda sin fichas o sin jugadas, gana el jugador actual
            if (!hasAnyValidAction(game.pieces, rivalColor)) {
                finishGame(game, nick, {
                    position: { row, column },
                    selected: [{ row, column }],
                    initial: game.initial,
                    turn: game.turn,
                    players: game.players
                });
                return { status: 200, body: {} };
            }

            broadcastUpdate(game, {
                position: { row, column },
                selected: [{ row, column }],
                pieces: game.pieces,
                initial: game.initial,
                turn: game.turn,
                players: game.players
            });
            return { status: 200, body: {} };
        }

        if (game.pieces[row][column] !== myColor) {
            return { status: 400, body: { error: 'You must select a piece of your own color' } };
        }

        game.turnPhase = 'selected';
        game.selectedOrigin = { row, column };
        resetGameTimer(game);

        broadcastUpdate(game, {
            position: { row, column },
            selected: [{ row, column }],
            pieces: game.pieces,
            initial: game.initial,
            turn: game.turn,
            players: game.players
        });
        return { status: 200, body: { message: 'pick a cell to move to' } };
    }

    // Fase B: pieza propia ya seleccionada (deseleccionar, cambiar pieza, mover o primer salto)
    if (game.turnPhase === 'selected') {
        const origin = game.selectedOrigin;

        // clic sobre la misma pieza: cancelar selección
        if (origin.row === row && origin.column === column) {
            game.turnPhase = 'idle';
            game.selectedOrigin = null;
            resetGameTimer(game);

            broadcastUpdate(game, {
                position: { row, column },
                selected: [],
                pieces: game.pieces,
                initial: game.initial,
                turn: game.turn,
                players: game.players
            });
            return { status: 200, body: {} };
        }

        // clic sobre otra pieza propia: cambiar la selección directamente
        if (game.pieces[row][column] === myColor) {
            game.selectedOrigin = { row, column };
            resetGameTimer(game);

            broadcastUpdate(game, {
                position: { row, column },
                selected: [{ row, column }],
                pieces: game.pieces,
                initial: game.initial,
                turn: game.turn,
                players: game.players
            });
            return { status: 200, body: { message: 'pick a cell to move to' } };
        }

        if (game.pieces[row][column] !== null) {
            return { status: 400, body: { error: 'Destination position is not empty' } };
        }

        // movimiento simple sin captura
        if (isValidNormalMove(game.pieces, origin.row, origin.column, row, column, myColor)) {
            const capturingBefore = getCapturingPieces(game.pieces, myColor);

            game.pieces[row][column] = myColor;
            game.pieces[origin.row][origin.column] = null;

            // si había capturas obligatorias y no capturó, sus piezas quedan expuestas al soplo
            game.huffCandidates = capturingBefore.map(p =>
                (p.row === origin.row && p.column === origin.column) ? { row, column } : p
            );
            game.acceptedDraw = [];
            game.turnPhase = 'idle';
            game.selectedOrigin = null;
            game.turn = rivalNick;

            if (!hasAnyValidAction(game.pieces, rivalColor)) {
                finishGame(game, nick, {
                    position: { row, column },
                    selected: [origin, { row, column }],
                    initial: game.initial,
                    turn: game.turn,
                    players: game.players
                });
                return { status: 200, body: {} };
            }

            resetGameTimer(game);
            broadcastUpdate(game, {
                position: { row, column },
                selected: [{ row, column }],
                pieces: game.pieces,
                initial: game.initial,
                turn: game.turn,
                players: game.players
            });
            return { status: 200, body: {} };
        }

        // primer salto de captura
        if (isValidCapture(game.pieces, origin.row, origin.column, row, column, myColor)) {
            const tempBoard = clonePieces(game.pieces);
            const midR = origin.row + (row - origin.row) / 2;
            const midC = origin.column + (column - origin.column) / 2;
            tempBoard[row][column] = myColor;
            tempBoard[origin.row][origin.column] = null;
            tempBoard[midR][midC] = null;

            game.pendingPieces = tempBoard;
            game.captureChain = [origin, { row, column }];
            game.turnPhase = 'capturing';
            resetGameTimer(game);

            broadcastUpdate(game, {
                position: { row, column },
                selected: [{ row, column }],
                pieces: game.pieces,
                initial: game.initial,
                turn: game.turn,
                players: game.players
            });
            return { status: 200, body: { message: 'click again to conclude or do another capture' } };
        }

        return { status: 400, body: { error: 'Move violates Alquerque rules' } };
    }

    // Fase C: cadena de captura en curso (confirmar fin de jugada o realizar otro salto)
    if (game.turnPhase === 'capturing') {
        const head = game.captureChain[game.captureChain.length - 1];

        // clic de nuevo en la posición actual para finalizar la captura
        if (head.row === row && head.column === column) {
            const missedFurtherCapture = canContinueCapture(
                game.pendingPieces,
                row,
                column,
                myColor,
                game.captureChain
            );

            game.pieces = game.pendingPieces;
            game.pendingPieces = null;
            game.huffCandidates = missedFurtherCapture ? [{ row, column }] : [];
            game.acceptedDraw = [];
            const fullChain = [...game.captureChain];
            game.captureChain = [];
            game.turnPhase = 'idle';
            game.selectedOrigin = null;
            game.turn = rivalNick;

            if (!hasAnyValidAction(game.pieces, rivalColor)) {
                finishGame(game, nick, {
                    position: { row, column },
                    selected: fullChain,
                    initial: game.initial,
                    turn: game.turn,
                    players: game.players
                });
                return { status: 200, body: {} };
            }

            resetGameTimer(game);
            broadcastUpdate(game, {
                position: { row, column },
                selected: fullChain,
                pieces: game.pieces,
                initial: game.initial,
                turn: game.turn,
                players: game.players
            });
            return { status: 200, body: {} };
        }

        // siguiente salto encadenado dentro de una captura múltiple
        const alreadyVisited = game.captureChain.some(pos => pos.row === row && pos.column === column);
        if (alreadyVisited || !isValidCapture(game.pendingPieces, head.row, head.column, row, column, myColor)) {
            return { status: 400, body: { error: 'Invalid continuation jump in multi-capture' } };
        }

        const midR = head.row + (row - head.row) / 2;
        const midC = head.column + (column - head.column) / 2;
        game.pendingPieces[row][column] = myColor;
        game.pendingPieces[head.row][head.column] = null;
        game.pendingPieces[midR][midC] = null;
        game.captureChain.push({ row, column });
        resetGameTimer(game);

        broadcastUpdate(game, {
            position: { row, column },
            selected: [{ row, column }],
            pieces: game.pieces,
            initial: game.initial,
            turn: game.turn,
            players: game.players
        });
        return { status: 200, body: { message: 'click again to conclude or do another capture' } };
    }

    return { status: 400, body: { error: 'Invalid game state' } };
}

module.exports = {
    joinGame,
    attachUpdateStream,
    leaveGame,
    proposeDraw,
    notifyMove
};
