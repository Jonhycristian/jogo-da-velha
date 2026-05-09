import express from 'express';
import http from 'http';
import { Server } from 'socket.io';
import cors from 'cors';
import jwt from 'jsonwebtoken';
import pkg from '@prisma/client';
const { PrismaClient } = pkg;
import dotenv from 'dotenv';

import { GameEngine } from './gameLogic.js';

dotenv.config();

const prisma = new PrismaClient();
const app = express();
const server = http.createServer(app);
const io = new Server(server, {
    cors: {
        origin: true, // Permite qualquer origem dinamicamente
        methods: ["GET", "POST"],
        credentials: true
    }
});

app.use(cors());
app.use(express.json());

// Armazenamento em memória
const matchmakingQueue = [];
const activeRooms = new Map();
const queueTimeouts = new Map();

// Middleware de Autenticação Socket.io
io.use((socket, next) => {
    const token = socket.handshake.auth.token;
    // Se não houver token, permitimos a conexão mas marcamos como não autenticado
    // Para simplificar o desenvolvimento inicial, vamos gerar um ID temporário se não houver JWT
    if (!token) {
        socket.user = { id: `temp_${socket.id}`, username: `Guest_${socket.id.substring(0,4)}` };
        return next();
    }

    try {
        const decoded = jwt.verify(token, process.env.JWT_SECRET || 'tic_tac_toe_secret_2026');
        socket.user = decoded;
        next();
    } catch (err) {
        next(new Error("Token inválido"));
    }
});

io.on('connection', (socket) => {
    console.log(`Usuário conectado: ${socket.user.username} (${socket.id})`);

    socket.on('joinQueue', (data) => {
        const mode = data?.mode || 'classic';
        if (!matchmakingQueue.find(p => p.socket === socket)) {
            matchmakingQueue.push({ socket, mode });
            console.log(`${socket.user.username} entrou na fila para o modo ${mode}.`);
            
            // Timeout de 20 segundos
            const timeout = setTimeout(() => {
                const index = matchmakingQueue.findIndex(p => p.socket === socket);
                if (index > -1) {
                    matchmakingQueue.splice(index, 1);
                    socket.emit('queueTimeout', { message: "Tempo esgotado. Iniciando modo IA local." });
                    console.log(`Timeout para ${socket.user.username}`);
                }
            }, 20000);
            
            queueTimeouts.set(socket.id, timeout);

            // Tentar formar partida
            const opponents = matchmakingQueue.filter(p => p.socket !== socket && p.mode === mode);
            if (opponents.length >= 1) {
                const opponent = opponents[0];
                
                // Remover ambos da fila
                const idx1 = matchmakingQueue.findIndex(p => p.socket === socket);
                matchmakingQueue.splice(idx1, 1);
                const idx2 = matchmakingQueue.findIndex(p => p.socket === opponent.socket);
                matchmakingQueue.splice(idx2, 1);

                // Limpar timeouts
                clearTimeout(queueTimeouts.get(socket.id));
                clearTimeout(queueTimeouts.get(opponent.socket.id));
                
                createRoom(socket, opponent.socket, mode);
            }
        }
    });

    socket.on('makeMove', (data) => {
        const { roomId, position } = data;
        const room = activeRooms.get(roomId);
        
        if (!room) return;
        
        const result = GameEngine.handleMove(room, socket.id, position);
        
        if (result.error) {
            socket.emit('moveError', { message: result.error });
            return;
        }

        io.to(roomId).emit('boardUpdate', {
            board: result.board,
            turn: result.turn,
            lastMove: { player: socket.id, position }
        });

        if (result.result) {
            io.to(roomId).emit('gameOver', result.result);
            saveMatchResult(room, result.result);
            activeRooms.delete(roomId);
        }
    });

    socket.on('disconnect', () => {
        const index = matchmakingQueue.findIndex(p => p.socket === socket);
        if (index > -1) matchmakingQueue.splice(index, 1);
        
        if (queueTimeouts.has(socket.id)) {
            clearTimeout(queueTimeouts.get(socket.id));
            queueTimeouts.delete(socket.id);
        }
        console.log(`Usuário desconectado: ${socket.id}`);
    });
});

async function saveMatchResult(room, result) {
    // Apenas se não forem convidados (IDs começam com temp_)
    const players = Object.values(room.players);
    const pX = players.find(p => p.symbol === 'X');
    const pO = players.find(p => p.symbol === 'O');

    if (pX.id.startsWith('temp_') || pO.id.startsWith('temp_')) return;

    try {
        await prisma.match.create({
            data: {
                playerXId: pX.id,
                playerOId: pO.id,
                winnerId: result.winner === 'draw' ? null : (result.winner === 'X' ? pX.id : pO.id),
                resultType: result.winner === 'draw' ? 'draw' : 'win',
                gameMode: room.mode
            }
        });
        console.log("Resultado salvo no banco de dados.");
    } catch (err) {
        console.error("Erro ao salvar resultado:", err);
    }
}

function createRoom(p1, p2) {
    const roomId = `room_${Date.now()}`;
    p1.join(roomId);
    p2.join(roomId);

    const roomData = {
        id: roomId,
        players: {
            [p1.id]: { id: p1.user.id, username: p1.user.username, symbol: 'X' },
            [p2.id]: { id: p2.user.id, username: p2.user.username, symbol: 'O' }
        },
        board: Array(9).fill(null),
        turn: p1.id,
        mode: 'classic'
    };

    activeRooms.set(roomId, roomData);
    io.to(roomId).emit('gameStart', roomData);
}

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => {
    console.log(`Servidor rodando na porta ${PORT}`);
});
