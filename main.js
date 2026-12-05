/**Archivo de inicialización que arranca la aplicación. Se encarga de gestionar la configuración inicial y los eventos de la interfaz. */
document.addEventListener('DOMContentLoaded', () => {
    // 1. Instanciar la partida y el cliente del servidor
    const partida = new Game();
    const api = new ServerAPI();
    const GROUP = 5; // número de grupo para las partidas online y el ranking
    // 2. Referencias a la interfaz
    const btnApply = document.getElementById('btn-apply-settings');  // Botón de aplicar configuración
    const btnStart = document.getElementById('btn-start'); // Botón de iniciar partida
    const selectSize = document.getElementById('select-size'); // Selector de tamaño del tablero
    const selectIA = document.getElementById('select-ia'); // Selector de nivel de IA
    const selectTurn = document.getElementById('select-turn'); // Selector de primer jugador
    const selectOpponent = document.getElementById('select-opponent'); // Selector de oponente

    // Referencias de Login / Logout
    const userDisplay = document.getElementById('user-display');
    const btnAuth = document.getElementById('btn-auth');
    const loginModal = document.getElementById('login-modal');
    const loginForm = document.getElementById('login-form');
    const inputNick = document.getElementById('input-nick');
    const inputPassword = document.getElementById('input-password');
    const btnCancelLogin = document.getElementById('btn-cancel-login');
    const loginError = document.getElementById('login-error');

    const logoutModal = document.getElementById('logout-modal');
    const btnConfirmLogout = document.getElementById('btn-confirm-logout');
    const btnCancelLogout = document.getElementById('btn-cancel-logout');
 
    //Guarda el usuario actual en sesion para mantenerse durante recargas de página, pero no si se cierra la pestaña
    let currentUser = sessionStorage.getItem('alquerque_nick');
    let currentPassword = sessionStorage.getItem('alquerque_password');
    if (currentUser && currentPassword) {
        userDisplay.innerText = `User: ${currentUser}`;
        btnAuth.innerText = 'Log out';
        btnAuth.classList.add('btn-danger');
    }

    const modalGameOver = document.getElementById('game-over-modal'); // Modal de fin de partida
    // Botón de reinicio de partida dentro del modal
    document.getElementById('btn-restart-game').onclick = () => {
        modalGameOver.close(); // Cierra el modal de fin de partida
        Start(); // Reinicia la partida
    };

    // Botón de cierre del modal de fin de partida
    document.getElementById('btn-close-modal').onclick = () => {
        modalGameOver.close();
    };
    
    // Activar/desactivar selectores según si se juega contra la IA o contra otro jugador
    function updateConfigControls() {
        const isOnline = selectOpponent.value === 'player';
        selectIA.disabled = isOnline;
        selectTurn.disabled = isOnline;
        selectSize.disabled = isOnline;
        document.getElementById('btn-pass').disabled = isOnline; //en modo online no existe saltar turno
        if (isOnline) {
            selectSize.value = '5'; // el servidor trabaja siempre con tablero 5x5
        }
    }

    selectOpponent.addEventListener('change', updateConfigControls);

    function clearLoginError() {
        if (!loginError) return;
        loginError.innerText = '';
        loginError.hidden = true;
    }

    // Ocultar el aviso rojo al volver a escribir
    inputNick.addEventListener('input', clearLoginError);
    inputPassword.addEventListener('input', clearLoginError);

    btnAuth.addEventListener('click', () => {
        if (!currentUser) {
            clearLoginError();
            loginModal.showModal();
        } else {
            logoutModal.showModal();
        }
    });

    // Enviar formulario de Login
    loginForm.addEventListener('submit', async (e) => {
        e.preventDefault();
        clearLoginError();

        const nick = inputNick.value.trim();
        const password = inputPassword.value;

        // Advertencia si se dejan los campos vacíos
        if (!nick || !password) {
            const msg = 'Please input a username and password.';
            if (loginError) {
                loginError.innerText = msg;
                loginError.hidden = false;
            }
            document.querySelector('#mensajes p').innerText = msg;
            return;
        }

        // Se usa register tanto como registro como login
        try {
            await api.register(nick, password);

        } catch (err) {
            const errorText = err.message.includes('different password')
                ? 'Incorrect password for this username.'
                : `Login error: ${err.message}`;

            if (loginError) {
                loginError.innerText = errorText;
                loginError.hidden = false;
            }
            inputPassword.value = '';
            inputPassword.focus();
            document.querySelector('#mensajes p').innerText = errorText;
            return;
        }

        //Se guardan las credenciales en sesión y se pasa a la vista 'conectado'
        currentUser = nick;
        currentPassword = password;
        sessionStorage.setItem('alquerque_nick', nick);
        sessionStorage.setItem('alquerque_password', password);
        userDisplay.innerText = `User: ${nick}`;
        btnAuth.innerText = 'Log out';
        btnAuth.classList.add('btn-danger');

        loginForm.reset();
        clearLoginError();
        loginModal.close();
        document.querySelector('#mensajes p').innerText = `Welcome, ${nick}!`; //Muestra un mensaje de bienvenida con el nick
    });

    btnCancelLogin.addEventListener('click', () => {
        loginForm.reset();
        clearLoginError();
        loginModal.close();
    });

    // Confirmar cierre de sesión
    btnConfirmLogout.addEventListener('click', async () => {
        const wasOnline = partida.mode === 'player';

        //si había una partida o búsqueda online en curso, abandonarla y cerrar la conexión
        if (wasOnline && partida.onlineGameId) {
            if (partida.waitingOpponent && !partida.cancelRecorded) {
                partida.recordCancelledSearch(GROUP, currentUser);
                partida.cancelRecorded = true;
            }
            try {
                await api.leave(currentUser, currentPassword, partida.onlineGameId);
            } catch (err) {
                console.warn('Error al salir de la partida en logout:', err);
            }
            api.closeUpdateStream();
            partida.onlineGameId = null;
            partida.waitingOpponent = false;
        }

        //borrar credenciales guardadas en la sesión
        currentUser = null;
        currentPassword = null;
        sessionStorage.removeItem('alquerque_nick');
        sessionStorage.removeItem('alquerque_password');

        //volver a mostrar estado de invitado
        userDisplay.innerText = 'User: Guest';
        btnAuth.innerText = 'Log in';
        btnAuth.classList.remove('btn-danger');
        logoutModal.close();

        //si estaba en modo online, volver al modo contra la IA para dejar un tablero válido
        if (wasOnline) {
            selectOpponent.value = 'computer';
            updateConfigControls();
            Start();
        }
        document.querySelector('#mensajes p').innerText = 'You are logged out.';
    });

    btnCancelLogout.addEventListener('click', () => {
        logoutModal.close();
    });

    // Paneles
    const dialogInstructions = document.getElementById('Instructions'); //dialog de instrucciones
    document.getElementById('btn-instructions').onclick = () => dialogInstructions.showModal(); // Botón de abrir instrucciones
    document.getElementById('close-instructions').onclick = () => dialogInstructions.close(); // Botón de cerrar instrucciones

    const dialogRatings = document.getElementById('ratings'); //dialog de puntuaciones
    const onlineRankingsStatus = document.getElementById('online-rankings-status');
    const onlineRankingsTable = document.getElementById('online-rankings-table');
    const onlineRankingsBody = document.getElementById('online-rankings-body');

    //consulta al servidor el top 10 del grupo y rellena la tabla online en el DOM
    async function loadOnlineRanking() {
        onlineRankingsBody.innerHTML = ''; //vaciar filas anteriores
        onlineRankingsStatus.style.display = 'block';
        onlineRankingsStatus.innerText = 'Loading online rankings...';
        onlineRankingsTable.style.display = 'none';

        try {
            const data = await api.ranking(GROUP);
            const rawList = Array.isArray(data.ranking) ? data.ranking : [];

            //descontar búsquedas canceladas solo si se usara el servidor antiguo de la fase 2 (nuestro servidor en :8105 ya no las cuenta)
            const isOwnNodeServer = api.baseUrl.includes(':8105');
            const list = rawList
                .map(entry => {
                    const cancelled = isOwnNodeServer ? 0 : partida.getCancelledSearches(GROUP, entry.nick);
                    const adjustedGames = Math.max(entry.victories, entry.games - cancelled);
                    return {
                        nick: entry.nick,
                        games: adjustedGames,
                        victories: entry.victories
                    };
                })
                .filter(entry => entry.games > 0);

            if (list.length === 0) {
                onlineRankingsStatus.innerText = 'No online matches recorded for this group yet.';
                return;
            }

            //crear una fila por cada jugador recibido (máximo 10, ya vienen ordenados por victorias)
            list.forEach((entry, index) => {
                const row = document.createElement('tr');
                if (currentUser && entry.nick === currentUser) {
                    row.classList.add('current-user-row'); //resaltar nuestra fila si estamos en el top 10
                }

                const posCell = document.createElement('td');
                posCell.innerText = index + 1;

                const nickCell = document.createElement('td');
                nickCell.innerText = entry.nick;

                const gamesCell = document.createElement('td');
                gamesCell.innerText = entry.games;

                const victoriesCell = document.createElement('td');
                victoriesCell.innerText = entry.victories;

                row.appendChild(posCell);
                row.appendChild(nickCell);
                row.appendChild(gamesCell);
                row.appendChild(victoriesCell);
                onlineRankingsBody.appendChild(row);
            });

            onlineRankingsStatus.style.display = 'none';
            onlineRankingsTable.style.display = 'table';
        } catch (err) {
            onlineRankingsStatus.innerText = `Could not load online rankings: ${err.message}`;
        }
    }

    document.getElementById('btn-ratings').onclick = () => {
        dialogRatings.showModal(); //abrir panel de clasificaciones
        loadOnlineRanking(); //actualizar ranking del servidor cada vez que se abre
    };
    document.getElementById('close-rankings').onclick = () => dialogRatings.close(); // Botón de cerrar puntuaciones

    // 3. Controles de la partida (Botones in-game)
    const btnDraw = document.getElementById('btn-draw'); // Botón de proponer empate
    const btnPass = document.getElementById('btn-pass'); // Botón de pasar turno
    const btnGiveUp = document.getElementById('btn-giveup'); // Botón de rendirse

    btnDraw.onclick = () => partida.proposeDraw(); // Llama al método de proponer empate en la partida
    btnPass.onclick = () => partida.skipTurn(); // Llama al método de pasar turno en la partida
    btnGiveUp.onclick = () => {
        //evitar sumar derrota local contra la IA si el selector ya está puesto en modo online sin partida activa
        if (selectOpponent.value === 'player' && partida.mode !== 'player') {
            return;
        }
        partida.giveUp();
    };

    // Aplicar ajustes sin entrar automáticamente a cola online hasta pulsar Start Game
    function ApplySettings() {
        updateConfigControls();
        if (selectOpponent.value === 'player') {
            partida.prepareOnlineBoard();
            return;
        }
        Start();
    }

    // 4. Arrancar partida según la configuración seleccionada
    function Start() {
        updateConfigControls();
        const opponent = selectOpponent.value; //determina si el oponente es la IA u otro jugador
        if (opponent === 'player') {
            //comprobar si el usuario ha iniciado sesión antes de buscar partida online
            if (!currentUser) {
                partida.prepareOnlineBoard();
                document.querySelector('#mensajes p').innerText =
                    'You must log in before playing online.';
                return;
            }
            partida.StartOnline(api, GROUP, currentUser, currentPassword);
            return;
        }

        let size = parseInt(selectSize.value); // Convertir el valor del selector de tamaño a número entero
        let level = selectIA.value; // Nivel de dificultad de la IA
        let firstPlayer = selectTurn.value === 'red' ? 1 : 2; // Determinar el primer jugador (1 = rojo, 2 = azul)
        partida.Start(size, level, firstPlayer); // Iniciar la partida (Game) con los parámetros seleccionados
    }

    btnApply.onclick = ApplySettings; // Aplica la configuración (en online no lanza búsqueda hasta pulsar Start Game)
    btnStart.onclick = Start; // Inicia la partida con la configuración actual

    // Al cargar la página iniciamos siempre en modo local para dibujar el tablero sin entrar solos a cola online
    selectOpponent.value = 'computer';
    updateConfigControls();
    Start();
});