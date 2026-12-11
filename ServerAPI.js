/**Clase que se encarga de la comunicación con el servidor del juego para el modo online (peticiones POST y eventos SSE).
 */

class ServerAPI {
    constructor(baseUrl) {
        if (!baseUrl) {
            const loc = typeof window !== 'undefined' ? window.location : null;
            if (loc && loc.port === '8105') {
                // Funciona tanto en http://localhost:8105 como en http://twserver.alunos.dcc.fc.up.pt:8105
                baseUrl = loc.origin;
            } else {
                // Cualquier apertura externa del .zip apunta al servidor desplegado
                baseUrl = 'http://twserver.alunos.dcc.fc.up.pt:8105';
            }

            /**if (loc && loc.port === '8105') {
                baseUrl = loc.origin;
            } else if (loc && (loc.hostname === 'localhost' || loc.hostname === '127.0.0.1')) {
                baseUrl = 'http://localhost:8105';
            } else {
                baseUrl = 'http://twserver.alunos.dcc.fc.up.pt:8105';
            } */
        }
        this.baseUrl = baseUrl; //dirección base del servidor
        this.eventSource = null; //referencia a la conexión de actualizaciones en tiempo real
    }

    //función auxiliar para enviar peticiones POST en formato JSON
    async post(endpoint, payload) {
        const response = await fetch(`${this.baseUrl}/${endpoint}`, {
            method: 'POST',
            headers: {  
                'Content-Type': 'application/json'
            },
            body: JSON.stringify(payload)
        });

        //leer el cuerpo como texto primero por si llega vacío
        const text = await response.text();
        let data = {};
        if (text) {
            try {
                data = JSON.parse(text);
            } catch (e) {
                data = { error: text };
            }
        }

        //si el servidor devuelve un código de error o un mensaje de error, lanzamos excepción
        if (!response.ok) {
            throw new Error(data.error || `Server error (HTTP ${response.status})`);
        }

        if (data.error) {
            throw new Error(data.error);
        }

        return data;
    }

    //registro e inicio de sesión del jugador
    async register(nick, password) {
        return this.post('register', { nick, password });
    }

    //buscar o unirse a una partida del grupo indicado
    async join(group, nick, password) {
        return this.post('join', { group, nick, password });
    }

    //abandonar la búsqueda o rendirse durante la partida
    async leave(nick, password, game) {
        return this.post('leave', { nick, password, game });
    }

    //proponer o aceptar empate
    async draw(nick, password, game) {
        return this.post('draw', { nick, password, game });
    }

    //enviar al servidor la casilla pulsada {row, column}
    async notify(nick, password, game, position) {
        return this.post('notify', { nick, password, game, position });
    }

    //pedir la tabla de clasificación del grupo
    async ranking(group) {
        return this.post('ranking', { group });
    }

    //abrir conexión EventSource (GET) para ir recibiendo el estado de la partida
    openUpdateStream(nick, game, onMessage, onError) {
        //cerrar stream anterior si quedaba alguno abierto
        this.closeUpdateStream();

        const params = new URLSearchParams({ nick, game });
        const url = `${this.baseUrl}/update?${params.toString()}`;

        this.eventSource = new EventSource(url);

        this.eventSource.onmessage = (event) => {
            try {
                const data = JSON.parse(event.data);
                if (onMessage) onMessage(data);
            } catch (error) {
                console.error('Error parseando datos de update:', error);
            }
        };

        this.eventSource.onerror = (event) => {
            if (onError) onError(event);
        };
    }

    //cerrar la conexión EventSource al acabar la partida
    closeUpdateStream() {
        if (this.eventSource) {
            this.eventSource.close();
            this.eventSource = null;
        }
    }
}