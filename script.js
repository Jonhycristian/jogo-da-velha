// Configurações e Estado Global
const socket = io(`http://${window.location.hostname}:3000`, { 
    autoConnect: false,
    transports: ['websocket', 'polling']
});

socket.on('connect', () => {
    console.log("Conectado ao servidor!");
});

socket.on('connect_error', (err) => {
    console.error("Erro de conexão:", err.message);
    alert("Erro ao conectar ao servidor: " + err.message);
});

let currentMode = 'classic';
let isOnline = false;
let gameRoom = null;
let mySymbol = 'X';
let myTurn = false;
let board = Array(9).fill(null);
let playerPieces = []; // Usado para o modo infinito local

// Elementos da UI
const screens = {
    lobby: document.getElementById('lobby'),
    matchmaking: document.getElementById('matchmaking'),
    game: document.getElementById('game-screen'),
    modal: document.getElementById('result-modal')
};

const cells = document.querySelectorAll('.cell');
const statusText = document.getElementById('game-status');

// --- Gerenciamento de Telas ---
function showScreen(screenId) {
    Object.values(screens).forEach(s => s.classList.add('hidden'));
    screens[screenId].classList.remove('hidden');
    screens[screenId].classList.add('active');
}

// --- Eventos de Botões ---
document.querySelectorAll('.mode-card').forEach(card => {
    card.addEventListener('click', () => {
        document.querySelectorAll('.mode-card').forEach(c => c.classList.remove('active'));
        card.classList.add('active');
        currentMode = card.dataset.mode;
    });
});

document.getElementById('play-online-btn').addEventListener('click', () => {
    const username = document.getElementById('username-input').value || 'Jogador';
    isOnline = true;
    
    // Conectar socket com auth simulada (para dev)
    socket.auth = { token: null }; // O servidor gera um temp_id se for null
    socket.connect();
    
    showScreen('matchmaking');
    startMatchmakingTimer();
    
    socket.emit('joinQueue', { mode: currentMode, username });
});

document.getElementById('play-ai-btn').addEventListener('click', () => {
    isOnline = false;
    initLocalGame();
    showScreen('game');
});

document.getElementById('cancel-queue-btn').addEventListener('click', () => {
    socket.disconnect();
    showScreen('lobby');
});

// --- Lógica de Jogo Local (IA Fallback) ---
function initLocalGame() {
    board = Array(9).fill(null);
    playerPieces = [];
    mySymbol = 'X';
    myTurn = true;
    renderBoard();
    statusText.innerText = "Sua Vez!";
}

function handleLocalClick(index) {
    if (!myTurn || board[index] !== null) return;

    applyMove(index, mySymbol);
    
    if (checkLocalWinner()) return;

    myTurn = false;
    statusText.innerText = "IA pensando...";
    
    setTimeout(() => {
        const bestMove = getBestMove();
        applyMove(bestMove, 'O');
        checkLocalWinner();
        myTurn = true;
        statusText.innerText = "Sua Vez!";
    }, 6000);
}

function applyMove(index, symbol) {
    if (currentMode === 'infinite') {
        // Lógica Infinita: se já tem 3 peças, remove a mais antiga
        const pieces = playerPieces.filter(p => p.symbol === symbol);
        if (pieces.length === 3) {
            const oldest = pieces.shift();
            board[oldest.index] = null;
            playerPieces = playerPieces.filter(p => p !== oldest);
        }
        playerPieces.push({ index, symbol });
    }
    board[index] = symbol;
    renderBoard();
}

// MiniMax Simplificado para IA
function getBestMove() {
    const available = board.map((v, i) => v === null ? i : null).filter(v => v !== null);
    // Para simplificar: pega o primeiro disponível ou centro
    if (available.includes(4)) return 4;
    return available[Math.floor(Math.random() * available.length)];
}

function checkLocalWinner() {
    const winConditions = [
        [0,1,2], [3,4,5], [6,7,8], [0,3,6], [1,4,7], [2,5,8], [0,4,8], [2,4,6]
    ];

    for (let condition of winConditions) {
        const [a, b, c] = condition;
        if (board[a] && board[a] === board[b] && board[a] === board[c]) {
            showResult(board[a] === 'X' ? 'Vitória!' : 'Derrota!');
            return true;
        }
    }
    if (!board.includes(null)) {
        showResult('Empate!');
        return true;
    }
    return false;
}

// --- Lógica de Sockets ---
socket.on('gameStart', (room) => {
    gameRoom = room;
    board = room.board;
    mySymbol = room.players[socket.id].symbol;
    myTurn = room.turn === socket.id;
    
    showScreen('game');
    renderBoard();
    updateGameStatus();
});

socket.on('boardUpdate', (data) => {
    board = data.board;
    myTurn = data.turn === socket.id;
    renderBoard();
    updateGameStatus();
});

socket.on('gameOver', (result) => {
    if (result.winner === 'draw') showResult('Empate!');
    else showResult(result.winner === mySymbol ? 'Vitória!' : 'Derrota!');
});

socket.on('queueTimeout', () => {
    alert("Nenhum oponente encontrado. Iniciando modo IA.");
    isOnline = false;
    initLocalGame();
    showScreen('game');
});

// --- UI Helpers ---
function renderBoard() {
    cells.forEach((cell, i) => {
        cell.innerText = board[i] || '';
        cell.dataset.symbol = board[i];
    });
}

function updateGameStatus() {
    statusText.innerText = myTurn ? "Sua Vez!" : "Vez do Oponente...";
    document.querySelector('.player-tag.p1').classList.toggle('active', myTurn);
    document.querySelector('.player-tag.p2').classList.toggle('active', !myTurn);
}

function showResult(title) {
    document.getElementById('result-title').innerText = title;
    screens.modal.classList.remove('hidden');
}

cells.forEach(cell => {
    cell.addEventListener('click', () => {
        const index = parseInt(cell.dataset.index);
        if (isOnline) {
            if (myTurn && board[index] === null) {
                socket.emit('makeMove', { roomId: gameRoom.id, position: index });
            }
        } else {
            handleLocalClick(index);
        }
    });
});

document.getElementById('back-lobby-btn').addEventListener('click', () => {
    screens.modal.classList.add('hidden');
    showScreen('lobby');
});

function startMatchmakingTimer() {
    let seconds = 0;
    const timerEl = document.getElementById('matchmaking-timer');
    const interval = setInterval(() => {
        if (screens.matchmaking.classList.contains('hidden')) {
            clearInterval(interval);
            return;
        }
        seconds++;
        const m = Math.floor(seconds / 60).toString().padStart(2, '0');
        const s = (seconds % 60).toString().padStart(2, '0');
        timerEl.innerText = `${m}:${s}`;
    }, 1000);
}
