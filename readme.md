# Alquerque Web

**Alquerque Web** (`THINK · MOVE · WIN.`) is a full-stack Single-Page Application (SPA) implementation of the classic strategy board game Alquerque. It supports local single-player matches against a configurable AI as well as real-time distributed multiplayer powered by a custom Node.js server.

Built entirely with **Vanilla HTML5, CSS3, Object-Oriented JavaScript, and native Node.js modules** (`http`, `fs`, `path`, `crypto`), the project runs without external frameworks or third-party dependencies.

* **Institution:** Faculdade de Ciências da Universidade do Porto
* **Course:** Web Technologies (*Tecnologías Web*) — Group 5
* **Production Server:** `http://twserver.alunos.dcc.fc.up.pt:8105`

---

## Key Features

* **Complete Alquerque Ruleset:** Supports orthogonal and diagonal movement along connected board lines (diagonals enabled where `row + col` is even), forward-only non-capturing moves (horizontal-only on the back row), backward and chained multi-jump captures without revisiting squares, and automatic endgame detection when a player has no pieces or valid moves left.
* **Huffing Rule (*Regla del Soplo*):** Enforces mandatory captures by flagging pieces that ignore an available jump—or stop a multi-capture sequence early—allowing the opponent to remove ("huff") an offending piece at the start of their turn before making their own move.
* **Local AI Mode (`3x3` & `5x5`):** Configurable board sizes (`3x3` and `5x5`), starting color selection, and two AI difficulty levels:
  * *Easy:* Random selection among all valid moves and captures.
  * *Difficult:* Prioritizes huffing opponent pieces and executing multi-jump captures.
* **Real-Time Distributed Multiplayer (`5x5`):** Pairs online players via a group matchmaking queue and synchronizes board state, multi-captures, mutual draw proposals (`Propose a draw` / `Accept draw`), forfeits (`Give up`), and 2-minute inactivity timeouts using **Server-Sent Events (SSE)**.
* **HTML5 `<canvas>` 2D Animations:** Uses a transparent `<canvas>` overlay (`pointer-events: none`) driven by `requestAnimationFrame` at 60 fps with a cubic ease-out curve to animate smooth piece movements and captured/huffed piece fade-outs in both local and online modes.
* **Client & Server Persistence:**
  * `localStorage` (`alquerque_local_stats`) preserves local AI win/loss records across browser restarts.
  * `sessionStorage` maintains active login credentials across page reloads within the current tab.
  * Node.js `fs` persists registered users (`users.json`) and Top 10 group leaderboards (`ranking.json`) on disk.
* **Security & Static File Protection:** Hashes passwords with **SHA-256**, generates unique match IDs using **MD5** seeded with timestamps (`Date.now()`), prevents XSS in ranking tables via `createElement`/`innerText`, and blocks public HTTP access to backend source files and JSON storage.
* **Standards-Compliant Responsive UI:** Two-column CSS Grid layout with responsive media queries (`max-width: 900px`), pure CSS vector logo, and native HTML5 `<dialog>` modals validated with zero W3C HTML5 and CSS3 errors.

---

## Project Structure

```text
.
├── index.html        # Single-page semantic HTML5 layout and <dialog> modals
├── estilo.css        # Responsive CSS Grid layout, board/piece styles, and animations
├── main.js           # UI initialization, session handling, settings, and ranking modal
├── Game.js           # Match controller (turn flow, local/online modes, SSE updates)
├── Board.js          # Board matrix, dynamic DOM + SVG generator, rules, and <canvas> loop
├── IA.js             # Local AI opponent (Easy & Difficult strategies, chained captures)
├── ServerAPI.js      # HTTP fetch (POST JSON) and EventSource (GET /update SSE) client
├── index.js          # Node.js HTTP entry point (port 8105), validation, CORS, static files
├── gameManager.js    # Matchmaking queues, server-side Alquerque arbiter, SSE, 2-min timer
├── storage.js        # JSON file persistence (fs), SHA-256 password hashing, MD5 game IDs
├── users.json        # Auto-generated user credentials store (SHA-256 hashes)
└── ranking.json      # Auto-generated online match statistics per group
```

---

## HTTP & Real-Time SSE API

All `POST` requests exchange JSON payloads (`Content-Type: application/json`), while real-time match updates stream over `GET /update` via Server-Sent Events (`text/event-stream`).

| Method & Endpoint | Payload / Query Parameters | Description | Status Codes |
| :--- | :--- | :--- | :--- |
| `POST /register` | `{ nick, password }` | Registers a new player or verifies an existing player's password. | `200`, `400`, `401` |
| `POST /ranking` | `{ group }` | Returns the Top 10 leaderboard for the group sorted by victories. | `200`, `400` |
| `POST /join` | `{ group, nick, password }` | Joins or creates a waiting room for the group and returns `{ game }`. | `200`, `400`, `401` |
| `GET /update` | `?nick=<nick>&game=<id>` | Opens an SSE stream pushing `pieces`, `players`, `turn`, `selected`, `acceptedDraw`, and `winner`. | `200`, `400` |
| `POST /notify` | `{ nick, password, game, position: { row, column } }` | Validates and executes huffs, selections, moves, and multi-captures on the server. | `200`, `400`, `401` |
| `POST /draw` | `{ nick, password, game }` | Proposes or accepts a mutual draw at any point during an active match. | `200`, `400`, `401` |
| `POST /leave` | `{ nick, password, game }` | Cancels matchmaking while waiting or forfeits an active match. | `200`, `400`, `401` |

---

## Getting Started

### Prerequisites
* **Node.js** (v16+ recommended). No `npm install` is required as only built-in Node.js modules are used.

### Run Locally
1. Clone the repository and navigate to the project folder:
   ```bash
   git clone git@github.com:rsg0905/ProyectoTW.git
   cd ProyectoTW
   ```
2. Start the Node.js server:
   ```bash
   node index.js
   ```
3. Open `http://localhost:8105` in your browser:
   * **Single-Player (vs. AI):** Choose board size (`3x3` or `5x5`), starting player, and AI level, then click **Start Game**.
   * **Online Multiplayer:** Open `http://localhost:8105` in two browser windows (e.g., normal + incognito), log in with two different accounts, select **Play against: Another player**, and click **Start Game** in both windows.

---

## Remote Deployment (`twserver-be`)

To deploy the server on the faculty backend (`twserver-be`) through the SSH jump host and keep it running on port `8105`:

```bash
scp -J <user>@ssh.alunos.dcc.fc.up.pt index.html estilo.css index.js storage.js gameManager.js ServerAPI.js Board.js IA.js Game.js main.js <user>@twserver-be:proyectoTW
ssh -J <user>@ssh.alunos.dcc.fc.up.pt <user>@twserver-be
cd proyectoTW
nohup node index.js > server.log 2>&1 &
```
