import { expect, test } from "bun:test"
import black from "./black.json"
import white from "./white.json"
import { Room, count } from "./game"
import { serve } from "./server"

test("baralho completo, IDs únicos e lacunas correspondentes ao texto", () => {
  expect(black).toHaveLength(120)
  expect(black.filter(c => c.expansion)).toHaveLength(30)
  expect(white).toHaveLength(480)
  expect(white.filter(c => c.expansion)).toHaveLength(20)
  const cards = [...black, ...white]
  expect(new Set(cards.map(c => c.id)).size).toBe(cards.length)
  for (const c of cards) expect(c.blanks).toBe(c.text.match(/___/g)?.length ?? 0)
  expect(black.filter(c => count(c) === 3)).toHaveLength(4)
  expect(black.filter(c => count(c) === 2)).toHaveLength(20)
})

test("no Party, dois bots completam o mínimo de três e o anfitrião escolhe o modo", () => {
  for (const mode of ["vote", "judge"] as const) {
    const room = new Room("TESTE", undefined, false, true)
    const host = room.join("A")
    room.act(host, { type: "addBot" })
    room.act(host, { type: "addBot" })
    expect(room.view(host).players.filter(p => p.online)).toHaveLength(3)
    expect(() => room.act(host, { type: "start" })).toThrow("modo")
    room.act(host, { type: "mode", mode })
    room.act(host, { type: "start" })
    expect(room.phase).toBe(mode === "vote" ? "play" : "vote")
  }
})

test("bots são exclusivos do anfitrião em desenvolvimento e jogam até a revanche", () => {
  const normal = new Room("TESTE", "vote")
  const owner = normal.join("A")
  expect(normal.view(owner).dev).toBeUndefined()
  for (const type of ["addBot", "favorHost"]) expect(() => normal.act(owner, { type })).toThrow()

  const room = new Room("TESTE", "vote", false, true)
  const host = room.join("A")
  room.act(host, { type: "addBot" })
  room.act(host, { type: "addBot" })
  const bots = room.players.slice(1)
  expect(room.view().dev).toBeUndefined()
  room.act(host, { type: "favorHost" })
  for (let i = 0; i < 5; i++) {
    room.act(host, { type: i ? "next" : "start" })
    expect(bots.every(p => p.bot && p.answer.length === count(room.prompt!))).toBe(true)
    room.act(host, { type: "play", cards: host.hand.slice(0, count(room.prompt!)).map(c => c.id) })
    expect(bots.every(p => p.vote === room.entries.indexOf(host))).toBe(true)
    room.act(host, { type: "vote", choice: room.entries.indexOf(bots[0]) })
  }
  expect(room.phase).toBe("end")
  room.act(host, { type: "restart" })
  room.act(host, { type: "favorHost" })
  room.act(host, { type: "play", cards: host.hand.slice(0, count(room.prompt!)).map(c => c.id) })
  for (const bot of bots) {
    expect(bot.vote).toBeDefined()
    expect(room.entries[bot.vote!]).not.toBe(bot)
  }
  room.leave(host)
  expect(room.players).toHaveLength(0)
})

test("juiz automático escolhe o anfitrião e bots não assumem a sala", () => {
  const room = new Room("TESTE", "judge", false, true)
  const host = room.join("A")
  room.act(host, { type: "addBot" })
  room.act(host, { type: "addBot" })
  room.act(host, { type: "favorHost" })
  room.act(host, { type: "start" })
  expect(room.phase).toBe("vote")
  room.act(host, { type: "vote", choice: 0 })
  room.act(host, { type: "next" })
  room.act(host, { type: "play", cards: host.hand.slice(0, count(room.prompt!)).map(c => c.id) })
  expect(host.points).toBe(1)
  room.leave(host)
  const a = room.join("A")
  room.act(a, { type: "addBot" })
  const b = room.join("B")
  expect(room.view(b).dev).toBeUndefined()
  expect(() => room.act(b, { type: "addBot" })).toThrow()
  expect(() => room.act(b, { type: "favorHost" })).toThrow()
  room.leave(a)
  expect(room.view(b).host).toBe(true)
})

test("voto popular, privacidade, empate e vitória aos cinco", () => {
  const room = new Room("TESTE", "vote")
  const [a, b, c] = ["A", "B", "C"].map(n => room.join(n))
  const published = []
  expect(() => room.act(b, { type: "start" })).toThrow()
  for (let round = 1; round <= 5; round++) {
    room.act(a, { type: round === 1 ? "start" : "next" })
    expect(room.players.every(p => room.view(p).prompt === room.view().prompt)).toBe(true)
    expect(new Set(room.players.flatMap(p => p.hand)).size).toBe(30)
    expect(() => room.act(a, { type: "play", cards: b.hand.slice(0, count(room.prompt!)).map(c => c.id) })).toThrow()
    for (const p of room.players) {
      room.act(p, { type: "play", cards: p.hand.slice(0, count(room.prompt!)).map(c => c.id) })
    }
    expect(room.view(a).entries.every(e => e.name === undefined)).toBe(true)
    expect(room.view(a).history).toBeUndefined()
    published.push(room.entries.map(p => ({
      name: p.name, prompt: room.prompt!.text, answers: p.answer.map(card => card.text),
    })))
    const vote = (p: typeof a, target: typeof a) => room.act(p, { type: "vote", choice: room.entries.indexOf(target) })
    expect(() => vote(a, a)).toThrow()
    vote(a, b)
    expect(() => vote(a, c)).toThrow()
    vote(b, round === 1 ? c : a)
    vote(c, a)
    expect(a.points).toBe(round)
    expect(b.points).toBe(1)
    expect(c.points).toBe(1)
  }
  expect(room.phase).toBe("end")
  room.leave(a)
  const { history, standings } = room.view(b)
  expect(standings).toEqual([{ name: "A", points: 5 }, { name: "B", points: 1 }, { name: "C", points: 1 }])
  expect(history!.map(r => r.entries.map(({ name, prompt, answers }) => ({ name, prompt, answers })))).toEqual(published)
  expect(history![0].entries.every(e => e.winner && e.votes === 1)).toBe(true)
  expect(history![4].entries.filter(e => e.winner).map(e => e.name)).toEqual(["A"])
  const result = room.view(b).entries
  expect(result.find(e => e.champion)?.name).toBe("A")
  expect(result.find(e => e.name === "B")?.votes).toBe(1)
  expect(() => room.act(c, { type: "restart" })).toThrow()
  room.act(b, { type: "restart" })
  expect(room.phase).toBe("lobby")
  expect(room.view(b).host).toBe(true)
  room.join("D")
  room.act(b, { type: "start" })
  expect(room.round).toBe(1)
})

test("sem limite, só o anfitrião encerra entre rodadas e a revanche mantém a opção", () => {
  const room = new Room("TESTE")
  const [a, b, c] = ["A", "B", "C"].map(name => room.join(name))
  room.act(a, { type: "mode", mode: "vote" })
  expect(() => room.act(b, { type: "limit", unlimited: true })).toThrow()
  room.act(a, { type: "limit", unlimited: true })
  expect(room.view().unlimited).toBe(true)
  for (let i = 0; i < 7; i++) {
    room.act(a, { type: i ? "next" : "start" })
    expect(() => room.act(a, { type: "finish" })).toThrow()
    expect(() => room.act(a, { type: "limit", unlimited: false })).toThrow()
    for (const p of room.players) {
      room.act(p, { type: "play", cards: p.hand.slice(0, count(room.prompt!)).map(card => card.id) })
    }
    for (const p of room.players) {
      const target = i === 6 ? (p === c ? a : c) : (p === a ? b : a)
      room.act(p, { type: "vote", choice: room.entries.indexOf(target) })
    }
    expect(room.phase).toBe("result")
  }
  expect(() => room.act(b, { type: "finish" })).toThrow()
  room.act(a, { type: "finish" })
  expect(room.view().standings?.[0]).toEqual({ name: "A", points: 6 })
  expect(room.view().history).toHaveLength(7)
  room.act(a, { type: "restart" })
  expect(room.view()).toMatchObject({ phase: "play", round: 1, unlimited: true })
})

test("histórico do juiz inclui apenas respostas publicadas e preserva a escolha de cada juiz", () => {
  const room = new Room("TESTE", "judge")
  const [a,b,c] = ["A","B","C"].map(name => room.join(name))
  for (let i = 0; i < 7; i++) {
    room.act(a, { type: i ? "next" : "start" })
    for (const p of room.players) {
      if (p === room.judge) continue
      room.act(p, { type: "play", cards: p.hand.slice(0, count(room.prompt!)).map(card => card.id) })
    }
    const choice = room.entries.indexOf(room.judge === c ? b : c)
    room.act(room.judge!, { type: "vote", choice })
  }
  const history = room.view(a).history!
  expect(history.map(r => r.judge)).toEqual(["A","B","C","A","B","C","A"])
  expect(history.every(r => r.entries.length === 2 && r.entries.every(e => e.name !== r.judge))).toBe(true)
  expect(history.map(r => r.entries.find(e => e.winner)?.name)).toEqual(["C","C","B","C","C","B","C"])
  expect(() => room.act(b, { type: "restart" })).toThrow()
  room.act(a, { type: "restart" })
  expect(room.view(a)).toMatchObject({ code: "TESTE", mode: "judge", round: 1, phase: "play", judge: "A" })
  expect(room.players).toEqual([a, b, c])
  for (const p of room.players) {
    expect(p.points).toBe(0)
    expect(p.hand).toHaveLength(10)
    expect(p.answer).toHaveLength(0)
    expect(p.vote).toBeUndefined()
  }
  expect(() => room.act(a, { type: "restart" })).toThrow()
  c.points = 4
  for (const p of [b, c]) {
    room.act(p, { type: "play", cards: p.hand.slice(0, count(room.prompt!)).map(card => card.id) })
  }
  room.act(a, { type: "vote", choice: room.entries.indexOf(c) })
  expect(room.view(a).history).toHaveLength(1)
})

test("juiz alterna, só ele vota e a ordem das cartas é preservada", () => {
  const room = new Room("TESTE", "judge")
  const [a, b, c] = ["A", "B", "C"].map(n => room.join(n))
  room.act(a, { type: "start" })
  expect(room.judge).toBe(a)
  expect(room.view(a).prompt).toBe(room.view(b).prompt)
  expect(() => room.act(a, { type: "play", cards: [a.hand[0].id] })).toThrow()
  room.prompt = black[89]
  for (const p of [b, c]) {
    const cards = [p.hand[3], p.hand[0], p.hand[7]]
    expect(() => room.act(p, { type: "play", cards: Array(3).fill(cards[0].id) })).toThrow()
    room.act(p, { type: "play", cards: cards.map(c => c.id) })
    expect(p.answer).toEqual(cards)
  }
  expect(() => room.act(b, { type: "vote", choice: room.entries.indexOf(c) })).toThrow()
  room.act(a, { type: "vote", choice: room.entries.indexOf(b) })
  expect(b.points).toBe(1)
  room.act(a, { type: "next" })
  expect(room.judge).toBe(b)
  room.leave(a)
  expect(room.phase).toBe("lobby")
  expect(room.view(b).host).toBe(true)
})

test("TV mostra a carta comum no voto popular sem revelar mãos ou votos", () => {
  const room = new Room("TESTE")
  const [a,b,c] = ["A","B","C"].map(name => room.join(name))
  expect(room.view().mode).toBeUndefined()
  expect(() => room.act(a, { type: "start" })).toThrow("modo")
  expect(() => room.act(b, { type: "mode", mode: "judge" })).toThrow()
  room.act(a, { type: "mode", mode: "vote" })
  room.act(a, { type: "start" })
  expect(room.view().prompt).toBeTruthy()
  expect(room.view().hand).toBeUndefined()
  for (const player of [a,b,c]) {
    expect(room.view(player).prompt).toBe(room.prompt!.text)
    room.act(player, { type: "play", cards: player.hand.slice(0, count(room.prompt!)).map(c => c.id) })
  }
  room.act(a, { type: "vote", choice: room.entries.indexOf(b) })
  const screen = room.view()
  expect(screen.entries).toHaveLength(3)
  expect(screen.entries.every(e => e.prompt === screen.prompt)).toBe(true)
  expect(screen.entries.every(e => !e.mine && !e.name && e.votes === undefined)).toBe(true)
  expect(screen.history).toBeUndefined()
  expect(screen.voted).toBeUndefined()
})

function playAll(room: Room, players = room.players) {
  for (const p of players) {
    if (p !== room.judge && !p.answer.length)
      room.act(p, { type: "play", cards: p.hand.slice(0, count(room.prompt!)).map(c => c.id) })
  }
}

function drop(room: Room, player: Room["players"][number]) {
  player.online = false
  room.skip(player)
}

test("quem cai é pulado sem perder pontos nem mão e volta pelo apelido", () => {
  const room = new Room("TESTE", "vote")
  const [a, b, c, d] = ["A", "B", "C", "D"].map(n => room.join(n))
  room.act(a, { type: "start" })
  d.points = 3
  const hand = [...d.hand]
  expect(() => room.join("d")).toThrow("em uso")
  playAll(room, [a, b, c])
  expect(room.phase).toBe("play")
  drop(room, d)
  expect(room.phase).toBe("vote")
  expect(room.round).toBe(1)
  expect(room.entries).toHaveLength(3)
  for (const p of [a, b, c]) room.act(p, { type: "vote", choice: room.entries.indexOf(p === a ? b : a) })
  expect(room.phase).toBe("result")
  expect(room.join("d")).toBe(d)
  expect(d).toMatchObject({ points: 3, online: true, away: false, hand })
  room.act(a, { type: "next" })
  playAll(room, [a, b, c])
  expect(room.phase).toBe("play")
  playAll(room)
  expect(room.entries).toHaveLength(4)
})

test("quedas que deixam menos de três pausam a partida sem zerar o placar", () => {
  const room = new Room("TESTE", "vote")
  const [a, b, c] = ["A", "B", "C"].map(n => room.join(n))
  room.act(a, { type: "start" })
  a.points = 2
  drop(room, b)
  drop(room, c)
  playAll(room, [a])
  expect(room.phase).toBe("play")
  room.reconnect(b)
  playAll(room, [b])
  expect(room.phase).toBe("vote")
  room.act(a, { type: "vote", choice: room.entries.indexOf(b) })
  room.act(b, { type: "vote", choice: room.entries.indexOf(a) })
  expect(a.points).toBe(3)
  expect(() => room.act(a, { type: "next" })).toThrow("3 pessoas")
  room.join("Novo")
  room.act(a, { type: "next" })
  expect(room.round).toBe(2)
})

test("juiz ausente passa a vez sem repetir juízes", () => {
  for (const voting of [false, true]) {
    const room = new Room("TESTE", "judge")
    const [a, b, c, d] = ["A", "B", "C", "D"].map(n => room.join(n))
    room.act(a, { type: "start" })
    if (voting) playAll(room)
    drop(room, a)
    expect(room).toMatchObject({ phase: "play", round: 2 })
    expect(room.judge).toBe(b)
    drop(room, b)
    expect(room.judge).toBe(b)
    room.reconnect(a)
    expect(room.judge).toBe(c)
    playAll(room, [a, d])
    room.act(c, { type: "vote", choice: 0 })
    room.act(a, { type: "next" })
    expect(room.judge).toBe(d)
  }
})

test("anfitrião ausente cede o comando e o recupera ao voltar", () => {
  const room = new Room("TESTE", "vote", false, true)
  const [a, b] = ["A", "B"].map(n => room.join(n))
  for (const n of ["C", "D"]) room.join(n)
  room.act(a, { type: "favorHost" })
  drop(room, a)
  expect(room.view(b).host).toBe(true)
  expect(room.view().players.map(p => p.host)).toEqual([false, true, false, false])
  room.act(b, { type: "start" })
  room.reconnect(a)
  expect(room.view(a).host).toBe(true)
  expect(room.view(b).host).toBe(false)
})

test("novas pessoas entram em qualquer fase da partida", () => {
  const room = new Room("TESTE", "vote")
  const [a, b] = ["A", "B", "C"].map(n => room.join(n))
  room.act(a, { type: "start" })
  const d = room.join("D")
  expect(room.view(d).hand).toHaveLength(10)
  expect(new Set(room.players.flatMap(p => p.hand)).size).toBe(40)
  playAll(room)
  expect(room.entries).toHaveLength(4)
  const e = room.join("E")
  for (const p of room.players) room.act(p, { type: "vote", choice: room.entries.indexOf(p === a ? b : a) })
  expect(room.phase).toBe("result")
  const f = room.join("F")
  room.act(a, { type: "next" })
  for (const p of [e, f]) expect(p.hand).toHaveLength(10)
  for (let i = room.players.length; i < 12; i++) room.join("X" + i)
  expect(() => room.join("Extra")).toThrow("cheia")
})

test("sair e entrar com o mesmo apelido mantém os pontos da partida", () => {
  const room = new Room("TESTE", "vote")
  const [a, , , d] = ["A", "B", "C", "D"].map(n => room.join(n))
  room.act(a, { type: "start" })
  playAll(room)
  d.points = 2
  room.leave(d)
  expect(room.players).toHaveLength(3)
  const back = room.join("D")
  expect(back.points).toBe(2)
  expect(back.answer).toHaveLength(0)
  expect(back.hand).toHaveLength(10)
  expect(new Set(room.players.flatMap(p => p.hand)).size).toBe(40)
})

function setup(grace?: number) {
  const server = serve(0, grace)
  const connections: WebSocket[] = []
  function client(message: object) {
    const ws = new WebSocket("ws://localhost:" + server.port + "/ws")
    connections.push(ws)
    let token = ""
    ws.onopen = () => ws.send(JSON.stringify(message))
    function waitFor(phase: string, matches?: (state: ReturnType<Room["view"]>) => boolean) {
      return new Promise<any>((resolve, reject) => {
        ws.onmessage = event => {
          const msg = JSON.parse(event.data)
          if (msg.error) reject(Error(msg.error))
          if (msg.token) token = msg.token
          if (msg.state?.phase === phase && (!matches || matches(msg.state))) resolve({ ...msg.state, token })
        }
      })
    }
    return { ws, waitFor }
  }
  async function close() {
    for (const ws of connections) ws.close()
    await server.stop(true)
  }
  return { client, close, server }
}

test("três conexões entram por código e recuperam a mão após reconexão", async () => {
  const { client, close } = setup()
  try {
    const a = client({ type: "create", name: "A", mode: "vote", unlimited: true })
    const { code, unlimited } = await a.waitFor("lobby")
    expect(unlimited).toBe(true)
    const b = client({ type: "join", name: "B", code })
    await b.waitFor("lobby")
    const c = client({ type: "join", name: "C", code })
    await c.waitFor("lobby")
    const playing = b.waitFor("play")
    a.ws.send(JSON.stringify({ type: "start" }))
    const { hand, token } = await playing
    expect(hand).toHaveLength(10)
    b.ws.close()
    const back = client({ type: "resume", code, token })
    expect((await back.waitFor("play")).hand).toEqual(hand)
  } finally {
    await close()
  }
})

test("Smart TVs abrem o Party, preservam convites e podem sair sem redirecionamento", async () => {
  const { server, close } = setup()
  const open = (path: string, agent: string) => fetch(new URL(path, server.url), {
    headers: { "User-Agent": agent }, redirect: "manual",
  })
  try {
    for (const agent of ["SMART-TV; Linux; Tizen", "Web0S; Linux/SmartTV", "Android TV", "Android 9; AFTMM"]) {
      expect((await open("/", agent)).headers.get("location")).toBe("/party")
      expect((await open("/?sala=ABCDE", agent)).headers.get("location")).toBe("/party?sala=ABCDE")
      expect((await open("/party", agent)).status).toBe(200)
      expect((await open("/?home", agent)).status).toBe(200)
    }
    for (const agent of ["iPhone", "Linux; Android 14; Pixel 8", "Macintosh; Intel Mac OS X"]) {
      expect((await open("/", agent)).status).toBe(200)
    }
  } finally {
    await close()
  }
})

test("Party mostra a carta comum na TV e nos celulares durante a escolha e a votação", async () => {
  const { server, client, close } = setup()
  try {
    expect((await fetch(new URL("/party", server.url))).ok).toBe(true)
    const tv = client({ type: "screen" })
    const lobby = await tv.waitFor("lobby")
    expect(lobby.mode).toBeUndefined()
    expect(lobby.players).toHaveLength(0)
    expect(lobby.host).toBe(false)
    const denied = tv.waitFor("play")
    tv.ws.send(JSON.stringify({ type: "start" }))
    await expect(denied).rejects.toThrow("tela")
    const join = (name: string) => client({ type: "join", name, code: lobby.code })
    const host = join("Host")
    expect((await host.waitFor("lobby")).host).toBe(true)
    const mode = tv.waitFor("lobby", s => s.mode === "judge")
    host.ws.send(JSON.stringify({ type: "mode", mode: "judge" }))
    await mode
    const player = join("D")
    await player.waitFor("lobby")
    const other = join("E")
    await other.waitFor("lobby")
    const publicState = tv.waitFor("play")
    const privateState = player.waitFor("play")
    const otherState = other.waitFor("play")
    host.ws.send(JSON.stringify({ type: "start" }))
    const screen = await publicState
    expect(screen.prompt).toBeTruthy()
    expect(screen.hand).toBeUndefined()
    expect(screen.played).toBeUndefined()
    const hand = await privateState
    expect(hand.prompt).toBe(screen.prompt)
    const second = client({ type: "screen", code: lobby.code })
    expect((await second.waitFor("play")).players).toHaveLength(3)
    const voting = host.waitFor("vote")
    const publicVote = second.waitFor("vote")
    tv.ws.close()
    for (const [client, state] of [[player, hand], [other, await otherState]]) {
      client.ws.send(JSON.stringify({ type: "play", cards: state.hand.slice(0, state.count).map((c: { id: string }) => c.id) }))
    }
    expect((await voting).entries[0].prompt).toBe(screen.prompt)
    expect((await publicVote).entries[0].prompt).toBe(screen.prompt)
    second.ws.close()
  } finally {
    await close()
  }
})

test("queda longa mantém a vaga, pontos e mão, e o servidor responde ao ping", async () => {
  const { client, close } = setup(50)
  try {
    const a = client({ type: "create", name: "A", mode: "vote" })
    const { code } = await a.waitFor("lobby")
    for (const name of ["B", "C"]) await client({ type: "join", name, code }).waitFor("lobby")
    const d = client({ type: "join", name: "D", code })
    await d.waitFor("lobby")
    const playing = d.waitFor("play")
    a.ws.send(JSON.stringify({ type: "start" }))
    const { hand, token } = await playing
    const away = a.waitFor("play", s => s.players[3].away)
    d.ws.close()
    expect((await away).players).toHaveLength(4)
    const byName = client({ type: "join", name: "D", code })
    const back = await byName.waitFor("play")
    expect(back.hand).toEqual(hand)
    expect(back.players[3]).toMatchObject({ online: true, away: false })
    const awayAgain = a.waitFor("play", s => s.players[3].away)
    byName.ws.close()
    await awayAgain
    const resumed = client({ type: "resume", code, token })
    expect((await resumed.waitFor("play")).hand).toEqual(hand)
    const late = client({ type: "join", name: "E", code })
    expect((await late.waitFor("play")).hand).toHaveLength(10)
    const pong = new Promise(resolve => { resumed.ws.onmessage = e => resolve(JSON.parse(e.data)) })
    resumed.ws.send(JSON.stringify({ type: "ping" }))
    expect(await pong).toEqual({ pong: true })
  } finally {
    await close()
  }
})
