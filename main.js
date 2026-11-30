/**Archivo de inicialización que arranca la aplicación. Se encarga de gestionar la configuración inicial y los eventos de la interfaz. */

document.addEventListener('DOMContentLoaded', () => {
    // 1. Instanciar la partida
    const partida = new Game();
    const api = new ServerAPI();
    const GROUP = '5';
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
    
    // Activar/desactivar opciones según el modo de juego
    selectOpponent.addEventListener('change', () => {
        const isOnline = selectOpponent.value === 'player';
        selectIA.disabled = isOnline;
        selectTurn.disabled = isOnline;
        selectSize.disabled = isOnline;
        document.getElementById('btn-pass').disabled = isOnline;  //necesario para evitar confusiones con skip turn
        if (isOnline) {
            selectSize.value = '5'; // El servidor usa tablero 5x5
        }
    });

    btnAuth.addEventListener('click', () => {
        if (!currentUser) {
            loginModal.showModal();
        } else {
            logoutModal.showModal();
        }
    });

    // Enviar formulario de Login
    loginForm.addEventListener('submit', async (e) => {
        e.preventDefault();
        const nick = inputNick.value.trim();
        const password = inputPassword.value;
        //Advertencia si se dejan los campos vacíos
        if (!nick || !password) {
            document.querySelector('#mensajes p').innerText =
            'Please imput a username and password';
            return;
        }

        // Se usa register tanto como registro como login
        try {
            await api.register(nick, password);

        } catch (err){
            document.querySelector('#mensajes p').innerText =
            `Login error: ${err.message}`;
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
        loginModal.close();
        document.querySelector('#mensajes p').innerText = `Welcome, ${nick}!`; //Muestra un mensaje de bienvenida con el nick
    });

    btnCancelLogin.addEventListener('click', () => {
        loginForm.reset();
        loginModal.close();
    });

    // Confirmar Logout
    btnConfirmLogout.addEventListener('click', async () => {
        // 1. Si una hay partida/espera online, primero se llama a leave y se cierra SSE
        if (partida.mode === 'player' && partida.onlineGameId) {
            try {
                await api.leave(currentUser, currentPassword, partida.onlineGameId);
            } catch (err) {
                console.warn('leave failed during logout:', err);
            }
            api.closeUpdateStream();
            partida.onlineGameId = null;
            partida.waitingOpponent = false;
            partida.mode = 'computer';
            partida.interactionMode = 'select_piece';
        }

        // 2. Limpiar credenciales
        currentUser = null;
        currentPassword = null;
        sessionStorage.removeItem('alquerque_nick');
        sessionStorage.removeItem('alquerque_password');

        // 3. Volver al formulario
        userDisplay.innerText = 'User: Guest';
        btnAuth.innerText = 'Log in';
        btnAuth.classList.remove('btn-danger');
        logoutModal.close();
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
    document.getElementById('btn-ratings').onclick = () => dialogRatings.showModal(); // Botón de abrir puntuaciones
    document.getElementById('close-rankings').onclick = () => dialogRatings.close(); // Botón de cerrar puntuaciones

    // 3. Controles de la partida (Botones in-game)
    const btnDraw = document.getElementById('btn-draw'); // Botón de proponer empate
    const btnPass = document.getElementById('btn-pass'); // Botón de pasar turno
    const btnGiveUp = document.getElementById('btn-giveup'); // Botón de rendirse

    btnDraw.onclick = () => partida.proposeDraw(); // Llama al método de proponer empate en la partida
    btnPass.onclick = () => partida.skipTurn(); // Llama al método de pasar turno en la partida
    btnGiveUp.onclick = () => partida.giveUp(); // Llama al método de rendirse en la partida

    // 3. Arrancar partida al pulsar los botones
    function Start() {
        const opponent = selectOpponent.value; //Determina si el oponente es la IA u otro jugador
            if (opponent === 'player') {
                //comprueba si el usuario está loggeado y manda un mensaje en caso contrario
                if (!currentUser) {
                    document.querySelector('#mensajes p').innerText =
                        'You must log in before playing online.';
                    return;
                }
                // StartOnline se encarga de leave+SSE previos internamente
                partida.StartOnline(api, GROUP, currentUser, currentPassword);
                return;
    }

        let size = parseInt(selectSize.value); // Convertir el valor del selector de tamaño a número entero
        let level = selectIA.value; // Nivel de dificultad de la IA
        let firstPlayer = selectTurn.value === 'red' ? 1 : 2; // Determinar el primer jugador (1 = rojo, 2 = azul)
        partida.Start(size, level, firstPlayer); // Iniciar la partida (Game) con los parámetros seleccionados
    }

    btnApply.onclick = Start; // Llama a la función Start al pulsar el botón de aplicar configuración
    btnStart.onclick = Start; // Llama a la función Start al pulsar el botón de iniciar partida

    // Arrancar una partida automática al entrar a la web
    Start();
});