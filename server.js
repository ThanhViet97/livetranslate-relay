// LiveTranslate spike — relay WebSocket tối giản
// Mục đích: spike Bước 0 (xem 03-TECH/spike-plan.md). Code vứt đi, KHÔNG tái dùng cho MVP.
//
// Protocol (JSON qua WebSocket):
//   Client → server:
//     {type:"create"}                  → tạo phòng, server trả {type:"created", room:"ABCDE"}
//     {type:"join", room:"ABCDE"}      → vào phòng, server trả {type:"joined", room, peers:n}
//     {type:"msg", ...bất kỳ}          → broadcast tới các client khác trong phòng (nguyên văn, thêm ts relay)
//     {type:"ping", t:<ms>}            → server trả {type:"pong", t} (đo round-trip client↔relay)
//   Server → client (thêm):
//     {type:"peer-joined", peers:n} / {type:"peer-left", peers:n}
//     {type:"error", code, message}
//
// Phòng tự hủy khi trống >60s. Giới hạn 2 client/phòng (đúng scope 1:1).

const http = require('http');
const { WebSocketServer } = require('ws');

const PORT = process.env.PORT || 8080;
const ROOM_TTL_EMPTY_MS = 60_000;
const MAX_PEERS = 2;
const CODE_CHARS = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'; // bỏ ký tự dễ nhầm: I, L, O, 0, 1

const rooms = new Map(); // code -> { clients:Set<ws>, emptyTimer }

function genCode() {
  let code;
  do {
    code = Array.from({ length: 5 }, () =>
      CODE_CHARS[Math.floor(Math.random() * CODE_CHARS.length)]
    ).join('');
  } while (rooms.has(code));
  return code;
}

function send(ws, obj) {
  if (ws.readyState === ws.OPEN) ws.send(JSON.stringify(obj));
}

function roomBroadcast(room, fromWs, obj) {
  for (const c of room.clients) {
    if (c !== fromWs) send(c, obj);
  }
}

function scheduleCleanup(code) {
  const room = rooms.get(code);
  if (!room) return;
  clearTimeout(room.emptyTimer);
  if (room.clients.size === 0) {
    room.emptyTimer = setTimeout(() => rooms.delete(code), ROOM_TTL_EMPTY_MS);
  }
}

function leaveRoom(ws) {
  const code = ws.room;
  if (!code) return;
  const room = rooms.get(code);
  ws.room = null;
  if (!room) return;
  room.clients.delete(ws);
  roomBroadcast(room, ws, { type: 'peer-left', peers: room.clients.size });
  scheduleCleanup(code);
}

const server = http.createServer((req, res) => {
  // health check cho hosting
  res.writeHead(200, { 'content-type': 'application/json' });
  res.end(JSON.stringify({ ok: true, rooms: rooms.size }));
});

const wss = new WebSocketServer({ server });

wss.on('connection', (ws) => {
  ws.isAlive = true;
  ws.on('pong', () => { ws.isAlive = true; });

  ws.on('message', (data) => {
    let msg;
    try { msg = JSON.parse(data.toString()); } catch {
      return send(ws, { type: 'error', code: 'bad-json', message: 'Message phải là JSON' });
    }

    switch (msg.type) {
      case 'create': {
        leaveRoom(ws);
        const code = genCode();
        rooms.set(code, { clients: new Set([ws]), emptyTimer: null });
        ws.room = code;
        send(ws, { type: 'created', room: code });
        break;
      }
      case 'join': {
        const code = String(msg.room || '').toUpperCase().trim();
        const room = rooms.get(code);
        if (!room) return send(ws, { type: 'error', code: 'no-room', message: 'Mã phòng không tồn tại' });
        if (room.clients.size >= MAX_PEERS && !room.clients.has(ws))
          return send(ws, { type: 'error', code: 'room-full', message: 'Phòng đã đủ 2 người' });
        leaveRoom(ws);
        clearTimeout(room.emptyTimer);
        room.clients.add(ws);
        ws.room = code;
        send(ws, { type: 'joined', room: code, peers: room.clients.size });
        roomBroadcast(room, ws, { type: 'peer-joined', peers: room.clients.size });
        break;
      }
      case 'msg': {
        const room = rooms.get(ws.room);
        if (!room) return send(ws, { type: 'error', code: 'not-in-room', message: 'Chưa vào phòng' });
        roomBroadcast(room, ws, { ...msg, relayTs: Date.now() });
        break;
      }
      case 'ping':
        send(ws, { type: 'pong', t: msg.t });
        break;
      default:
        send(ws, { type: 'error', code: 'unknown-type', message: `Không hiểu type: ${msg.type}` });
    }
  });

  ws.on('close', () => leaveRoom(ws));
  ws.on('error', () => leaveRoom(ws));
});

// Heartbeat: dọn kết nối chết sau ~30s (phục vụ câu hỏi spike #4 — phát hiện mất kết nối)
const heartbeat = setInterval(() => {
  for (const ws of wss.clients) {
    if (!ws.isAlive) { ws.terminate(); continue; }
    ws.isAlive = false;
    ws.ping();
  }
}, 15_000);
wss.on('close', () => clearInterval(heartbeat));

server.listen(PORT, () => console.log(`Relay chạy ở cổng ${PORT}`));
