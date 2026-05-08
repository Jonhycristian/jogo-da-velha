export class GameEngine {
    static checkWinner(board) {
        const lines = [
            [0, 1, 2], [3, 4, 5], [6, 7, 8], // Horizontais
            [0, 3, 6], [1, 4, 7], [2, 5, 8], // Verticais
            [0, 4, 8], [2, 4, 6]             // Diagonais
        ];

        for (let line of lines) {
            const [a, b, c] = line;
            if (board[a] && board[a] === board[b] && board[a] === board[c]) {
                return { winner: board[a], line };
            }
        }

        if (!board.includes(null)) return { winner: 'draw' };
        return null;
    }

    static handleMove(room, socketId, position) {
        if (room.turn !== socketId) return { error: "Não é seu turno" };
        if (room.board[position] !== null) return { error: "Posição já ocupada" };

        const player = room.players[socketId];
        
        if (room.mode === 'infinite') {
            // Lógica do Modo Infinito (3 peças)
            if (!room.playerPieces) room.playerPieces = { [socketId]: [] };
            if (!room.playerPieces[socketId]) room.playerPieces[socketId] = [];

            const pieces = room.playerPieces[socketId];
            
            if (pieces.length === 3) {
                const oldestPiece = pieces.shift();
                room.board[oldestPiece] = null;
            }
            
            room.board[position] = player.symbol;
            pieces.push(position);
        } else {
            // Modo Clássico
            room.board[position] = player.symbol;
        }

        const result = this.checkWinner(room.board);
        
        // Trocar turno
        const playerIds = Object.keys(room.players);
        room.turn = playerIds.find(id => id !== socketId);

        return { success: true, board: room.board, turn: room.turn, result };
    }
}
