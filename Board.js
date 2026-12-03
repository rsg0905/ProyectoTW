/**
Clase Board: Representa el tablero de juego y contiene la lógica para generar, dibujar y validar movimientos en el tablero.
Se encarga de gestionar la matriz interna del juego y de conocer las reglas de movimiento y captura de las fichas.
 */

class Board {
    //tamaño y referencia al contenedor HTML donde se dibuja el tablero
    constructor(size, containerHTML) {
        this.size = size;
        this.state = []; //estado del tablero, representado como una matriz bidimensional (array de arrays)
        this.containerHTML = containerHTML; 
        this.animations = []; //array para almacenar las animaciones de las fichas (para el canvas)
        this.animating = false; //indica si hay una animación en curso (para evitar que se solapen)
    }

    // GENERACIÓN DINÁMICA DEL TABLERO
    generateDashboard() {
        this.state = []; 
        const totalBoxes = this.size * this.size; // número total de casillas
        const centralPosition = Math.floor(totalBoxes / 2); //calcula la posición central del tablero (para dejarla vacía)
        let accountant = 0; // contador para recorrer todas las casillas del tablero

        //RECORRIDO DE FILAS Y COLUMNAS PARA CREAR LA MATRIZ DEL TABLERO.
        for(let row = 0; row < this.size; row++) {
            let actualRow = []; //array temporal para almacenar el estado de la fila actual 
            for(let col = 0; col < this.size; col++) {
                if(accountant < centralPosition) { //lo que este antes de la posición central se llena con fichas rojas
                    actualRow.push(1); // ficha roja

                } else if(accountant === centralPosition) { //la posición central se deja vacía
                    actualRow.push(0); // hueco vacío

                } else { //lo que este después de la posición central se llena con fichas azules
                    actualRow.push(2); // ficha azul
                }   
                accountant++; 
            }
            this.state.push(actualRow);  //añadimos la fila completa a la matriz del tablero
        }
    }

    //convierte la matriz recibida del servidor ("Red", "Blue", null) a los valores numéricos (1, 2, 0) del tablero
    setStateFromServer(pieces) {
        if(!Array.isArray(pieces) || pieces.length === 0) return;

        this.size = pieces.length;
        this.state = pieces.map(row => {
            return row.map(cell => {
                if(cell === 'Red') return 1; // ficha roja
                if(cell === 'Blue') return 2; // ficha azul
                return 0; // hueco vacío
            });
        });
    }


    //DIBUJAR EL TABLERO DE MANERA DINÁMICA: se encarga de crear o actualizar la estructura visual del tablero y las fichas.
    //reutiliza las casillas existentes si el tamaño no cambia para no perder clics cuando llegan eventos del servidor
    drawBoard(checkboxTicked, huffCandidates, serverSelected = []) {
        let grid = document.getElementById('tablero-grid'); // contenedor CSS de las casillas
        let svg = document.getElementById('tablero-lineas'); // SVG que dibuja las líneas del tablero
        const totalDimension = this.size * 60;
        const needsRebuild = !grid || grid.children.length !== this.size * this.size;

        if (needsRebuild) {
            if (grid) grid.remove();
            if (svg) svg.remove();

            // 1. Crear el contenedor CSS de las casillas adaptado al tamaño actual (60px por celda)
            grid = document.createElement('div');
            grid.id = 'tablero-grid';
            grid.style.gridTemplateColumns = `repeat(${this.size}, 60px)`;
            grid.style.gridTemplateRows = `repeat(${this.size}, 60px)`;

            // 2. Crear el SVG para dibujar las líneas que conectan las casillas
            svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
            svg.id = "tablero-lineas";

            function crearLinea(x1, y1, x2, y2) {
                const linea = document.createElementNS("http://www.w3.org/2000/svg", "line");
                linea.setAttribute("x1", x1);
                linea.setAttribute("y1", y1);
                linea.setAttribute("x2", x2);
                linea.setAttribute("y2", y2);
                linea.setAttribute("stroke", "#888");
                linea.setAttribute("stroke-width", "3");
                svg.appendChild(linea);
            }

            const offset = 30; // centro de la primera casilla
            const maxOffset = totalDimension - 30; // centro de la última casilla

            // Dibujar líneas horizontales y verticales
            for (let i = 0; i < this.size; i++) {
                let pos = offset + (i * 60);
                crearLinea(offset, pos, maxOffset, pos);
                crearLinea(pos, offset, pos, maxOffset);
            }

            // Dibujar líneas diagonales (solo desde nodos cuya suma fila+columna es par)
            for (let row = 0; row < this.size; row++) {
                for (let col = 0; col < this.size; col++) {
                    if ((row + col) % 2 === 0) {
                        let cx1 = offset + (col * 60);
                        let cy1 = offset + (row * 60);

                        if (row + 1 < this.size && col + 1 < this.size) {
                            crearLinea(cx1, cy1, offset + ((col + 1) * 60), offset + ((row + 1) * 60));
                        }
                        if (row + 1 < this.size && col - 1 >= 0) {
                            crearLinea(cx1, cy1, offset + ((col - 1) * 60), offset + ((row + 1) * 60));
                        }
                    }
                }
            }

            // Añadir el SVG y el Grid al DOM (el SVG queda detrás y el Grid encima por z-index)
            this.containerHTML.appendChild(svg);
            this.containerHTML.appendChild(grid);

            for (let i = 0; i < this.size * this.size; i++) {
                const box = document.createElement('div');
                box.classList.add('box');
                grid.appendChild(box);
            }
        }

        // Crear o actualizar el canvas de animaciones de fichas
        let canvas = document.getElementById('tablero-canvas');
        if (!canvas) {
            canvas = document.createElement('canvas');
            canvas.id = 'tablero-canvas';
            this.containerHTML.appendChild(canvas);
        }

        if (canvas.width !== totalDimension || canvas.height !== totalDimension) {
            canvas.width = totalDimension;
            canvas.height = totalDimension;
        }

        // 3. Actualizar el estado visual de cada casilla y sus fichas sin destruir los nodos .box
        for (let row = 0; row < this.size; row++) {
            for (let col = 0; col < this.size; col++) {
                const box = grid.children[row * this.size + col];
                box.className = 'box';
                box.style.backgroundColor = '';
                box.style.borderRadius = '';

                const value = this.state[row][col]; // 0 = vacía, 1 = ficha roja, 2 = ficha azul
                let piece = box.firstChild;

                if (value === 0) {
                    if (piece) box.innerHTML = '';
                } else {
                    const desiredClass = value === 1 ? 'red-piece' : 'blue-piece';
                    if (!piece) {
                        piece = document.createElement('div');
                        piece.className = desiredClass;
                        box.appendChild(piece);
                    } else if (!piece.classList.contains(desiredClass)) {
                        piece.className = desiredClass;
                    }

                    // si una pieza está viajando hacia esta casilla en el canvas, ocultamos la del DOM hasta que llegue
                    const isMovingHere = this.animations.some(a => a.type === 'move' && a.toR === row && a.toC === col);
                    piece.style.opacity = isMovingHere ? '0' : '1';
                }

                // resaltar piezas rivales que pueden ser sopladas
                if (huffCandidates && huffCandidates.some(p => p.row === row && p.col === col)) {
                    box.classList.add('huffable');
                }

                // resaltar las casillas implicadas en la jugada del modo online
                if (serverSelected && serverSelected.some(pos => pos.row === row && (pos.column === col || pos.col === col))) {
                    box.classList.add('server-selected');
                }

                // resaltar casilla seleccionada en modo local
                if (checkboxTicked && checkboxTicked.row === row && checkboxTicked.col === col) {
                    box.style.backgroundColor = 'rgba(255,255,0,0.5)';
                    box.style.borderRadius = '50%';
                }
            }
        }
    }

    conectedPieces(r1, c1, r2, c2){
        let dr = Math.abs(r1 - r2); //diferencia de filas entre las dos casillas
        let dc = Math.abs(c1 - c2); //diferencia de columnas entre las dos casillas
        if (dr > 1 || dc > 1) return false; // Tienen que ser casillas contiguas
        if (dr === 1 && dc === 1){ // Si es un movimiento diagonal, comprobamos que la suma de las coordenadas sea par
            return (r1 + c1) % 2 === 0; // Solo hay diagonal si la suma es par
        }
        return true; // Movimiento horizontal o vertical valido
    }

        
    validateNormalMovement(originRow, originCol, destRow, destCol, player){
        //comprobamos que las casillas de origen y destino estén conectadas (adyacentes)
        if((!this.conectedPieces(originRow, originCol, destRow, destCol))) {
            return false; 
        }
        //advanceR es la diferencia de filas entre la casilla destino y la casilla origen.
        let advanceR = destRow - originRow; //positivo si se mueve hacia abajo, negativo si se mueve hacia arriba
        if(player === 1){ //si es el jugador 1 (rojo), solo puede avanzar hacia abajo (hacia filas mayores)
            if(advanceR < 0) return false; // Rojas no retroceden
            //si la ficha roja está en la última fila, no puede avanzar más
            if(originRow === this.size - 1 && advanceR !== 0) return false;
        } else {
            //si es el jugador 2 (azul), solo puede avanzar hacia arriba (hacia filas menores)
            if(advanceR > 0) return false; // Azules no pueden avanzar hacia abajo
            //si la ficha azul está en la primera fila, no puede avanzar más
            if(originRow === 0 && advanceR !== 0) return false; 
        }
        return true; 
    }

    validateCapture(originRow, originCol, destRow, destCol, player){
        let dr = destRow - originRow; // Diferencia de filas totales del salto
        let dc = destCol - originCol; // Diferencia de columnas totales del salto

        // Comprobamos que el salto sea de 2 casillas en alguna dirección 
        if ((Math.abs(dr) !== 2 && dr !== 0) || (Math.abs(dc) !== 2 && dc !== 0)) return false; //si no es un salto de 2 casillas en alguna dirección, no es válido
        if (Math.abs(dr) === 2 && Math.abs(dc) === 1) return false; //si es un salto de 2 casillas en fila y 1 en columna, no es válido
        if (Math.abs(dr) === 1 && Math.abs(dc) === 2) return false;  //si es un salto de 1 casilla en fila y 2 en columna, no es válido

        let pasR = dr === 0 ? 0 : dr / 2; // fila intermedia
        let pasC = dc === 0 ? 0 : dc / 2; // columna intermedia

        if(!this.conectedPieces(originRow, originCol, originRow + pasR, originCol + pasC)) return false; 
        //conectedPieces(Fila origen, Columna origen, Fila intermedia, Columna intermedia) comprueba que la casilla intermedia esté conectada con la casilla de origen

        let rival = player === 1 ? 2 : 1; // Determinamos el jugador rival
        //comprobamos que la casilla intermedia contenga una ficha del jugador rival
        if(this.state[originRow + pasR][originCol + pasC] !== rival) return false;

        return true;
    }

    compulsoryCaptureExists(player){
        let jumps = [ [-2, 0], [2, 0], [0, -2], [0, 2], [-2, -2], [-2, 2], [2, -2], [2, 2] ]; 
        
        for(let r = 0; r < this.size; r++){
            for(let c = 0; c < this.size; c++){
                if(this.state[r][c] === player){
                    for(let s of jumps) {
                        let destR = r + s[0];
                        let destC = c + s[1];
                        if(destR >= 0 && destR < this.size && destC >= 0 && destC < this.size){
                            if(this.state[destR][destC] === 0 && this.validateCapture(r, c, destR, destC, player)){
                                return true; // Existe un salto obligatorio
                            }
                        }
                    }
                }
            }
        }
        return false;
    }


    // Devuelve la lista de TODAS las piezas del jugador que actualmente podrían capturar.
    getCapturingPieces(player) {
        let pieces = [];
        let jumps = [ [-2, 0], [2, 0], [0, -2], [0, 2], [-2, -2], [-2, 2], [2, -2], [2, 2] ];

        for (let r = 0; r < this.size; r++) {
            for (let c = 0; c < this.size; c++) {
                if (this.state[r][c] === player) {
                    for (let s of jumps) {
                        let destR = r + s[0];
                        let destC = c + s[1];

                        if (destR >= 0 && destR < this.size && destC >= 0 && destC < this.size) {
                            if (this.state[destR][destC] === 0 && this.validateCapture(r, c, destR, destC, player)) {
                                pieces.push({row: r, col: c});
                                break; 
                            }
                        }
                    }
                }
            }
        }

        return pieces;
    }

    //anima el desplazamiento suave de una ficha desde la casilla (fromR, fromC) hasta la casilla (toR, toC)
    animateMove(fromR, fromC, toR, toC, player, duration = 260) {
        this.animations.push({
            type: 'move', 
            fromR, fromC, toR, toC,
            player,
            startTime: performance.now(),
            duration
        });
        this.startAnimationLoop();
    }

    //anima el desvanecimiento de una ficha capturada o soplada en la casilla (row, col)
    animateRemoval(row, col, player, duration = 280) {
        this.animations.push({
            type: 'remove', 
            row, col,
            player,
            startTime: performance.now(),
            duration
        });
        this.startAnimationLoop();
    }

    //dibuja una ficha en el canvas con al mismo aspecto que el CSS
    drawCanvasPiece(ctx, x, y, player, scale = 1, alpha = 1) {
        if(scale <= 0 || alpha <= 0) return; //no dibujar 

        const radius = 20 * scale; //radio de la ficha, ajustado por el factor de escala
        ctx.save();
        ctx.globalAlpha = alpha;
        ctx.beginPath();
        ctx.arc(x, y, radius, 0, Math.PI * 2);

        const grad = ctx.createRadialGradient(x - radius * 0.3, y - radius * 0.3, radius * 0.1, x, y, radius);

        if(player === 1) { // ficha roja
            grad.addColorStop(0, '#ff8080');
            grad.addColorStop(1, '#cc0000'); 
        } else { // ficha azul
            grad.addColorStop(0, '#8080ff');
            grad.addColorStop(1, '#1d4ed8'); 
        }

        ctx.fillStyle = grad;
        ctx.shadowColor = 'rgba(0, 0, 0, 0.3)';
        ctx.shadowBlur = 4;
        ctx.shadowOffsetY = 2;
        ctx.fill();
        ctx.restore();
    }

    startAnimationLoop(){
        if(this.animating) return; //ya hay un bucle de animación en curso
        this.animating = true;
        
        const step = (now) => {
            const canvas = document.getElementById('tablero-canvas');
            if(!canvas) {
                this.animations = []; //limpiar animaciones pendientes si no hay canvas
                this.animating = false;
                return;
            }
            const ctx = canvas.getContext('2d');
            ctx.clearRect(0, 0, canvas.width, canvas.height); //limpiar el canvas

            const remaining = []; 
            const finishedMoves = []; //para almacenar las animaciones de movimiento que han terminado y actualizar el estado del tablero

            for(const anim of this.animations){
                const t = Math.min((now - anim.startTime) / anim.duration, 1); //progreso de la animación (0 a 1)
                //curva suave 
                const ease = 1 - Math.pow(1 - t, 3); //ease-out cubic

                if(anim.type === 'move'){
                    const startX = anim.fromC * 60 + 30; //posición inicial en pixeles (centro de la casilla)
                    const startY = anim.fromR * 60 + 30;
                    const endX = anim.toC * 60 + 30;
                    const endY = anim.toR * 60 + 30;
                    
                    const curX = startX + (endX - startX) * ease; //posición actual interpolada
                    const curY = startY + (endY - startY) * ease;
                    this.drawCanvasPiece(ctx, curX, curY, anim.player, 1, 1); //dibujar la ficha en el canvas
                } else if(anim.type === 'remove'){
                    const x = anim.col * 60 + 30; //posición de la ficha a eliminar
                    const y = anim.row * 60 + 30;
                    this.drawCanvasPiece(ctx, x, y, anim.player, 1 - ease, 1 - ease); //dibujar la ficha con opacidad decreciente
                }

                if(t < 1){
                    remaining.push(anim); //la animación sigue en curso
                } else if(anim.type === 'move'){
                    finishedMoves.push(anim); //la animación de movimiento ha terminado
                }
            }

            this.animations = remaining; //actualizamos la lista de animaciones pendientes

            //mostrar la ficha real del DOM al terminar 
            if(finishedMoves.length > 0){
                const grid = document.getElementById('tablero-grid');
                if(grid){
                    for(const m of finishedMoves){
                        const box = grid.children[m.toR * this.size + m.toC];
                        if(box && box.firstChild){
                            box.firstChild.style.opacity = '1'; //mostrar la ficha real del DOM
                        }
                    }
                }
            }

            if(this.animations.length > 0){
                requestAnimationFrame(step); //continuar el bucle de animación
            } else {
                ctx.clearRect(0, 0, canvas.width, canvas.height); //limpiar el canvas al terminar
                this.animating = false; //no hay más animaciones pendientes
            }
        };

        requestAnimationFrame(step); //iniciar el bucle de animación

    }

}