/**Clase principal que une la interfaz gráfica (HTML), la lógica matemática y la IA. Gestiona los turnos, 
 * los eventos de usuario (clics) y el flujo de la partida
 */
    
class Game {
    constructor() {
        this.turn = 1; // 1 for red, 2 for blue
        this.interactionMode = 'select_piece'; // 'select_piece' or 'select_destination'
        this.selectedBox = null; // {row, col} of the selected box
        this.visitedPositions = []; // For chain captures
        this.huffCandidates = []; // Pieces that can be huffed

        this.gameOverModal = document.getElementById('game-over-modal'); //dialog de fin de partida
        this.gameOverMessage = document.getElementById('game-over-message'); //párrafo dentro del dialog que mostrará el mensaje de fin de partida

        this.STORAGE_KEY = 'alquerque_local_stats'; //clave para guardar las puntuaciones locales en el navegador
        this.CANCELLED_KEY = 'alquerque_cancelled_searches'; //clave para descontar búsquedas online canceladas
        this.statistics = this.loadStatistics(); //cargar estadísticas guardadas o iniciar a 0
        this.updateStatisticsUI(); //mostrar las estadísticas en la tabla nada más abrir la web

        this.displayMessages = document.querySelector('#mensajes p'); // Elemento donde se mostrarán los mensajes de estado del juego
        this.board = null;
        this.ia = null; 

        //propiedades para gestionar las partidas en modo online
        this.mode = 'computer'; // 'computer' o 'player'
        this.api = null; // instancia de ServerAPI
        this.onlineGroup = null; // grupo usado en la partida online actual
        this.nick = null; 
        this.password = null;
        this.onlineGameId = null; // identificador hash de la partida en el servidor
        this.myColor = null; // color asignado por el servidor ('Red' o 'Blue')
        this.onlineTurn = null; // nick del jugador que tiene el turno
        this.waitingOpponent = false; // indica si estamos en la cola esperando rival
        this.serverSelected = []; // casillas resaltadas de la última jugada recibida
        this.onlineBusy = false; // evita solapar dos peticiones notify seguidas
        this.onlineLastClicked = null; // casilla propia seleccionada antes de mover o capturar
        this.onlineCaptureChain = []; // recorrido de casillas durante una captura múltiple online
        this.onlineAlreadyAnimated = false; // evita repetir la animación cuando llega el update final
        this.cancelRecorded = false; // evita descontar dos veces la misma búsqueda cancelada
        this.btnDraw = document.getElementById('btn-draw'); // botón de propuesta de empate
    }
    
    //recupera las estadísticas contra la IA guardadas en localStorage
    loadStatistics() {
        const defaultStats = {
            3: { wins: 0, losses: 0 },
            5: { wins: 0, losses: 0 }
        };

        try {
            const rawData = localStorage.getItem(this.STORAGE_KEY);
            if (!rawData) {
                return defaultStats; //si aún no hay datos guardados empezamos desde cero
            }

            const parsed = JSON.parse(rawData);

            //comprobar que existen los registros de ambos tamaños de tablero
            if (parsed && parsed[3] && parsed[5]) {
                return parsed;
            }
        } catch (error) {
            console.warn('Error leyendo estadísticas locales:', error);
        }

        return defaultStats;
    }

    //guarda el objeto de estadísticas en localStorage convertido a texto JSON
    saveStatistics() {
        try {
            localStorage.setItem(this.STORAGE_KEY, JSON.stringify(this.statistics));
        } catch (error) {
            console.warn('Error guardando estadísticas locales:', error);
        }
    }

    //actualiza los contadores de victorias y derrotas en la tabla HTML
    updateStatisticsUI() {
        for (const size of [3, 5]) {
            const winsCell = document.getElementById(`wins-${size}`);
            const lossesCell = document.getElementById(`losses-${size}`);

            if (winsCell) winsCell.innerText = this.statistics[size].wins;
            if (lossesCell) lossesCell.innerText = this.statistics[size].losses;
        }
    }

    //registra una búsqueda online cancelada para compensar que el servidor suma +1 a games al hacer leave en espera
    recordCancelledSearch(group, nick) {
        if (!group || !nick) return;
        try {
            const raw = localStorage.getItem(this.CANCELLED_KEY);
            const map = raw ? JSON.parse(raw) : {};
            const key = `${group}_${nick}`;
            map[key] = (map[key] || 0) + 1;
            localStorage.setItem(this.CANCELLED_KEY, JSON.stringify(map));
        } catch (error) {
            console.warn('Error guardando búsqueda cancelada:', error);
        }
    }

    //devuelve cuántas búsquedas sin rival se han cancelado para este grupo y jugador
    getCancelledSearches(group, nick) {
        if (!group || !nick) return 0;
        try {
            const raw = localStorage.getItem(this.CANCELLED_KEY);
            if (!raw) return 0;
            const map = JSON.parse(raw);
            return map[`${group}_${nick}`] || 0;
        } catch (error) {
            return 0;
        }
    }

    //deja preparado un tablero 5x5 limpio al seleccionar modo online sin entrar aún en cola
    prepareOnlineBoard() {
        if (this.api) {
            if (this.onlineGameId && this.interactionMode !== 'game_over') {
                if (this.waitingOpponent && !this.cancelRecorded) {
                    this.recordCancelledSearch(this.onlineGroup, this.nick);
                    this.cancelRecorded = true;
                }
                this.api.leave(this.nick, this.password, this.onlineGameId).catch(() => {});
            }
            this.api.closeUpdateStream();
        }
        this.mode = 'player';
        this.onlineGameId = null;
        this.waitingOpponent = false;
        this.onlineBusy = false;
        this.onlineLastClicked = null;
        this.onlineCaptureChain = [];
        this.serverSelected = [];
        this.selectedBox = null;
        this.huffCandidates = [];
        this.interactionMode = 'game_over';
        if (this.btnDraw) this.btnDraw.innerText = 'Propose a draw';

        this.board = new Board(5, document.getElementById('tablero'));
        this.board.generateDashboard();
        this.refreshScreen();
        this.displayMessages.innerText = 'Online mode ready (5x5). Click "Start Game" to find an opponent.';
    }

    Start(size, iaLevel, firstPlayer) {
        //si veníamos de una partida o búsqueda online, salir limpiamente y cerrar conexión
        if (this.api) {
            if (this.onlineGameId && this.interactionMode !== 'game_over') {
                if (this.waitingOpponent && !this.cancelRecorded) {
                    this.recordCancelledSearch(this.onlineGroup, this.nick);
                    this.cancelRecorded = true;
                }
                this.api.leave(this.nick, this.password, this.onlineGameId).catch(() => {});
            }
            this.api.closeUpdateStream();
        }
        this.onlineGameId = null;
        this.mode = 'computer'; // modo juego local contra la IA
        this.waitingOpponent = false;
        this.onlineBusy = false;
        this.onlineLastClicked = null;
        this.onlineCaptureChain = [];
        this.onlineAlreadyAnimated = false;
        this.serverSelected = [];
        if (this.btnDraw) this.btnDraw.innerText = 'Propose a draw'; // restaurar texto del botón de empate

        this.board = new Board(size, document.getElementById('tablero')); // Crea un nuevo tablero de juego con el tamaño especificado y lo asocia al elemento del DOM
        this.ia = new IA(iaLevel); // Crea una nueva instancia de la IA con el nivel de dificultad especificado
        this.turn = firstPlayer; // Establece el primer jugador (1 = rojo, 2 = azul)

        this.selectedBox = null;  
        this.visitedPositions = [];
        this.huffCandidates = [];
        this.interactionMode = 'select_piece';

        this.board.generateDashboard();  // Genera el tablero
        this.refreshScreen(); // Dibuja el tablero y vincula los eventos de clic a las casillas

        // Retraso visual para el primer turno de la IA
        if (this.turn === 2) {
            this.displayMessages.innerText = `Board generated. Computer starts (Blue)...`;
            // Espera 800 milisegundos antes de que el ordenador mueva
            setTimeout(() => this.iaPlay(), 800);
        } else {
            this.displayMessages.innerText = `Board generated. Your turn (Red)!`;
        }
    }

    async StartOnline(api, group, nick, password) {
        //si ya estamos buscando rival en este mismo grupo, no cancelar ni volver a hacer join
        if (this.mode === 'player' && this.waitingOpponent && this.onlineGameId && this.nick === nick && this.onlineGroup === group) {
            this.displayMessages.innerText = 'Already waiting for an opponent...';
            return;
        }

        //si había otra partida online activa, abandonarla antes de empezar una nueva
        if (this.api) {
            if (this.onlineGameId && this.interactionMode !== 'game_over') {
                if (this.waitingOpponent && !this.cancelRecorded) {
                    this.recordCancelledSearch(this.onlineGroup, this.nick);
                    this.cancelRecorded = true;
                }
                try {
                    await this.api.leave(this.nick, this.password, this.onlineGameId);
                } catch (error) { /* si ya había terminado en el servidor no pasa nada */ }
            }
            this.api.closeUpdateStream();
        }

        //inicializar variables del modo online
        this.mode = 'player';
        this.api = api;
        this.onlineGroup = group;
        this.nick = nick;
        this.password = password;
        this.onlineGameId = null;
        this.myColor = null;
        this.onlineTurn = null;
        this.waitingOpponent = true;
        this.onlineBusy = false;
        this.onlineLastClicked = null;
        this.onlineCaptureChain = [];
        this.onlineAlreadyAnimated = false;
        this.cancelRecorded = false;
        this.serverSelected = [];
        this.selectedBox = null;
        this.huffCandidates = [];
        this.interactionMode = 'select_piece';
        if (this.btnDraw) this.btnDraw.innerText = 'Propose a draw';

        //preparar el tablero 
        this.board = new Board(5, document.getElementById('tablero')); // El tamaño del tablero es fijo a 5x5 para el modo online
        this.board.generateDashboard();
        this.refreshScreen();

        try {
            this.displayMessages.innerText = 'Joining match...';
            const data = await this.api.join(group, nick, password);
            this.onlineGameId = data.game;
            this.displayMessages.innerText = 'Waiting for an opponent...';

            this.api.openUpdateStream(
                nick,
                this.onlineGameId,
                (updateData) => this.handleServerUpdate(updateData),
                () => {
                    if (this.interactionMode !== 'game_over') {
                        this.displayMessages.innerText = 'Connection lost with server.';
                    }
                }
            );
        } catch (error) {
            this.waitingOpponent = false;
            this.interactionMode = 'game_over';
            this.displayMessages.innerText = `Error joining game: ${error.message}`;
        }
    }

    refreshScreen() { // Actualiza la visualización del tablero y vincula los eventos de clic a las casillas
        this.board.drawBoard(this.selectedBox, this.huffCandidates, this.serverSelected);
        this.vinculateEventListeners();
    }

    vinculateEventListeners() {
        //asigna el evento click a cada casilla leyendo siempre el valor actual del tablero
        const boxes = document.querySelectorAll('.box');
        let counter = 0;
        for (let r = 0; r < this.board.size; r++) {
            for (let c = 0; c < this.board.size; c++) {
                boxes[counter].onclick = () => this.handleClickBox(r, c, this.board.state[r][c]);
                counter++;
            }
        }
    }

    // Mueve la ficha de una casilla a otra sin capturar
    executeMove(fromR, fromC, toR, toC, player) {
        this.board.state[toR][toC] = player;
        this.board.state[fromR][fromC] = 0;
        this.board.animateMove(fromR, fromC, toR, toC, player);
    }

    // Mueve la ficha y retira la pieza saltada
    executeJump(fromR, fromC, toR, toC, player) {
        const midR = fromR + (toR - fromR) / 2;
        const midC = fromC + (toC - fromC) / 2;
        const capturedPlayer = this.board.state[midR][midC];

        this.executeMove(fromR, fromC, toR, toC, player);
        this.board.state[midR][midC] = 0;

        if (capturedPlayer) {
            this.board.animateRemoval(midR, midC, capturedPlayer);
        }
    }

    //Máquina de estados para manejar la interacción del usuario con el tablero.
    // Regla del soplo + captura múltiple
    //argumentos: fila en la que se hizo clic, columna en la que se hizo clic y valor de la casilla (0, 1 o 2)
    async handleClickBox(row, col, value) {

        if (this.interactionMode === 'game_over') return;

        //modo online: gestionar selección, movimientos a un clic y capturas múltiples con el servidor
        if (this.mode === 'player') {
            if (this.waitingOpponent || !this.onlineGameId || this.onlineBusy) return;

            if (this.onlineTurn && this.onlineTurn !== this.nick) {
                this.displayMessages.innerText = `Wait for your turn. Opponent's turn (${this.onlineTurn}).`;
                return;
            }

            const myPlayerNum = this.myColor === 'Red' ? 1 : 2;
            this.onlineBusy = true;

            try {
                // Caso 1: ya estamos en mitad de una captura múltiple online
                if (this.onlineCaptureChain.length > 0) {
                    const head = this.onlineCaptureChain[this.onlineCaptureChain.length - 1];

                    // Si vuelve a pulsar sobre la ficha actual, confirma el fin del turno en esa posición
                    if (row === head.row && col === head.col) {
                        this.onlineCaptureChain = [];
                        this.onlineLastClicked = null;
                        this.onlineAlreadyAnimated = true;
                        await this.api.notify(this.nick, this.password, this.onlineGameId, { row, column: col });
                        return;
                    }

                    // Si pulsa el siguiente destino de salto en la captura múltiple
                    const res = await this.api.notify(this.nick, this.password, this.onlineGameId, { row, column: col });
                    if (res && res.message && res.message.includes('conclude')) {
                        this.executeJump(head.row, head.col, row, col, myPlayerNum);
                        this.onlineCaptureChain.push({ row, col });

                        // Si desde aquí se puede seguir capturando, mostramos el avance y dejamos seguir saltando
                        if (this.canOnlineCaptureAgain(row, col, myPlayerNum)) {
                            this.serverSelected = [{ row, column: col }];
                            this.refreshScreen();
                            this.displayMessages.innerText = 'You can capture again! Click the next destination (or click your piece to finish).';
                        } else {
                            // Si no quedan más saltos posibles, enviamos automáticamente la confirmación final
                            this.onlineCaptureChain = [];
                            this.onlineLastClicked = null;
                            this.onlineAlreadyAnimated = true;
                            await this.api.notify(this.nick, this.password, this.onlineGameId, { row, column: col });
                        }
                    }
                    return;
                }

                // Caso 2: inicio de jugada normal (seleccionar ficha propia, deseleccionar, soplar, mover o primer salto)
                const origin = this.onlineLastClicked;
                const res = await this.api.notify(this.nick, this.password, this.onlineGameId, { row, column: col });

                if (res && res.message && res.message.includes('pick a cell')) {
                    // Pieza propia seleccionada: resaltamos al instante sin esperar al SSE
                    this.onlineLastClicked = { row, col };
                    this.serverSelected = [{ row, column: col }];
                    this.refreshScreen();
                    this.displayMessages.innerText = `Piece selected (${this.myColor}). Tap the destination.`;
                } else if (res && res.message && res.message.includes('conclude') && origin) {
                    // Primer salto de una captura aceptado por el servidor
                    this.executeJump(origin.row, origin.col, row, col, myPlayerNum);
                    this.onlineCaptureChain = [
                        { row: origin.row, col: origin.col },
                        { row, col }
                    ];

                    if (this.canOnlineCaptureAgain(row, col, myPlayerNum)) {
                        // Hay captura múltiple disponible: actualizamos vista previa y mantenemos el turno
                        this.serverSelected = [{ row, column: col }];
                        this.refreshScreen();
                        this.displayMessages.innerText = 'You can capture again! Click the next destination (or click your piece to finish).';
                    } else {
                        // Captura simple sin más saltos: concluimos automáticamente para no obligar a hacer doble clic
                        this.onlineCaptureChain = [];
                        this.onlineLastClicked = null;
                        this.onlineAlreadyAnimated = true;
                        await this.api.notify(this.nick, this.password, this.onlineGameId, { row, column: col });
                    }
                } else {
                    // Movimiento normal, deselección o soplo completado
                    this.onlineLastClicked = null;
                }
            } catch (error) {
                this.displayMessages.innerText = `Invalid move: ${error.message}`;
            } finally {
                this.onlineBusy = false;
            }

            return;
        }

        //comprobar si el juego ha terminado o si es el turno del jugador 2 (ordenador).
        if (this.turn === 2 || this.interactionMode === 'game_over') return;

        //Regla del soplo: si el jugador anterior tenía una captura disponible y no la hizo se le da la oportunidad de soplar una de sus piezas.
        //comprobar si la lista de piezas sopables no está vacía y si el jugador hace clic en una de esas piezas.
        if (this.huffCandidates.length > 0 && value === 2) {
            //validación con some: como puede haber varias piezas rivales en el tablero, se busca las coordenadas exactas
            //de la pieza que se acaba de clicar coincidan con alguna de las coordenadas guardadas en la lista de piezas sopables. Si coincide, se permite el soplo.
            let isHuffable = this.huffCandidates.some(p => p.row === row && p.col === col);
            if (isHuffable) {
                this.board.animateRemoval(row, col, 2); //anima la desaparición de la pieza soplada
                this.board.state[row][col] = 0;  //borrar la pieza soplada del tablero
                this.huffCandidates = []; // Limpiar la lista de piezas sopables
                this.selectedBox = null; // Resetea la selección de la pieza
                this.interactionMode = 'select_piece';
                this.displayMessages.innerText = `You huffed an opponent's piece! Now make your move.`;
                this.refreshScreen();
                this.checkGameOver();
                return; //la función acaba aqui pero no cambia  el turno. 
            }
        }

        // Modo seleccionar pieza
        if(this.interactionMode === 'select_piece') {

            // Solo puedes seleccionar tus propias fichas
            if(value === this.turn) { //comprobar que el valor de la casilla coincide con el turno del jugador (1 = rojo, 2 = azul)
                this.selectedBox = {row: row, col: col}; // Guardar la posición de la pieza seleccionada
                this.interactionMode = 'select_destination'; 
                this.displayMessages.innerText = `You've selected your piece. Tap the destination.`; 
                this.refreshScreen(); 
            } else { 
                this.displayMessages.innerText = 'You must select a piece of your color.'; 
            }

         //Seleccionar destino de la pieza previamente seleccionada
        } else if(this.interactionMode === 'select_destination') {
            //si el jugador hace click en la misma pieza que ya había seleccionado, se cancela la selección y vuelve al modo de seleccionar pieza.
            if(row === this.selectedBox.row && col === this.selectedBox.col) {

                // No permitir cancelar si hay una cadena de capturas en curso
                if(this.visitedPositions.length > 0) {
                    this.displayMessages.innerText = 'You are in the middle of a multi-capture. You cannot cancel now.';
                    return; 
                }

                /* Plantarse a mitad de una captura múltiple
                if(this.visitedPositions.length > 0) {
                    this.huffCandidates = [this.selectedBox]; // Se marca para que la IA la sople
                    this.selectedBox = null;
                    this.visitedPositions = [];
                    this.interactionMode = 'select_piece';
                    this.turn = 2;
                    this.displayMessages.innerText = 'You stopped capturing. Computer can huff this piece!';
                    this.refreshScreen();
                    setTimeout(() => this.iaPlay(), 600);
                    return; 
                }*/

                this.selectedBox = null; // Deseleccionar la pieza
                this.interactionMode = 'select_piece';  // Volver al modo de seleccionar pieza
                this.displayMessages.innerText = `Selection canceled.`;
                this.refreshScreen();

            } else if(value === 0) { //si el jugador hace click en una casilla vacía: 

                let esMovimiento = this.board.validateNormalMovement(this.selectedBox.row, this.selectedBox.col, row, col, this.turn);
                let esCaptura = this.board.validateCapture(this.selectedBox.row, this.selectedBox.col, row, col, this.turn);

                // Comprobar si la casilla de destino ya fue visitada en esta cadena
                let visited = this.visitedPositions.some(pos => pos.row === row && pos.col === col);
                //si es una captura múltiple, no se puede aterrizar en una casilla previamente visitada:
                if(esCaptura && visited) {
                    this.displayMessages.innerText = 'You cannot land on a previously visited square during a multi-capture.';
                    return;
                }

                // A mitad de cadena no se permite un movimiento normal, solo capturar
                if(this.visitedPositions.length > 0 && esMovimiento) {
                    this.displayMessages.innerText = 'You are in the middle of a multi-capture. You must continue capturing.';
                    return;
                }

                // Si el movimiento es válido (ya sea normal o captura), se ejecuta la jugada
                if (esMovimiento || esCaptura) {

                    // Comprobar si ANTES del movimiento había alguna captura disponible.
                    let captureWasAvailable = this.board.compulsoryCaptureExists(this.turn);
                    let capturingPieces = [];
                    //si habia capturas disponibles y el jugador no las hizo, se guardan las piezas infractoras para que puedan ser sopladas en el siguiente turno.
                    if (captureWasAvailable && this.visitedPositions.length === 0) {
                        capturingPieces = this.board.getCapturingPieces(this.turn); // Guardar las piezas que podían capturar antes del movimiento
                    }

                    // Al moverse, el jugador renuncia al soplo pendiente del turno actual
                    this.huffCandidates = [];

                    // Si fue captura, eliminar la pieza comida del tablero
                    if (esCaptura) {
                        this.executeJump(this.selectedBox.row, this.selectedBox.col, row, col, this.turn);

                        // Memorizar el origen inicial y el nuevo destino en el historial del turno
                        if (this.visitedPositions.length === 0) {
                            this.visitedPositions.push({row: this.selectedBox.row, col: this.selectedBox.col});
                        }
                        this.visitedPositions.push({row: row, col: col});

                        // Comprobar si se puede seguir saltando desde la nueva posición
                        if (this.canCaptureAgain(row, col, this.turn)) {
                            this.selectedBox = {row: row, col: col}; // Mantener la pieza seleccionada para la siguiente captura
                            this.displayMessages.innerText = 'You can capture again! Select the next destination.';
                            this.refreshScreen();
                            return; // No cambiar el turno aún
                        } else {
                            this.visitedPositions = []; // Reiniciar historial de casillas visitadas al finalizar la captura múltiple
                        }
                    } else {
                        this.executeMove(this.selectedBox.row, this.selectedBox.col, row, col, this.turn);
                    }
  
                    this.selectedBox = null;  
                    this.interactionMode = 'select_piece'; 
                    this.turn = this.turn === 1 ? 2 : 1;

                    // Solo hay soplo si el jugador NO capturó pero tenía capturas disponibles.
                    if (captureWasAvailable && !esCaptura) {
                        this.huffCandidates = capturingPieces.map(p => 
                            (p.row === row && p.col === col) ? p : 
                            (this.board.state[p.row][p.col] === 0 ? {row: row, col: col} : p)
                        );
                    }

                    this.refreshScreen();

                    // Comprobar si la partida ha terminado; si no, lanzar turno del ordenador
                    if (!this.checkGameOver()) {
                        this.displayMessages.innerText = `Valid movement. Computer's turn (Blue)...`;
                        if (this.turn === 2) {
                            setTimeout(() => this.iaPlay(), 600);
                        }
                    } 

                } else {
                    this.displayMessages.innerText = 'Invalid movement (Check lines and rules).'; 
                }
            }
        }
    }

    //comprueba en modo online si la ficha que acaba de saltar a (r, c) tiene otro salto disponible
    canOnlineCaptureAgain(r, c, player) {
        const jumps = [ [-2, 0], [2, 0], [0, -2], [0, 2], [-2, -2], [-2, 2], [2, -2], [2, 2] ];
        for (const s of jumps) {
            const destR = r + s[0];
            const destC = c + s[1];
            if (destR >= 0 && destR < this.board.size && destC >= 0 && destC < this.board.size) {
                const visited = this.onlineCaptureChain.some(pos => pos.row === destR && pos.col === destC);
                if (this.board.state[destR][destC] === 0 && !visited && this.board.validateCapture(r, c, destR, destC, player)) {
                    return true;
                }
            }
        }
        return false;
    }

    canCaptureAgain(r, c, player) {
        //posibles saltos: arriba, abajo, izquierda, derecha y diagonales
        let jumps = [ [-2, 0], [2, 0], [0, -2], [0, 2], [-2, -2], [-2, 2], [2, -2], [2, 2] ];
        for(let s of jumps) {  //recorrer todos los posibles saltos
            let destR = r + s[0];  //fila de destino
            let destC = c + s[1];  //columna de destino
            // Comprobar que la casilla de destino está dentro del tablero
            if(destR >= 0 && destR < this.board.size && destC >= 0 && destC < this.board.size){
                // Comprobar que la casilla de destino no ha sido visitada en esta cadena
                let visited = this.visitedPositions.some(pos => pos.row === destR && pos.col === destC); 
                // Comprobar que la casilla de destino está vacía y que la captura es válida
                if(this.board.state[destR][destC] === 0 && !visited && this.board.validateCapture(r, c, destR, destC, player)){
                    return true;
                }
            }
        }
        return false;
    }

    iaPlay() {
        if (this.interactionMode === 'game_over' || this.turn !== 2) return;

        let jugada = this.ia.calculateMove(this.board, this.huffCandidates);

        if (!jugada) {
            this.checkGameOver();
            return;
        }

        if (jugada.type === 'huff') {
            this.board.animateRemoval(jugada.piece.row, jugada.piece.col, 1); //anima desaparición de la pieza soplada
            this.board.state[jugada.piece.row][jugada.piece.col] = 0;
            this.huffCandidates = [];
            this.displayMessages.innerText = "Computer huffed one of your pieces!";
            this.refreshScreen();
            if (!this.checkGameOver()) {
                setTimeout(() => this.iaPlay(), 600); 
            }
            return;
        }

        // Antes de mover, el juego comprueba si la IA está ignorando una captura
        let captureWasAvailable = this.board.compulsoryCaptureExists(2);
        let capturingPieces = [];
        if (captureWasAvailable) {
            capturingPieces = this.board.getCapturingPieces(2);
        }

        // Al mover, la IA renuncia al soplo pendiente que pudiera tener sobre ti en este turno
        this.huffCandidates = [];

        // Ejecutar jugada física en el tablero
        if (jugada.type === 'capture') {
            this.executeJump(jugada.fromR, jugada.fromC, jugada.toR, jugada.toC, 2);
            this.visitedPositions = [
                {row: jugada.fromR, col: jugada.fromC},
                {row: jugada.toR,   col: jugada.toC}
            ];
            let curR = jugada.toR, curC = jugada.toC;
            let next;
            while ((next = this.ia.searchNextCapture(this.board, curR, curC, this.visitedPositions)) !== null) {
                this.executeJump(next.fromR, next.fromC, next.toR, next.toC, 2);
                this.visitedPositions.push({row: next.toR, col: next.toC});
                curR = next.toR;
                curC = next.toC;
            }
            this.visitedPositions = [];
        } else {
            this.executeMove(jugada.fromR, jugada.fromC, jugada.toR, jugada.toC, 2);
        }

        // Si la IA podía capturar pero hizo un movimiento normal cede el derecho a soplarla
        if (captureWasAvailable && jugada.type !== 'capture') {
            this.huffCandidates = capturingPieces.map(p => 
                (p.row === jugada.fromR && p.col === jugada.fromC) ? {row: jugada.toR, col: jugada.toC} : p
            );
        }

        this.turn = 1;
        this.refreshScreen();
        
        if (!this.checkGameOver()) {
            // Aviso en pantalla si la IA ha dejado una pieza vulnerable
            if (this.huffCandidates.length > 0) {
                this.displayMessages.innerText = "Computer missed a capture! Click its highlighted piece to huff it.";
            } else {
                this.displayMessages.innerText = "Computer moved. Your turn (Red)!";
            }
        }
    }

    // CONTROLES DE PARTIDA
    skipTurn() { //saltar turno

        if (this.mode === 'player') return;
        if (this.interactionMode === 'game_over' || this.turn === 2) return;
        
        this.selectedBox = null;
        this.visitedPositions = [];
        this.huffCandidates = []; // Renunciar a los soplos pendientes
        this.interactionMode = 'select_piece';
        this.turn = 2; // Ceder el turno

        this.displayMessages.innerText = "You skipped your turn. Computer's turn (Blue)...";
        this.refreshScreen();

        if (!this.checkGameOver()) {
            setTimeout(() => this.iaPlay(), 600);
        }
    }

    async giveUp() {

        if (this.interactionMode === 'game_over') return;

        if (this.mode === 'player') {
            if (!this.onlineGameId) return;
            try {
                if (this.waitingOpponent && !this.cancelRecorded) {
                    this.recordCancelledSearch(this.onlineGroup, this.nick);
                    this.cancelRecorded = true;
                }
                await this.api.leave(this.nick, this.password, this.onlineGameId);
            } catch (error) {
                this.displayMessages.innerText = `Error leaving match: ${error.message}`;
            }
            return;
        }

        this.interactionMode = 'game_over';
        this.selectedBox = null;
        this.visitedPositions = [];
        this.huffCandidates = [];
        
        this.statistics[this.board.size].losses++;
        this.saveStatistics();
        this.updateStatisticsUI();

        let msg = "You gave up. The computer wins the match!";
        this.displayMessages.innerText = msg;
        this.gameOverMessage.innerText = msg; // Inyecta el texto en el panel
        this.gameOverModal.showModal(); // Abre el panel desplegable
        
        this.refreshScreen();
    }

    async proposeDraw() {

        if (this.interactionMode === 'game_over') return;

        if (this.mode === 'player') {
            if (this.waitingOpponent || !this.onlineGameId) return;
            try {
                await this.api.draw(this.nick, this.password, this.onlineGameId);
            } catch (error) {
                this.displayMessages.innerText = `Error proposing draw: ${error.message}`;
            }
            return;
        }
        
        this.interactionMode = 'game_over';
        this.selectedBox = null;
        this.visitedPositions = [];
        this.huffCandidates = [];

        let msg = "Match ended in a draw by mutual agreement!";
        this.displayMessages.innerText = msg;
        this.gameOverMessage.innerText = msg;
        this.gameOverModal.showModal();
        
        this.refreshScreen();
    }


    hasValidMoves(player) {
        if (this.board.compulsoryCaptureExists(player)) {
            return true;
        }

        const directions = [
            [-1, 0], [1, 0], [0, -1], [0, 1],
            [-1, -1], [-1, 1], [1, -1], [1, 1]
        ];

        for (let r = 0; r < this.board.size; r++) {
            for (let c = 0; c < this.board.size; c++) {
                if (this.board.state[r][c] === player) {
                    for (let d of directions) {
                        let destR = r + d[0];
                        let destC = c + d[1];
                        if (destR >= 0 && destR < this.board.size && destC >= 0 && destC < this.board.size) {
                            if (this.board.state[destR][destC] === 0 && this.board.validateNormalMovement(r, c, destR, destC, player)) {
                                return true;
                            } 
                        }
                    }
                }
            }
        }
        return false;
    }

    checkGameOver() {
       if (!this.hasValidMoves(this.turn)) {
            this.interactionMode = 'game_over';
            this.visitedPositions = [];
            this.huffCandidates = [];
            
            let msg = "";
            if (this.turn === 2) {
                this.statistics[this.board.size].wins++;
                msg = "Congratulations! You won the match!";
            } else {
                this.statistics[this.board.size].losses++;
                msg = "Game Over! You have no valid moves left. Computer wins!";
            }
            
            this.saveStatistics();
            this.updateStatisticsUI();
            
            this.displayMessages.innerText = msg;
            this.gameOverMessage.innerText = msg;
            this.gameOverModal.showModal(); // Despliega la ventana de fin de juego
            
            this.refreshScreen();
            return true;
        }
        return false;
    }


    //procesa los mensajes que llegan del servidor mediante Server-Sent Events (update)
   //procesa los mensajes que llegan del servidor mediante Server-Sent Events (update)
    handleServerUpdate(data) {
        if (data.error) {
            this.displayMessages.innerText = `Server error: ${data.error}`;
            return; 
        }

        //comprobar primero si la partida ha terminado (victoria, derrota, empate o búsqueda cancelada)
        if ('winner' in data) {
            if (data.pieces) {
                this.board.setStateFromServer(data.pieces);
            }
            this.api.closeUpdateStream();
            this.interactionMode = 'game_over';
            this.waitingOpponent = false;
            this.onlineGameId = null;
            this.onlineBusy = false;
            this.onlineLastClicked = null;
            this.onlineCaptureChain = [];
            this.onlineAlreadyAnimated = false;
            this.huffCandidates = [];
            this.serverSelected = [];
            if (this.btnDraw) this.btnDraw.innerText = 'Propose a draw';

            let msg = '';
            if (data.winner === null) {
                if (data.acceptedDraw && data.acceptedDraw.length >= 2) {
                    msg = 'Match ended in a draw by mutual agreement!';
                } else {
                    if (!this.cancelRecorded) {
                        this.recordCancelledSearch(this.onlineGroup, this.nick);
                        this.cancelRecorded = true;
                    }
                    msg = 'Match search cancelled!';
                }
            } else if (data.winner === this.nick) {
                msg = 'Congratulations! You won the match!';
            } else {
                msg = `Game Over! ${data.winner} won the match!`;
            }

            this.displayMessages.innerText = msg;
            this.gameOverMessage.innerText = msg;
            this.gameOverModal.showModal();
            this.refreshScreen();
            return;
        }

        //guardar el color asignado a nuestro usuario y salir del modo de espera
        if (data.players) {
            this.waitingOpponent = false;
            this.myColor = data.players[this.nick] || this.myColor; 
        }

        const prevTurn = this.onlineTurn;
        if (data.turn) {
            this.onlineTurn = data.turn;
            if (data.turn !== this.nick) {
                this.onlineCaptureChain = [];
                this.onlineLastClicked = null;
                this.huffCandidates = [];
            }
        }

        //si estamos en mitad de una captura múltiple propia, conservamos la vista previa local hasta concluir la cadena
        if (this.onlineCaptureChain.length > 0 && this.onlineTurn === this.nick) {
            if (Array.isArray(data.acceptedDraw) && data.acceptedDraw.length > 0 && !data.acceptedDraw.includes(this.nick)) {
                if (this.btnDraw) this.btnDraw.innerText = 'Accept draw';
            }
            return;
        }

        //actualizar matriz de piezas, detectar piezas soplables del rival y animar cambios en el canvas
        if (data.pieces) {
            const prevState = this.board.state.map(r => [...r]);
            const myPlayer = this.myColor === 'Red' ? 1 : 2;
            const rivalPlayer = myPlayer === 1 ? 2 : 1;

            // Comprobar si el rival tenía capturas disponibles ANTES de aplicar el nuevo tablero
            const rivalHadCapture = (prevState.length === this.board.size)
                ? this.board.compulsoryCaptureExists(rivalPlayer)
                : false;
            const rivalCapturingPieces = rivalHadCapture
                ? this.board.getCapturingPieces(rivalPlayer)
                : [];

            this.board.setStateFromServer(data.pieces);

            if (prevState.length === this.board.size) {
                let movedFrom = null;
                let movedTo = null;
                let movedPlayer = 0;
                let myPiecesBefore = 0;
                let myPiecesAfter = 0;
                let boardChanged = false;

                for (let r = 0; r < this.board.size; r++) {
                    for (let c = 0; c < this.board.size; c++) {
                        if (prevState[r][c] !== this.board.state[r][c]) boardChanged = true;
                        if (prevState[r][c] === myPlayer) myPiecesBefore++;
                        if (this.board.state[r][c] === myPlayer) myPiecesAfter++;

                        if (prevState[r][c] === 0 && this.board.state[r][c] !== 0) {
                            movedTo = { row: r, col: c };
                            movedPlayer = this.board.state[r][c];
                        }
                    }
                }

                for (let r = 0; r < this.board.size; r++) {
                    for (let c = 0; c < this.board.size; c++) {
                        if (prevState[r][c] !== 0 && this.board.state[r][c] === 0) {
                            if (movedPlayer && prevState[r][c] === movedPlayer && !movedFrom) {
                                movedFrom = { row: r, col: c };
                            } else if (!this.onlineAlreadyAnimated) {
                                this.board.animateRemoval(r, c, prevState[r][c]);
                            }
                        }
                    }
                }

                if (!this.onlineAlreadyAnimated && movedFrom && movedTo && movedPlayer) {
                    this.board.animateMove(movedFrom.row, movedFrom.col, movedTo.row, movedTo.col, movedPlayer);
                }

                // Calcular piezas soplables cuando el rival acaba de terminar su turno
                if (prevTurn && prevTurn !== this.nick && this.onlineTurn === this.nick) {
                    this.huffCandidates = [];
                    if (myPiecesAfter === myPiecesBefore && rivalHadCapture) {
                        // Caso 1: el rival tenía captura obligatoria pero hizo un movimiento normal
                        this.huffCandidates = rivalCapturingPieces.map(p =>
                            (movedFrom && p.row === movedFrom.row && p.col === movedFrom.col && movedTo)
                                ? { row: movedTo.row, col: movedTo.col }
                                : p
                        );
                    } else if (myPiecesAfter < myPiecesBefore) {
                        // Caso 2: el rival capturó pero se detuvo pudiendo encadenar otro salto
                        const visitedChain = Array.isArray(data.selected) ? data.selected : [];
                        const lastStep = visitedChain.length > 0
                            ? { row: visitedChain[visitedChain.length - 1].row, col: visitedChain[visitedChain.length - 1].column }
                            : movedTo;

                        if (lastStep) {
                            const jumps = [[-2, 0], [2, 0], [0, -2], [0, 2], [-2, -2], [-2, 2], [2, -2], [2, 2]];
                            for (const [jr, jc] of jumps) {
                                const destR = lastStep.row + jr;
                                const destC = lastStep.col + jc;
                                if (destR >= 0 && destR < this.board.size && destC >= 0 && destC < this.board.size) {
                                    const alreadyVisited = visitedChain.some(pos => pos.row === destR && pos.column === destC);
                                    if (!alreadyVisited && this.board.state[destR][destC] === 0 &&
                                        this.board.validateCapture(lastStep.row, lastStep.col, destR, destC, rivalPlayer)) {
                                        this.huffCandidates = [{ row: lastStep.row, col: lastStep.col }];
                                        break;
                                    }
                                }
                            }
                        }
                    }
                } else if (prevTurn === this.nick && boardChanged) {
                    // Limpiar pista amarilla tras ejecutar el soplo o mover
                    this.huffCandidates = [];
                }
            }
            this.onlineAlreadyAnimated = false;
        }

        // Resaltar solo la ficha seleccionada mientras es nuestro turno; limpiar al cambiar de turno
        this.serverSelected = [];
        if (this.onlineTurn === this.nick) {
            if (this.onlineCaptureChain.length > 0) {
                const head = this.onlineCaptureChain[this.onlineCaptureChain.length - 1];
                this.serverSelected = [{ row: head.row, column: head.col }];
            } else if (this.onlineLastClicked) {
                this.serverSelected = [{ row: this.onlineLastClicked.row, column: this.onlineLastClicked.col }];
            }
        }

        //gestionar avisos cuando alguno de los jugadores propone empate
        let drawMsg = '';
        if (Array.isArray(data.acceptedDraw) && data.acceptedDraw.length > 0) {
            if (data.acceptedDraw.includes(this.nick)) { 
                drawMsg = ' | Draw proposed. Waiting for opponent to accept.';
            } else {
                drawMsg = ' | Opponent proposed a draw. Click "Accept draw" to accept.';
                if (this.btnDraw) this.btnDraw.innerText = 'Accept draw';
            }
        } else {
            if (this.btnDraw) this.btnDraw.innerText = 'Propose a draw';
        }

        //mostrar en el panel de mensajes nuestro color, turno y aviso de soplo si aplica
        if (this.onlineTurn) {
            if (this.onlineTurn === this.nick && this.huffCandidates.length > 0 && !this.onlineLastClicked) {
                this.displayMessages.innerText = `Opponent missed a capture! Click its highlighted piece to huff it.${drawMsg}`;
            } else if (this.onlineTurn === this.nick && this.onlineLastClicked) {
                this.displayMessages.innerText = `Piece selected (${this.myColor}). Tap the destination.${drawMsg}`;
            } else {
                const turnText = this.onlineTurn === this.nick 
                    ? `Your turn (${this.myColor})`
                    : `Opponent's turn (${this.onlineTurn})`;
                this.displayMessages.innerText = `Your color: ${this.myColor} | ${turnText}${drawMsg}`;
            }
        }

        this.refreshScreen();
    }
}