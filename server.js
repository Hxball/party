
const express = require("express");
const http = require("http");
const { Server } = require("socket.io");
const crypto = require("crypto");

const app = express();
const server = http.createServer(app);
const io = new Server(server);

const PORT = process.env.PORT || 3000;

app.use(express.static("public"));

app.get("/health", (_req, res) => {
  res.json({ ok: true });
});

const rooms = new Map();

const CHARACTERS = [
  "BOLT",
  "BUBBLE",
  "PEBBLE",
  "ZIPPY",
  "MOSS",
  "NOVA"
];

const MAX_PLAYERS = 6;
const BOARD_LENGTH = 24;
const MAX_ROUNDS = 10;

function makeCode() {
  return crypto.randomBytes(3).toString("hex").toUpperCase();
}

function publicRoom(room) {
  return {
    code: room.code,
    phase: room.phase,
    round: room.round,
    currentTurn: room.currentTurn,

    players: room.players.map(player => ({
      id: player.id,
      name: player.name,
      character: player.character,
      coins: player.coins,
      stars: player.stars,
      position: player.position
    })),

    spaces: room.spaces,
    mini: room.mini
      ? {
          endsAt: room.mini.endsAt,
          scores: room.mini.scores
        }
      : null,

    winner: room.winner || null,
    lastLanding: room.lastLanding || null
  };
}

function emitRoom(room) {
  io.to(room.code).emit("state", publicRoom(room));
}

function playerFor(room, id) {
  return room.players.find(player => player.id === id);
}

function currentPlayer(room) {
  return room.players[room.currentTurn];
}

function nextTurn(room) {
  if (room.players.length === 0) return;

  room.currentTurn++;

  if (room.currentTurn >= room.players.length) {
    room.currentTurn = 0;
    room.round++;
  }

  if (room.round > MAX_ROUNDS) {
    room.phase = "finished";

    const ranking = [...room.players].sort(
      (a, b) => b.stars - a.stars || b.coins - a.coins
    );

    room.winner = ranking[0]?.id || null;
  } else {
    room.phase = "turn";
  }

  emitRoom(room);
}

function startMini(room) {
  room.phase = "minigame";

  room.mini = {
    endsAt: Date.now() + 12000,
    scores: Object.fromEntries(
      room.players.map(player => [player.id, 0])
    )
  };

  emitRoom(room);

  setTimeout(() => {
    if (room.phase !== "minigame") return;

    const winnerId = Object.entries(room.mini.scores)
      .sort((a, b) => b[1] - a[1])[0]?.[0];

    const winner = playerFor(room, winnerId);

    if (winner) {
      winner.coins += 5;
    }

    room.mini = null;
    nextTurn(room);
  }, 12000);
}

function joinRoom(socket, room, name, character) {
  const used = new Set(
    room.players.map(player => player.character)
  );

  const chosen =
    CHARACTERS.includes(character) && !used.has(character)
      ? character
      : CHARACTERS.find(c => !used.has(c)) || "BOLT";

  room.players.push({
    id: socket.id,
    name: String(name || "Jugador").slice(0, 16),
    character: chosen,
    coins: 10,
    stars: 0,
    position: 0
  });

  socket.join(room.code);

  socket.emit("joined", {
    code: room.code,
    isHost: room.host === socket.id
  });

  emitRoom(room);
}

// CREAR Y UNIRSE A SALAS

io.on("connection", socket => {

  socket.on("createRoom", ({ name, character } = {}) => {
    let code = makeCode();

    while (rooms.has(code)) {
      code = makeCode();
    }

    const room = {
      code,
      host: socket.id,
      phase: "lobby",
      round: 1,
      currentTurn: 0,

      players: [],

      spaces: Array.from(
        { length: BOARD_LENGTH },
        (_, index) => {
          if ([4, 10, 17, 22].includes(index)) {
            return "bonus";
          }

          if ([7, 14, 20].includes(index)) {
            return "trap";
          }

          return index % 3 === 0
            ? "coins"
            : "normal";
        }
      ),

      mini: null,
      winner: null,
      lastLanding: null
    };

    rooms.set(code, room);

    joinRoom(socket, room, name, character);
  });

  socket.on("joinRoom", ({ code, name, character } = {}) => {
    const room = rooms.get(
      String(code || "").toUpperCase()
    );

    if (!room) {
      return socket.emit(
        "errorMessage",
        "No existe esa sala."
      );
    }

    if (room.phase !== "lobby") {
      return socket.emit(
        "errorMessage",
        "La partida ya ha empezado."
      );
    }

    if (room.players.length >= MAX_PLAYERS) {
      return socket.emit(
        "errorMessage",
        "La sala está llena."
      );
    }

    joinRoom(socket, room, name, character);
  });

  // EMPEZAR PARTIDA

  socket.on("startGame", () => {
    const room = [...rooms.values()].find(
      room => room.players.some(p => p.id === socket.id)
    );

    if (!room) return;
    if (room.host !== socket.id) return;
    if (room.players.length < 2) return;
    if (room.phase !== "lobby") return;

    room.phase = "turn";
    emitRoom(room);
  });

  // TIRAR DADO

  socket.on("rollDice", () => {
    const room = [...rooms.values()].find(
      room => room.players.some(p => p.id === socket.id)
    );

    if (!room) return;
    if (room.phase !== "turn") return;
    if (currentPlayer(room)?.id !== socket.id) return;

    const player = currentPlayer(room);

    const roll = 1 + Math.floor(Math.random() * 6);

    player.position =
      (player.position + roll) % BOARD_LENGTH;

    const space = room.spaces[player.position];

    if (space === "coins") {
      player.coins += 3;
    }

    if (space === "bonus") {
      player.coins += 5;
    }

    if (space === "trap") {
      player.coins = Math.max(0, player.coins - 3);
    }

    room.phase = "afterRoll";

    room.lastLanding = {
      playerId: player.id,
      roll,
      space
    };

    emitRoom(room);
  });

  // COMPRAR ESTRELLA

  socket.on("buyStar", () => {
    const room = [...rooms.values()].find(
      room => room.players.some(p => p.id === socket.id)
    );

    if (!room) return;
    if (room.phase !== "afterRoll") return;
    if (currentPlayer(room)?.id !== socket.id) return;

    const player = currentPlayer(room);

    if (player.coins >= 20) {
      player.coins -= 20;
      player.stars++;
    }

    emitRoom(room);
  });

  // TERMINAR TURNO

  socket.on("endTurn", () => {
    const room = [...rooms.values()].find(
      room => room.players.some(p => p.id === socket.id)
    );

    if (!room) return;
    if (room.phase !== "afterRoll") return;
    if (currentPlayer(room)?.id !== socket.id) return;

    if (Math.random() < 0.35) {
      startMini(room);
    } else {
      nextTurn(room);
    }
  });

  // MINIJUEGO

  socket.on("miniClick", () => {
    const room = [...rooms.values()].find(
      room => room.players.some(p => p.id === socket.id)
    );

    if (!room) return;
    if (room.phase !== "minigame") return;
    if (!room.mini) return;

    room.mini.scores[socket.id] =
      (room.mini.scores[socket.id] || 0) + 1;

    emitRoom(room);
  });

  // DESCONEXIONES

  socket.on("disconnect", () => {
    for (const [code, room] of rooms) {
      const index = room.players.findIndex(
        player => player.id === socket.id
      );

      if (index === -1) continue;

      room.players.splice(index, 1);

      if (room.players.length === 0) {
        rooms.delete(code);
        break;
      }

      if (room.host === socket.id) {
        room.host = room.players[0].id;
      }

      if (room.currentTurn >= room.players.length) {
        room.currentTurn = 0;
      }

      emitRoom(room);
      break;
    }
  });

});

server.listen(PORT, () => {
  console.log(
    `CHAOS PARTY escuchando en el puerto ${PORT}`
  );
});
