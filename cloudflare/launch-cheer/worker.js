// 官網上線蓋板「恭喜77！」的共用木棒計數（77studio.win 與 77select.win 同一個數字）。
// Worker 名稱：77-launch-cheer，Durable Object 綁定：ROOM → CheerRoom（SQLite 儲存）。
import { DurableObject } from 'cloudflare:workers';

const ALLOWED_ORIGINS = ['https://77studio.win', 'https://77select.win'];
const MAX_PER_MESSAGE = 10;
const MAX_PER_SECOND = 15;

export default {
  async fetch(request, env) {
    if (request.headers.get('Upgrade') !== 'websocket') return new Response('77 launch cheer', { status: 426 });
    if (!ALLOWED_ORIGINS.includes(request.headers.get('Origin') || '')) return new Response('forbidden', { status: 403 });
    return env.ROOM.get(env.ROOM.idFromName('launch-2027')).fetch(request);
  },
};

export class CheerRoom extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.flushing = false;
    ctx.blockConcurrencyWhile(async () => { this.total = (await ctx.storage.get('total')) || 0; });
  }

  async fetch() {
    const [client, server] = Object.values(new WebSocketPair());
    this.ctx.acceptWebSocket(server);
    server.send(JSON.stringify({ t: this.total }));
    return new Response(null, { status: 101, webSocket: client });
  }

  async webSocketMessage(ws, message) {
    const asked = typeof message === 'string' && message.length < 4 ? Number(message) : 0;
    if (!Number.isInteger(asked) || asked < 1) return;
    const now = Date.now();
    let rate = ws.deserializeAttachment() || { at: now, used: 0 };
    if (now - rate.at >= 1000) rate = { at: now, used: 0 };
    const accepted = Math.max(0, Math.min(asked, MAX_PER_MESSAGE, MAX_PER_SECOND - rate.used));
    rate.used += accepted;
    ws.serializeAttachment(rate);
    this.total += accepted;
    // a：這次處理掉的送出數量，讓送出的人不會把自己的木棒重複算一次。
    ws.send(JSON.stringify({ t: this.total, a: asked }));
    if (accepted) await this.flush();
  }

  // 0.2 秒內的更新合併成一次寫入與廣播。
  async flush() {
    if (this.flushing) return;
    this.flushing = true;
    await new Promise((resolve) => setTimeout(resolve, 200));
    this.flushing = false;
    await this.ctx.storage.put('total', this.total);
    const data = JSON.stringify({ t: this.total });
    for (const ws of this.ctx.getWebSockets()) { try { ws.send(data); } catch { /* 已離線 */ } }
  }

  async webSocketClose(ws) { try { ws.close(); } catch { /* 已關閉 */ } }
}
