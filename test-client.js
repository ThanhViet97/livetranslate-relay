// Test tự động: giả lập 2 device qua relay.
// Chạy: node server.js (terminal 1) → node test-client.js [ws://host] (terminal 2)
const WebSocket = require('ws');

const URL = process.argv[2] || 'ws://localhost:8080';
const wait = (ms) => new Promise(r => setTimeout(r, ms));

function connect(name) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(URL);
    ws.inbox = [];
    ws.on('message', (d) => {
      const m = JSON.parse(d.toString());
      ws.inbox.push(m);
      if (ws.onMsg) ws.onMsg(m);
    });
    ws.on('open', () => resolve(ws));
    ws.on('error', reject);
    ws.name = name;
  });
}

function nextMsg(ws, type, timeoutMs = 5000) {
  return new Promise((resolve, reject) => {
    const found = ws.inbox.find(m => m.type === type);
    if (found) { ws.inbox = ws.inbox.filter(m => m !== found); return resolve(found); }
    const timer = setTimeout(() => { ws.onMsg = null; reject(new Error(`${ws.name}: timeout chờ ${type}`)); }, timeoutMs);
    ws.onMsg = (m) => {
      if (m.type === type) {
        clearTimeout(timer); ws.onMsg = null;
        ws.inbox = ws.inbox.filter(x => x !== m);
        resolve(m);
      }
    };
  });
}

(async () => {
  let pass = 0, fail = 0;
  const check = (cond, label) => {
    console.log(`${cond ? 'PASS' : 'FAIL'}  ${label}`);
    cond ? pass++ : fail++;
  };

  // 1. Pair: A tạo phòng, B join — đo thời gian
  const t0 = Date.now();
  const A = await connect('A');
  A.send(JSON.stringify({ type: 'create' }));
  const { room } = await nextMsg(A, 'created');
  const B = await connect('B');
  B.send(JSON.stringify({ type: 'join', room }));
  await nextMsg(B, 'joined');
  await nextMsg(A, 'peer-joined');
  const pairMs = Date.now() - t0;
  check(room?.length === 5, `Tạo phòng, mã 5 ký tự: ${room}`);
  check(pairMs < 15000, `Pair A↔B: ${pairMs}ms (mục tiêu <15000ms)`);

  // 2. Round-trip A→relay→B→relay→A
  const rtts = [];
  for (let i = 0; i < 20; i++) {
    const t = Date.now();
    A.send(JSON.stringify({ type: 'msg', kind: 'echo-req', i }));
    const got = await nextMsg(B, 'msg');
    B.send(JSON.stringify({ type: 'msg', kind: 'echo-res', i: got.i }));
    await nextMsg(A, 'msg');
    rtts.push(Date.now() - t);
  }
  rtts.sort((a, b) => a - b);
  const med = rtts[10], p95 = rtts[18];
  check(med < 500, `Round-trip 2 chiều ×20: median ${med}ms, p95 ${p95}ms`);

  // 3. Phòng đầy: client thứ 3 bị từ chối
  const C = await connect('C');
  C.send(JSON.stringify({ type: 'join', room }));
  const err = await nextMsg(C, 'error');
  check(err.code === 'room-full', `Client 3 bị từ chối: ${err.code}`);
  C.close();

  // 4. Peer rời: A nhận peer-left
  B.close();
  await nextMsg(A, 'peer-left');
  check(true, 'A nhận peer-left khi B ngắt');

  // 5. Reconnect: B2 join lại phòng cũ
  const B2 = await connect('B2');
  B2.send(JSON.stringify({ type: 'join', room }));
  const rejoined = await nextMsg(B2, 'joined');
  check(rejoined.room === room, `Rejoin phòng ${room} sau khi ngắt`);

  // 6. Mã phòng sai
  B2.send(JSON.stringify({ type: 'join', room: 'XXXXX' }));
  const err2 = await nextMsg(B2, 'error');
  check(err2.code === 'no-room', `Mã sai bị từ chối: ${err2.code}`);

  A.close(); B2.close();
  await wait(100);
  console.log(`\n${pass} pass, ${fail} fail`);
  process.exit(fail ? 1 : 0);
})().catch(e => { console.error('LỖI:', e.message); process.exit(1); });
