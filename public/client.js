
const socket = io();

let selectedCharacter = "blue";
let roomCode = "";
let gameState = null;
let miniClicks = 0;
let miniInterval = null;
let scene, camera, renderer, boardGroup;
let playerMeshes = {};

const $ = (id) => document.getElementById(id);

function showScreen(screenId) {
  document.querySelectorAll(".screen").forEach(screen => {
    screen.classList.add("hidden");
  });
  $(screenId).classList.remove("hidden");
}

function showToast(message) {
  const toast = $("toast");
  toast.textContent = message;
  toast.classList.remove("hidden");
  setTimeout(() => toast.classList.add("hidden"), 2500);
}

function getPlayerName() {
  return $("playerName").value.trim().slice(0, 14) || "Jugador";
}

function emitRoomAction(eventName) {
  if (!roomCode) return;
  socket.emit(eventName, { code: roomCode });
}

// Selección de personajes
document.querySelectorAll(".character").forEach(button => {
  button.addEventListener("click", () => {
    document.querySelectorAll(".character").forEach(item => {
      item.classList.remove("selected");
    });
    button.classList.add("selected");
    selectedCharacter = button.dataset.character;
  });
});

// Crear y unirse a partidas
$("createRoomBtn").addEventListener("click", () => {
  $("homeError").textContent = "";
  socket.emit("createRoom", {
    name: getPlayerName(),
    character: selectedCharacter
  });
});

$("joinRoomBtn").addEventListener("click", () => {
  $("homeError").textContent = "";
  const code = $("roomCodeInput").value.trim().toUpperCase();

  if (!code) {
    $("homeError").textContent = "Escribe el código de la sala.";
    return;
  }

  socket.emit("joinRoom", {
    code,
    name: getPlayerName(),
    character: selectedCharacter
  });
});

$("copyCodeBtn").addEventListener("click", async () => {
  try {
    await navigator.clipboard.writeText(roomCode);
    showToast("¡Código copiado!");
  } catch {
    showToast("Tu código es: " + roomCode);
  }
});

$("startGameBtn").addEventListener("click", () => {
  emitRoomAction("startGame");
});

// Acciones del tablero
$("rollDiceBtn").addEventListener("click", () => {
  emitRoomAction("rollDice");
});

$("buyStarBtn").addEventListener("click", () => {
  emitRoomAction("buyStar");
});

$("endTurnBtn").addEventListener("click", () => {
  emitRoomAction("endTurn");
});

$("backHomeBtn").addEventListener("click", () => {
  location.reload();
});

// Minijuego
$("miniClickBtn").addEventListener("click", () => {
  if (!gameState || gameState.phase !== "mini") return;

  miniClicks++;
  $("miniScore").textContent = miniClicks + " pulsaciones";
  emitRoomAction("miniClick");
});

// Conexión
socket.on("connect", () => {
  $("connection").textContent = "Conectado";
  $("connection").classList.add("online");
});

socket.on("disconnect", () => {
  $("connection").textContent = "Desconectado";
  $("connection").classList.remove("online");
});

socket.on("joined", (data) => {
  if (typeof data === "string") {
    roomCode = data;
  } else if (data && data.code) {
    roomCode = data.code;
  }

  if (roomCode) {
    $("roomCode").textContent = roomCode;
    showScreen("lobbyScreen");
  }
});

socket.on("errorMessage", (message) => {
  const text = typeof message === "string"
    ? message
    : message?.message || "Ha ocurrido un error.";

  $("homeError").textContent = text;
  $("lobbyMessage").textContent = text;
  showToast(text);
});

socket.on("state", (state) => {
  if (!state) return;

  gameState = state;

  if (state.code) {
    roomCode = state.code;
    $("roomCode").textContent = roomCode;
  }

  if (state.phase === "lobby") {
    showScreen("lobbyScreen");
    drawLobby(state);
  } else if (state.phase === "playing" || state.phase === "mini") {
    showScreen("gameScreen");
    drawGame(state);
  } else if (state.phase === "finished") {
    showScreen("finishScreen");
    drawFinish(state);
  }
});

function drawLobby(state) {
  const players = state.players || [];

  $("playerCount").textContent = players.length + "/6";
  $("lobbyPlayers").innerHTML = "";

  players.forEach(player => {
    const item = document.createElement("div");
    item.className = "player-item";

    const name = document.createElement("strong");
    name.textContent = player.name || "Jugador";

    const character = document.createElement("span");
    character.textContent = getCharacterEmoji(player.character);

    item.append(character, name);
    $("lobbyPlayers").appendChild(item);
  });

  $("lobbyMessage").textContent =
    players.length < 2
      ? "Necesitáis al menos 2 jugadores para empezar."
      : "¡Ya podéis empezar la partida!";
}

function getCharacterEmoji(character) {
  const emojis = {
    blue: "🔵",
    red: "🔴",
    green: "🟢",
    yellow: "🟡",
    purple: "🟣",
    orange: "🟠"
  };

  return emojis[character] || "⚪";
}

function drawGame(state) {
  const players = state.players || [];

  $("roundText").textContent =
    (state.round || 1) + "/10";

  const currentPlayer = players[state.currentTurn];

  $("turnText").textContent =
    currentPlayer ? currentPlayer.name : "Esperando...";

  $("rollDiceBtn").disabled =
    !currentPlayer || currentPlayer.id !== socket.id ||
    state.phase !== "playing";

  $("buyStarBtn").disabled =
    !currentPlayer || currentPlayer.id !== socket.id ||
    state.phase !== "playing";

  $("endTurnBtn").disabled =
    !currentPlayer || currentPlayer.id !== socket.id ||
    state.phase !== "playing";

  if (state.lastLanding) {
    $("gameMessage").textContent =
      typeof state.lastLanding === "string"
        ? state.lastLanding
        : state.lastLanding.message || "¡Sigue jugando!";
  }

  updateScoreboard(players);
  updateBoardPlayers(players);

  if (state.phase === "mini") {
    startMiniGameDisplay();
  } else {
    stopMiniGameDisplay();
  }
}

function updateScoreboard(players) {
  $("scoreboard").innerHTML = "";

  const ordered = [...players].sort((a, b) => {
    if (b.stars !== a.stars) return b.stars - a.stars;
    return b.coins - a.coins;
  });

  ordered.forEach((player, index) => {
    const row = document.createElement("div");
    row.className = "score-row";

    const name = document.createElement("strong");
    name.textContent = (index + 1) + ". " + player.name;

    const score = document.createElement("span");
    score.textContent =
      "⭐ " + (player.stars || 0) +
      "　🪙 " + (player.coins || 0);

    row.append(name, score);
    $("scoreboard").appendChild(row);
  });
}

function drawFinish(state) {
  const players = state.players || [];
  const winner = state.winner ||
    [...players].sort((a, b) => {
      if (b.stars !== a.stars) return b.stars - a.stars;
      return b.coins - a.coins;
    })[0];

  $("winnerText").textContent =
    winner ? "🏆 " + winner.name : "¡Enhorabuena!";

  updateFinalScores(players);
}

function updateFinalScores(players) {
  $("finalScores").innerHTML = "";

  const ordered = [...players].sort((a, b) => {
    if (b.stars !== a.stars) return b.stars - a.stars;
    return b.coins - a.coins;
  });

  ordered.forEach((player, index) => {
    const row = document.createElement("div");
    row.className = "score-row";

    const name = document.createElement("strong");
    name.textContent = (index + 1) + ". " + player.name;

    const score = document.createElement("span");
    score.textContent =
      "⭐ " + (player.stars || 0) +
      "　🪙 " + (player.coins || 0);

    row.append(name, score);
    $("finalScores").appendChild(row);
  });
}

// Tablero 3D
function createBoard() {
  const container = $("board3d");
  if (!container || !window.THREE) return;

  scene = new THREE.Scene();
  scene.background = new THREE.Color(0x9be8ff);

  camera = new THREE.PerspectiveCamera(
    45,
    container.clientWidth / container.clientHeight,
    0.1,
    100
  );
  camera.position.set(0, 15, 19);
  camera.lookAt(0, 0, 0);

  renderer = new THREE.WebGLRenderer({ antialias: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.setSize(container.clientWidth, container.clientHeight);
  container.innerHTML = "";
  container.appendChild(renderer.domElement);

  const ambient = new THREE.AmbientLight(0xffffff, 1.5);
  scene.add(ambient);

  const sunlight = new THREE.DirectionalLight(0xffffff, 2);
  sunlight.position.set(5, 10, 7);
  scene.add(sunlight);

  boardGroup = new THREE.Group();
  scene.add(boardGroup);

  // Isla flotante
  const islandGeometry = new THREE.CylinderGeometry(8, 6.5, 1.5, 8);
  const islandMaterial = new THREE.MeshStandardMaterial({
    color: 0x58c96b,
    flatShading: true
  });
  const island = new THREE.Mesh(islandGeometry, islandMaterial);
  island.position.y = -0.5;
  boardGroup.add(island);

  // Base rocosa
  const rockGeometry = new THREE.CylinderGeometry(6.5, 4.5, 2, 8);
  const rockMaterial = new THREE.MeshStandardMaterial({
    color: 0x92745c,
    flatShading: true
  });
  const rock = new THREE.Mesh(rockGeometry, rockMaterial);
  rock.position.y = -2;
  boardGroup.add(rock);

  // Casillas alrededor de la isla
  const colors = [
    0x42c8ff, 0xffd34e, 0x42c8ff, 0xff6b6b,
    0x42c8ff, 0x6de08c, 0x42c8ff, 0xffd34e,
    0x42c8ff, 0xff6b6b, 0x42c8ff, 0x6de08c
  ];

  for (let i = 0; i < 24; i++) {
    const angle = (i / 24) * Math.PI * 2;
    const x = Math.cos(angle) * 6.2;
    const z = Math.sin(angle) * 6.2;

    const geometry = new THREE.BoxGeometry(1.05, 0.3, 1.05);
    const material = new THREE.MeshStandardMaterial({
      color: colors[i % colors.length],
      flatShading: true
    });

    const tile = new THREE.Mesh(geometry, material);
    tile.position.set(x, 0.35, z);
    tile.rotation.y = -angle;
    boardGroup.add(tile);
  }

  // Centro de la isla
  const centerGeometry = new THREE.CylinderGeometry(2.5, 2.5, 0.3, 8);
  const centerMaterial = new THREE.MeshStandardMaterial({
    color: 0xffd34e
  });
  const center = new THREE.Mesh(centerGeometry, centerMaterial);
  center.position.y = 0.3;
  boardGroup.add(center);

  // Estrella decorativa
  const star = new THREE.Mesh(
    new THREE.IcosahedronGeometry(0.8, 0),
    new THREE.MeshStandardMaterial({
      color: 0xffe34d,
      emissive: 0x997000
    })
  );
  star.position.set(0, 1.4, 0);
  boardGroup.add(star);

  animateBoard();
  window.addEventListener("resize", resizeBoard);
}

function animateBoard() {
  if (!renderer || !scene || !camera) return;

  requestAnimationFrame(animateBoard);
  if (boardGroup) boardGroup.rotation.y += 0.0015;
  renderer.render(scene, camera);
}

function resizeBoard() {
  const container = $("board3d");
  if (!renderer || !camera || !container) return;

  const width = container.clientWidth;
  const height = container.clientHeight;

  if (!width || !height) return;

  camera.aspect = width / height;
  camera.updateProjectionMatrix();
  renderer.setSize(width, height);
}

function updateBoardPlayers(players) {
  if (!boardGroup || !window.THREE) return;

  players.forEach((player, index) => {
    const position = Number(player.position) || 0;
    const angle = (position / 24) * Math.PI * 2;
    const offset = (index % 3) * 0.22;

    let mesh = playerMeshes[player.id];

    if (!mesh) {
      const geometry = new THREE.SphereGeometry(0.35, 16, 12);
      const material = new THREE.MeshStandardMaterial({
        color: getCharacterColor(player.character)
      });

      mesh = new THREE.Mesh(geometry, material);
      playerMeshes[player.id] = mesh;
      boardGroup.add(mesh);
    }

    mesh.position.set(
      Math.cos(angle) * (6.2 + offset),
      0.95 + Math.floor(index / 3) * 0.3,
      Math.sin(angle) * (6.2 + offset)
    );
  });

  const activeIds = players.map(player => player.id);

  Object.keys(playerMeshes).forEach(id => {
    if (!activeIds.includes(id)) {
      boardGroup.remove(playerMeshes[id]);
      delete playerMeshes[id];
    }
  });
}

function getCharacterColor(character) {
  const colors = {
    blue: 0x258bff,
    red: 0xff4545,
    green: 0x35cc72,
    yellow: 0xffdf35,
    purple: 0xa65aff,
    orange: 0xff9a32
  };

  return colors[character] || 0xffffff;
}

// Minijuego
function startMiniGameDisplay() {
  $("miniGamePanel").classList.remove("hidden");
  $("rollDiceBtn").disabled = true;

  if (miniInterval) return;

  miniClicks = 0;
  let timeLeft = 12;

  $("miniTimer").textContent = timeLeft;
  $("miniScore").textContent = "0 pulsaciones";

  miniInterval = setInterval(() => {
    timeLeft--;
    $("miniTimer").textContent = timeLeft;

    if (timeLeft <= 0) {
      stopMiniGameDisplay();
      $("miniTimer").textContent = "¡FIN!";
      $("miniClickBtn").disabled = true;
    }
  }, 1000);

  $("miniClickBtn").disabled = false;
}

function stopMiniGameDisplay() {
  if (miniInterval) {
    clearInterval(miniInterval);
    miniInterval = null;
  }

  $("miniGamePanel").classList.add("hidden");
  $("miniClickBtn").disabled = false;
}

// Inicialización
window.addEventListener("load", () => {
  createBoard();
});
