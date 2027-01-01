import type { ServerWebSocket } from "bun"
import { Room, type Player } from "./game"

type Session = { room: Room; player?: Player }
type Connection = ServerWebSocket<{ session?: Session }>
const rooms = new Map<string, Room>()
const sockets = new Map<Player, Connection>()
const screens = new Map<Room, Set<Connection>>()
const graceTimers = new Map<Player, Timer>()
const cleanupTimers = new Map<Room, Timer>()
const emptyRoomLifetime = 45_000
const abandonedGameLifetime = 30 * 60_000
const tvBrowser = /(?:smart|android|google|apple|fire|webos)[ _-]?tv|hbbtv|netcast|web0s|\b(?:BRAVIA|Viera|CrKey|TV Safari)\b|\bTV;\s*(?:Linux|Tizen)|\bAndroid\b.*\bAFT[A-Z0-9]+\b/i

function broadcast(room: Room) {
  for (const player of room.players) {
    sockets.get(player)?.send(JSON.stringify({ state: room.view(player) }))
  }
  const viewers = screens.get(room)
  if (viewers?.size) {
    const message = JSON.stringify({ state: room.view() })
    for (const ws of viewers) ws.send(message)
  }
}

function remove(room: Room, player: Player) {
  sockets.delete(player)
  room.leave(player)
  if (room.players.length || screens.has(room)) broadcast(room)
  else rooms.delete(room.code)
  scheduleCleanup(room)
}

/** Sem ninguém conectado, a partida ainda espera um tempo antes de ser descartada. */
function scheduleCleanup(room: Room) {
  clearTimeout(cleanupTimers.get(room))
  cleanupTimers.delete(room)
  if (!rooms.has(room.code) || screens.has(room) || room.players.some(p => sockets.has(p))) return
  const timer = setTimeout(() => {
    cleanupTimers.delete(room)
    rooms.delete(room.code)
  }, room.players.length ? abandonedGameLifetime : emptyRoomLifetime)
  timer.unref()
  cleanupTimers.set(room, timer)
}

function detach(room: Room, ws: Connection) {
  const viewers = screens.get(room)
  viewers?.delete(ws)
  if (viewers?.size) return
  screens.delete(room)
  scheduleCleanup(room)
}

function createCode() {
  const letters = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"
  let code: string
  do {
    code = Array.from(crypto.getRandomValues(new Uint8Array(5)), n => letters[n % letters.length]).join("")
  } while (rooms.has(code))
  return code
}

export function serve(port: number, grace = 45_000) {
  const dev = Bun.env.DEV_MODE === "true"
  const publicUrl = Bun.env.PUBLIC_URL?.trim() || undefined
  if (publicUrl && !["http:", "https:"].includes(new URL(publicUrl).protocol)) {
    throw Error("PUBLIC_URL precisa ser uma URL HTTP ou HTTPS.")
  }
  return Bun.serve({
    port,
    routes: {
      "/": req => {
        const url = new URL(req.url)
        if (!url.searchParams.has("home") && tvBrowser.test(req.headers.get("user-agent") ?? "")) {
          return new Response(null, {
            status: 302,
            headers: { Location: "/party" + url.search, "Cache-Control": "no-store" },
          })
        }
        return new Response(Bun.file(import.meta.dir + "/index.html"), { headers: { Vary: "User-Agent" } })
      },
      "/party": () => new Response(Bun.file(import.meta.dir + "/index.html")),
      "/app.js": () => new Response(Bun.file(import.meta.dir + "/app.js")),
      "/uqr.js": () => new Response(Bun.file(import.meta.dir + "/node_modules/uqr/dist/index.mjs"), {
        headers: { "Content-Type": "text/javascript" },
      }),
      "/style.css": () => new Response(Bun.file(import.meta.dir + "/style.css")),
    },
    fetch(req, server) {
      const url = new URL(req.url)
      if (url.pathname === "/ws") {
        const origin = req.headers.get("origin")
        if (origin && new URL(origin).host !== req.headers.get("host")) return new Response(null, { status: 403 })
        if (server.upgrade(req, { data: {} })) return
      }
      return new Response(null, { status: 404 })
    },
    websocket: {
      data: {} as { session?: Session },
      maxPayloadLength: 2048,
      // O navegador responde aos pings do protocolo; sem resposta, a conexão morreu.
      idleTimeout: 30,
      message(ws, raw) {
        try {
          const msg = JSON.parse(String(raw))
          if (msg.type === "ping") {
            ws.send(JSON.stringify({ pong: true }))
            return
          }
          const current = ws.data.session
          if (current) {
            if (msg.type === "leave") {
              ws.data.session = undefined
              if (current.player) remove(current.room, current.player)
              else detach(current.room, ws)
              ws.send(JSON.stringify({ left: true }))
              return
            }
            if (!current.player) throw Error("A tela só pode acompanhar a partida.")
            current.room.act(current.player, msg)
            broadcast(current.room)
            return
          }
          let room: Room
          if (msg.type === "screen" && msg.code === undefined) {
            room = new Room(createCode(), undefined, false, dev)
            rooms.set(room.code, room)
          } else if (msg.type === "create" && ["vote", "judge"].includes(msg.mode)) {
            room = new Room(createCode(), msg.mode, msg.unlimited === true, dev)
          } else {
            const found = rooms.get(msg.code)
            if (!found) throw Error("Sala não encontrada. Confira o código.")
            room = found
          }
          if (msg.type === "screen") {
            ws.data.session = { room }
            const viewers = screens.get(room) ?? new Set<Connection>()
            viewers.add(ws)
            screens.set(room, viewers)
            scheduleCleanup(room)
            ws.send(JSON.stringify({ screen: true, code: room.code, publicUrl }))
            ws.send(JSON.stringify({ state: room.view() }))
            return
          }
          let player: Player
          if (msg.type === "resume") {
            const found = room.players.find(p => p.token === msg.token)
            if (!found) throw Error("Sua vaga expirou.")
            player = found
            const previous = sockets.get(player)
            if (previous) {
              previous.data.session = undefined
              previous.close(4001)
            }
            room.reconnect(player)
          } else if (["create", "join"].includes(msg.type) && typeof msg.name === "string") {
            player = room.join(msg.name.trim())
            rooms.set(room.code, room)
          } else throw Error("Pedido inválido.")
          ws.data.session = { room, player }
          sockets.set(player, ws)
          clearTimeout(graceTimers.get(player))
          graceTimers.delete(player)
          scheduleCleanup(room)
          ws.send(JSON.stringify({ token: player.token, code: room.code, publicUrl }))
          broadcast(room)
        } catch (error) {
          ws.send(JSON.stringify({ error: error instanceof Error ? error.message : "Pedido inválido.",
            expired: !ws.data.session }))
        }
      },
      close(ws) {
        const session = ws.data.session
        if (!session) return
        const { player, room } = session
        if (!player) return detach(room, ws)
        sockets.delete(player)
        player.online = false
        broadcast(room)
        scheduleCleanup(room)
        const timer = setTimeout(() => {
          graceTimers.delete(player)
          if (!room.players.includes(player)) return
          room.skip(player)
          broadcast(room)
        }, grace)
        timer.unref()
        graceTimers.set(player, timer)
      },
    },
  })
}

if (import.meta.main) {
  const server = serve(Number(Bun.env.PORT ?? 3000))
  console.log("Cartas Contra a Humanidade em", server.url.href)
}
