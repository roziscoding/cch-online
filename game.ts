import black from "./black.json"
import white from "./white.json"

type Prompt = (typeof black)[number]
type Card = (typeof white)[number]
type PublishedRound = {
  round: number
  judge?: string
  entries: {
    name: string
    prompt: string
    answers: string[]
    votes?: number
    winner: boolean
  }[]
}
export type Mode = "vote" | "judge"
export type Action = { type: string; cards?: string[]; choice?: number; mode?: Mode; unlimited?: boolean }

export class Player {
  readonly token = crypto.randomUUID()
  hand: Card[] = []
  answer: Card[] = []
  vote?: number
  points = 0
  online = true
  /** Caiu há tempo suficiente para a partida seguir sem esperar. A vaga continua guardada. */
  away = false

  constructor(readonly name: string, readonly bot = false) {}
}

function shuffle<T>(items: T[]) {
  for (let i = items.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1))
    ;[items[i], items[j]] = [items[j], items[i]]
  }
  return items
}

export function count(prompt: Prompt) {
  return prompt.pick ?? (prompt.blanks || 1)
}

export class Room {
  players: Player[] = []
  phase: "lobby" | "play" | "vote" | "result" | "end" = "lobby"
  round = 0
  prompt?: Prompt
  judge?: Player
  entries: Player[] = []
  winners: Player[] = []
  private history: PublishedRound[] = []
  private standings: { name: string; points: number }[] = []
  private prompts: Prompt[] = []
  private deck: Card[] = []
  private favorHost = false
  private lastJudge?: Player
  /** Quem saiu por vontade própria e ainda pode voltar com os pontos. */
  private departed: Player[] = []

  readonly party: boolean

  constructor(readonly code: string, public mode?: Mode, public unlimited = false, private readonly dev = false) {
    this.party = !mode
  }

  get host(): Player | undefined {
    return this.players.find(p => !p.bot && !p.away) ?? this.players[0]
  }

  private get active() {
    return this.players.filter(p => !p.away)
  }

  join(name: string, bot = false) {
    if (!name || name.length > 20) throw Error("Use um apelido de até 20 caracteres.")
    const sameName = (p: Player) => p.name.toLowerCase() === name.toLowerCase()
    const existing = this.players.find(sameName)
    if (existing) {
      if (existing.online) throw Error("Esse apelido já está em uso. Se for você, tente de novo em instantes.")
      this.reconnect(existing)
      return existing
    }
    if (this.players.length >= 12) throw Error("A sala está cheia.")
    const player = this.departed.find(sameName) ?? new Player(name, bot)
    this.departed = this.departed.filter(p => p !== player)
    this.players.push(player)
    if (this.phase === "play") this.deal(player)
    this.reconnect(player)
    return player
  }

  reconnect(player: Player) {
    player.online = true
    player.away = false
    this.advance()
  }

  /** Segue a partida sem esperar por quem caiu, mantendo vaga, mão e pontos. */
  skip(player: Player) {
    player.away = true
    this.advance()
  }

  leave(player: Player) {
    if (player === this.lastJudge) this.lastJudge = this.players[this.players.indexOf(player) - 1]
    if (this.phase !== "lobby" && !player.bot) {
      this.departed.push(player)
      player.hand = []
      if (!this.entries.includes(player)) player.answer = []
    }
    this.players = this.players.filter(p => p !== player)
    if (this.players[0]?.bot) {
      const next = this.players.findIndex(p => !p.bot)
      if (next < 0) this.players = []
      else this.players.unshift(...this.players.splice(next, 1))
    }
    if (!this.players.length) this.favorHost = false
    if (this.phase === "lobby" || (this.phase === "end" && this.players.length)) return
    if (this.players.length < 3) {
      this.reset()
    } else if (this.phase !== "result") {
      this.beginRound()
    }
  }

  private reset() {
    this.phase = "lobby"
    this.round = 0
    this.history = []
    this.standings = []
    this.prompts = []
    this.deck = []
    this.entries = []
    this.winners = []
    this.judge = undefined
    this.lastJudge = undefined
    this.departed = []
    this.prompt = undefined
    for (const p of this.players) {
      p.points = 0
      p.hand = []
      p.answer = []
      p.vote = undefined
    }
  }

  private beginRound() {
    this.round++
    this.phase = "play"
    this.entries = []
    this.winners = []
    if (this.mode === "judge") {
      const next = this.players.indexOf(this.lastJudge!) + 1
      const order = [...this.players.slice(next), ...this.players.slice(0, next)]
      this.judge = this.lastJudge = order.find(p => !p.away) ?? order[0]
    }
    if (!this.prompts.length) this.prompts = shuffle([...black])
    this.prompt = this.prompts.pop()!
    for (const p of [...this.players, ...this.departed]) {
      p.vote = undefined
      p.hand = p.hand.filter(c => !p.answer.includes(c))
      p.answer = []
    }
    for (const p of this.players) this.deal(p)
    for (const p of this.players) {
      if (!p.bot || p === this.judge) continue
      const cards = shuffle([...p.hand]).slice(0, count(this.prompt)).map(c => c.id)
      this.act(p, { type: "play", cards })
    }
  }

  private deal(p: Player) {
    while (p.hand.length < 10) {
      if (!this.deck.length) {
        const held = new Set(this.players.flatMap(p => p.hand))
        this.deck = shuffle(white.filter(c => !held.has(c)))
      }
      p.hand.push(this.deck.pop()!)
    }
  }

  /** Avança a fase quando ninguém presente falta jogar ou votar. */
  private advance() {
    if (this.phase !== "play" && this.phase !== "vote") return
    if (this.judge?.away) {
      if (this.active.length >= 3) this.beginRound()
      return
    }
    if (this.phase === "play") {
      const participants = this.players.filter(p => p !== this.judge)
      const answered = participants.filter(p => p.answer.length)
      if (answered.length >= 2 && participants.every(p => p.away || p.answer.length)) this.openVoting(answered)
      return
    }
    const voters = this.judge ? [this.judge] : this.active
    if (voters.length && voters.every(p => p.vote !== undefined)) this.score()
  }

  private openVoting(answered: Player[]) {
    this.entries = shuffle(answered)
    this.history.push({
      round: this.round,
      judge: this.judge?.name,
      entries: this.entries.map(player => ({
        name: player.name, prompt: this.prompt!.text,
        answers: player.answer.map(card => card.text), winner: false,
      })),
    })
    this.phase = "vote"
    for (const bot of this.players) {
      if (!bot.bot || (this.judge && bot !== this.judge)) continue
      const options = this.entries.filter(entry => entry !== bot)
      const favorite = this.favorHost && options.find(entry => entry === this.host)
      const target = favorite || options[Math.floor(Math.random() * options.length)]
      this.act(bot, { type: "vote", choice: this.entries.indexOf(target) })
    }
  }

  private score() {
    const scores = this.entries.map((_, i) => this.players.filter(player => player.vote === i).length)
    const high = Math.max(...scores)
    this.winners = this.entries.filter((_, i) => scores[i] === high)
    this.history.at(-1)!.entries.forEach((entry, i) => {
      entry.votes = scores[i]
      entry.winner = entry.votes === high
    })
    for (const winner of this.winners) winner.points++
    if (!this.unlimited && this.winners.some(w => w.points >= 5)) this.finish()
    else this.phase = "result"
  }

  private finish() {
    this.phase = "end"
    this.standings = this.players.map(p => ({ name: p.name, points: p.points }))
      .sort((a, b) => b.points - a.points)
  }

  act(p: Player, action: Action) {
    const { type, cards, choice } = action
    if (!this.players.includes(p)) throw Error("Você saiu da sala.")
    const host = this.host
    if (this.dev && p === host) {
      if (type === "addBot" && this.phase === "lobby") {
        const names = shuffle(["Bia", "Zeca", "Léo", "Nina", "Duda", "Rafa", "Lia", "Juca", "Malu", "Nico", "Beto", "Gabi"])
        const name = names.find(n => !this.players.some(p => p.name.toLowerCase() === n.toLowerCase()))
        if (!name) throw Error("A sala está cheia.")
        this.join(name, true)
        return
      }
      if (type === "favorHost") {
        this.favorHost = !this.favorHost
        return
      }
    }
    if (type === "limit" && this.phase === "lobby" && p === host && typeof action.unlimited === "boolean") {
      this.unlimited = action.unlimited
      return
    }
    if (type === "finish" && this.unlimited && this.phase === "result" && p === host) {
      this.finish()
      return
    }
    if (type === "mode" && this.party && this.phase === "lobby" && p === host &&
        (action.mode === "vote" || action.mode === "judge")) {
      this.mode = action.mode
      return
    }
    if (type === "start" || type === "next" || type === "restart") {
      const expected = { start: "lobby", next: "result", restart: "end" }[type]
      if (this.phase !== expected || p !== host) throw Error("Aguarde quem criou a sala.")
      if (!this.mode) throw Error("Escolha o modo de jogo antes de começar.")
      if (type === "restart") this.reset()
      if (this.active.length < 3) {
        if (type === "restart") return
        throw Error("Aguarde pelo menos 3 pessoas conectadas.")
      }
      this.beginRound()
      return
    }
    if (type === "play" && this.phase === "play" && p !== this.judge && !p.answer.length) {
      if (!Array.isArray(cards) || cards.length !== count(this.prompt!) || new Set(cards).size !== cards.length)
        throw Error("Confira a quantidade de cartas.")
      p.answer = cards.map(id => {
        const card = p.hand.find(c => c.id === id)
        if (!card) throw Error("Escolha uma carta da sua mão.")
        return card
      })
      this.advance()
      return
    }
    if (type === "vote" && this.phase === "vote" && p.vote === undefined && (!this.judge || p === this.judge)) {
      if (typeof choice !== "number" || !Number.isInteger(choice) || !this.entries[choice] || this.entries[choice] === p)
        throw Error("Escolha uma resposta de outra pessoa.")
      p.vote = choice
      this.advance()
      return
    }
    throw Error("Essa ação não está disponível agora.")
  }

  view(me?: Player) {
    const reveal = this.phase === "result" || this.phase === "end"
    return {
      code: this.code, mode: this.mode, unlimited: this.unlimited, phase: this.phase, round: this.round,
      history: this.phase === "end" ? this.history : undefined,
      standings: this.phase === "end" ? this.standings : undefined,
      party: this.party, name: me?.name, host: !!me && me === this.host, judge: this.judge?.name,
      dev: this.dev && me && me === this.host ? { favorHost: this.favorHost } : undefined,
      players: this.players.map(p => ({
        name: p.name, points: p.points, online: p.online, away: p.away, host: p === this.host, bot: p.bot || undefined,
        ready: this.phase === "play" ? !!p.answer.length : this.phase === "vote" && p.vote !== undefined,
      })),
      prompt: this.prompt?.text,
      ...(me && {
        count: this.prompt && count(this.prompt),
        hand: this.phase === "play" && me !== this.judge ? me.hand : [],
        played: me.answer.map(c => c.id), voted: me.vote,
      }),
      entries: this.entries.map((p, i) => ({
        prompt: this.prompt!.text, answers: p.answer.map(c => c.text), mine: p === me,
        name: reveal ? p.name : undefined,
        votes: reveal ? this.history.at(-1)!.entries[i].votes : undefined,
        champion: this.phase === "end" && this.standings.some(s => s.name === p.name && s.points === this.standings[0].points),
        winner: this.winners.includes(p),
      })),
    }
  }
}
