# Spike relay — chạy & deploy

Relay WebSocket cho spike Bước 0 (xem `../spike-plan.md`). Code vứt đi.

## Chạy local

```bash
npm install
npm start          # relay ở ws://localhost:8080
npm test           # test 2 client giả lập (7 case)
```

Kết quả test trong sandbox 2026-06-13: **7/7 pass** (pair 13ms, round-trip median 0ms — local nên chưa nói lên gì về 4G; đo thật ở Bước 2).

## Deploy: Render free tier (khuyến nghị)

Khảo sát free tier 06/2026: Fly.io đã bỏ free tier (cần thẻ), Railway chỉ có $5 trial 30 ngày, **Render còn free tier thật** — đủ cho spike.

1. Push folder này lên 1 repo GitHub (hoặc repo con của LiveTranslate).
2. render.com → New → Web Service → connect repo.
3. Cấu hình: Runtime **Node**, Build `npm install`, Start `npm start`. Render tự set `PORT`.
4. Xong → có URL dạng `wss://ten-app.onrender.com`.

**Lưu ý quan trọng cho số liệu spike:** free tier Render **ngủ sau ~15 phút idle**, request đầu mất ~1 phút đánh thức. Trước mỗi phiên đo pair-time, mở `https://ten-app.onrender.com/` (health check) đợi trả `{"ok":true}` rồi mới đo — nếu không số pair <10s sẽ sai vì cold start. Nếu cold start gây phiền khi test với người khác: nâng tạm Starter $7/tháng trong 2 tuần spike rồi hủy.

Phương án khác: Cloudflare Durable Objects (free, không ngủ) nhưng phải viết lại theo Workers API — không đáng cho spike.

## Test sau khi deploy

```bash
node test-client.js wss://ten-app.onrender.com
```

Round-trip lúc này là số thật qua internet — ghi vào bảng kết quả spike-plan.

## Protocol

Xem comment đầu `server.js`. Tóm tắt: `create` → nhận mã 5 ký tự; `join {room}`; `msg {...}` broadcast cho peer; `ping/pong` đo RTT; server tự báo `peer-joined`/`peer-left`. Phòng tối đa 2 người, tự hủy sau 60s trống.
