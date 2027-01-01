const app = document.querySelector("#app")
const status = document.querySelector("#status")
const dialog = document.querySelector("dialog")
document.querySelector("#rules").onclick = () => dialog.showModal()

const screenMode = location.pathname === "/party"
const invite = new URL(window.location.href).searchParams.get("sala")?.toUpperCase()
let invitedCode = /^[A-HJ-NP-Z2-9]{5}$/.test(invite ?? "") ? invite : ""
let socket, state, selected = [], joining = !!invitedCode
let inviteUrl, qr
let retryTimer, watchdog, replaced = false
const escape = text => String(text).replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;")
const send = message => {
  if (socket.readyState === WebSocket.OPEN) socket.send(JSON.stringify(message))
  else status.textContent = "Reconectando…"
}

function connect() {
  clearTimeout(retryTimer)
  clearTimeout(watchdog)
  const previous = socket
  const ws = socket = new WebSocket(location.origin.replace(/^http/, "ws") + "/ws")
  previous?.close()
  watchdog = setTimeout(connect, 8000)
  ws.onopen = () => {
    if (ws !== socket) return
    clearTimeout(watchdog)
    status.textContent = ""
    if (screenMode) {
      send({ type: "screen", code: state?.code ?? invite })
      return
    }
    const saved = JSON.parse(sessionStorage.getItem("room") || "null")
    if (saved && (!invitedCode || saved.code === invitedCode)) send({ type: "resume", ...saved })
  }
  ws.onmessage = event => {
    if (ws !== socket) return
    clearTimeout(watchdog)
    const data = JSON.parse(event.data)
    if (data.pong) return
    status.textContent = data.error || ""
    if (screenMode && (data.expired || data.left)) {
      clearTimeout(tvTimer)
      state = undefined
      if (data.left) location.replace("/?home")
      else app.innerHTML = '<section class="panel lobby"><h2>Sala indisponível</h2><a class="party-link" href="/party">Usar como tela</a></section>'
      return
    }
    if (data.token || data.screen) {
      if (data.token) sessionStorage.setItem("room", JSON.stringify({ token: data.token, code: data.code }))
      const url = new URL(data.publicUrl || window.location.origin)
      url.searchParams.set("sala", data.code)
      if (url.href !== inviteUrl?.href) qr = undefined
      inviteUrl = url
      if (data.screen) {
        history.replaceState(null, "", "/party?sala=" + data.code)
      } else if (invitedCode) {
        invitedCode = ""
        history.replaceState(null, "", window.location.pathname)
      }
    }
    if (data.left || data.expired) {
      sessionStorage.removeItem("room")
      if (state || data.left) home()
      state = undefined
      selected = []
    }
    if (data.state) {
      const next = data.state
      if (!screenMode && (state?.round !== next.round || next.played.length)) selected = [...next.played]
      else if (!screenMode) selected = selected.filter(id => next.hand.some(c => c.id === id))
      const changed = state?.phase !== next.phase || next.round !== state?.round
      if (changed && screenMode) {
        clearTimeout(tvTimer)
        tvTimer = undefined
        tvPage = 0
      }
      state = next
      render()
      if (changed) window.scrollTo(0, 0)
    }
  }
  ws.onclose = event => {
    if (ws !== socket) return
    clearTimeout(watchdog)
    if (event.code === 4001) {
      replaced = true
      sessionStorage.removeItem("room")
      status.textContent = "Sala aberta em outra aba. Recarregue para voltar ao início."
      return
    }
    status.textContent = state && !screenMode ? "Reconectando… Sua vaga e seus pontos estão guardados." : "Reconectando…"
    retryTimer = setTimeout(connect, 1200)
  }
}

// O navegador suspende a página em segundo plano, e a conexão pode morrer sem aviso.
// Ao voltar, reconecta na hora ou confirma que o servidor ainda responde.
function checkConnection() {
  if (replaced || document.hidden || socket.readyState === WebSocket.CONNECTING) return
  if (socket.readyState !== WebSocket.OPEN) return connect()
  send({ type: "ping" })
  clearTimeout(watchdog)
  watchdog = setTimeout(connect, 4000)
}

const art = `<svg class="art" viewBox="0 0 470 205" fill="none" stroke="currentColor" stroke-width="5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
  <ellipse cx="224" cy="184" rx="152" ry="9" fill="#19171c" opacity=".13" stroke="none"/>
  <path d="M127 110Q78 141 61 97m278 8q51 12 57-47M170 151l-29 30h-24m76-28 12 30h20m53-28-6 27h-21m60-26 31 22 18-7"/>
  <g transform="rotate(-13 175 94)">
    <rect x="114" y="24" width="124" height="141" rx="13" fill="currentColor"/>
    <rect x="109" y="19" width="124" height="141" rx="13" fill="white"/>
    <path d="M137 76q9-21 19 0m25 0q10-21 19 0"/>
    <path d="M136 94q34 12 67 0c-7 49-58 49-67 0Z" fill="currentColor"/>
    <path d="M151 121q17-18 37 0-18 17-37 0" fill="#ff92a7" stroke="none"/>
  </g>
  <g transform="rotate(12 284 91)">
    <rect x="231" y="16" width="124" height="144" rx="13" fill="white"/>
    <rect x="226" y="11" width="124" height="144" rx="13" fill="currentColor"/>
    <g stroke="white"><path d="m251 63 17 8-17 6m69-14-17 8 17 6m-62 24q28 26 56-3"/></g>
  </g>
  <path d="m70 20 6 21 18 6-18 5-6 21-6-21-20-5 20-6Z M395 123l5 15 15 5-15 5-5 16-5-16-15-5 15-5Z" fill="#ffdb50" stroke-width="3"/>
  <path d="m365 33 11-16m1 28 19-7M45 137l-13 9m23 1-7 16" stroke="#6a42e9"/>
</svg>`

function home(name = "") {
  app.innerHTML = `<section class="home">
    <div class="hero">
      ${art}
      <h1>Cartas Contra<br>a <em>Humanidade</em></h1>
      <p>Complete a frase. Perca os amigos.</p>
      <div class="expansion">
        <svg width="42" height="30" viewBox="0 0 42 30" aria-hidden="true">
          <rect x="1" y="1" width="40" height="28" rx="4" fill="#20b866" stroke="currentColor" stroke-width="2"/>
          <path d="M5 15 21 4 37 15 21 26Z" fill="#ffdc55"/>
          <circle cx="21" cy="15" r="7" fill="#31269b"/>
          <path d="M14.4 13q7 0 13 5" stroke="white" stroke-width="1.6" fill="none"/>
        </svg>
        <span><strong>50 cartas exclusivas</strong> e extremamente brasileiras.</span>
      </div>
    </div>
    <form class="panel" id="entry">
      <div class="tabs">
        <button type="button" data-tab="create" aria-pressed="${!joining}">Criar sala</button>
        <button type="button" data-tab="join" aria-pressed="${joining}">Entrar com código</button>
      </div>
      <label>Seu apelido<input autocomplete="nickname" name="name" maxlength="20" required placeholder="Como vão te chamar?"></label>
      ${joining ? `<label>Código da sala<input name="code" value="${invitedCode}" maxlength="5" minlength="5" required autocapitalize="characters" placeholder="ABCDE"></label>` :
        `<fieldset><legend>Modo de jogo</legend>
          <label class="mode"><input type="radio" name="mode" value="vote" checked><span>Voto popular<small>Uma frase para todos. Todos votam.</small></span></label>
          <label class="mode"><input type="radio" name="mode" value="judge"><span>Juiz da rodada<small>Uma frase para todos. O juiz decide.</small></span></label>
        </fieldset>
        <label class="mode"><input type="checkbox" name="unlimited">Sem limite de pontos</label>`}
      <button class="primary">${joining ? "Entrar na sala" : "Criar sala"} <span>→</span></button>
      ${joining ? '<button type="submit" name="screen" formnovalidate>Usar como tela</button>' :
        '<a class="party-link" href="/party">Usar como tela</a>'}
    </form>
  </section>`
  const form = app.querySelector("form")
  form.elements.name.value = name || localStorage.getItem("name") || ""
  if (joining && invitedCode) form.elements.name.focus()
  form.onsubmit = event => {
    event.preventDefault()
    if (event.submitter?.name === "screen") {
      const code = form.elements.code
      if (code.reportValidity()) location.assign("/party?sala=" + encodeURIComponent(code.value.trim().toUpperCase()))
      return
    }
    const values = Object.fromEntries(new FormData(form))
    localStorage.setItem("name", values.name.trim())
    send({ type: joining ? "join" : "create", ...values, unlimited: values.unlimited === "on", code: values.code?.trim().toUpperCase() })
  }
}

function combination(prompt, answers) {
  const parts = prompt.split("___")
  if (parts.length === 1) return escape(prompt) + answers.map(a => `<mark>${escape(a)}</mark>`).join("")
  return parts.map((part, i) => escape(part) + (i === parts.length - 1 ? "" :
    answers[i] ? `<u>${escape(answers[i].replace(/\.$/, ""))}</u>` : "_____")).join("")
}

function table() {
  const { phase, host, players, judge, name, prompt, hand, count, played, entries, voted } = state
  const missing = 3 - players.filter(p => !p.away).length
  const shortage = missing > 0 && phase !== "lobby" ?
    `<p role="status"><b>${missing === 1 ? "Falta 1 pessoa" : `Faltam ${missing} pessoas`} para continuar.</b> Quem caiu pode voltar com o mesmo apelido, e novas pessoas podem entrar pelo código ${state.code}.</p>` : ""
  const pending = []
  if (!state.mode) pending.push("Escolha o modo de jogo acima.")
  if (missing > 0) pending.push(missing === 1 ? "Falta 1 jogador." : `Faltam ${missing} jogadores.`)
  if (phase === "lobby") return `<h2>Chame a galera</h2>
    <p>Escaneie o QR Code ou use o código da sala.</p>
    <div class="invite">
      <div id="qr" role="img" aria-label="QR Code para entrar na sala ${state.code}">${qr || ""}</div>
      <div class="invite-actions">
        ${screenMode ? `<strong class="code">${state.code}</strong>` :
          `<button class="code" data-action="copy">${state.code} <small>Copiar código</small></button>
          <button data-action="share">Compartilhar link</button>`}
      </div>
    </div>
    <p>De 3 a 12 pessoas · ${state.unlimited ? "Sem limite de pontos" : "Vitória aos 5 pontos"}</p>
    ${host && state.party ? `<strong>Escolha o modo de jogo</strong><div class="tabs" aria-label="Modo de jogo">
      <button data-mode="vote" aria-pressed="${state.mode === "vote"}">Voto popular</button>
      <button data-mode="judge" aria-pressed="${state.mode === "judge"}">Juiz da rodada</button>
    </div>` : ""}
    ${host ? `<label class="mode"><input type="checkbox" name="unlimited" ${state.unlimited ? "checked" : ""}>Sem limite de pontos</label>
      <p role="status"><b>${players.length} de 12 jogadores</b>${pending.length ? `<br>${pending.join(" ")}` : " · Tudo pronto!"}</p>
      <button class="primary" data-action="start" ${pending.length ? "disabled" : ""}>Começar partida →</button>` :
      !players.length ? "A primeira pessoa a entrar será anfitriã." :
      !state.mode ? `Aguardando ${escape(players.find(p => p.host).name)} escolher o modo no celular…` : "Aguardando o início da partida…"}`
  if (phase === "play") {
    if (screenMode) {
      const ready = players.filter(p => p.ready).length
      return `<div class="black">${escape(prompt)}</div>
        <h3>${ready} de ${players.filter(p => p.name !== judge && (p.ready || !p.away)).length} respostas enviadas</h3>${shortage}`
    }
    const answers = selected.map(id => hand.find(c => c.id === id).text)
    const question = `<div class="black">${combination(prompt, answers)}</div>`
    if (judge === name || played.length) return question + `<h3>${judge === name ? "Você é o juiz" : "Resposta enviada!"}</h3>Aguardando as outras respostas…${shortage}`
    return question + `<div class="row"><b>Escolha ${count} carta${count > 1 ? "s em ordem" : ""}</b>
      <button class="primary" data-action="play" ${selected.length === count ? "" : "disabled"}>Enviar (${selected.length}/${count})</button></div>
      <div class="hand">${hand.map(c => {
        const index = selected.indexOf(c.id)
        return `<button data-card="${c.id}" aria-pressed="${index >= 0}">${escape(c.text)}<small>${index >= 0 ? index + 1 : "CCH"}</small></button>`
      }).join("")}</div>`
  }
  const voting = phase === "vote"
  const canVote = !screenMode && voting && (!judge || judge === name) && voted === undefined
  const winners = entries.filter(e => e.winner)
  const won = winners.some(e => e.mine)
  const title = voting ? canVote ? "Escolha a melhor" : judge ? "O juiz está escolhendo…" : screenMode ? "Vote pelo celular" : "Voto enviado!" :
    won ? "Você venceu a rodada!" : "Rodada de " + winners.map(e => escape(e.name)).join(" e ")
  const result = !voting && state.mode === "vote"
  let heading = `<h2>${title}</h2>`
  if (result) {
    const names = new Intl.ListFormat("pt-BR").format([
      ...(won ? ["Você"] : []),
      ...winners.filter(e => !e.mine).map(e => escape(e.name)),
    ])
    const tied = winners.length > 1
    const headline = tied ? `${names} venceram a rodada!` : `${names} venceu a rodada!`
    const votes = winners[0].votes
    heading = `<div class="verdict${won ? " personal" : ""}" role="status">
      <strong>🏆 ${tied ? "Empate na rodada" : "Voto popular"}</strong>
      <h2>${headline}</h2>
      <p>${votes} ${votes === 1 ? "voto" : "votos"} · ${won ? "Você ganhou 1 ponto!" : tied ? "+1 ponto para cada líder da rodada" : "+1 ponto"}</p>
    </div>`
  }
  const ordered = result ? entries.toSorted((a, b) => b.votes - a.votes) : entries
  return `${heading}
    <div class="entries">${ordered.map((e, i) => voting && e.mine ? "" : `<${screenMode ? "div" : `button data-choice="${i}" ${canVote ? "" : "disabled"}`} class="black ${e.winner ? "winner" : ""}">
      ${!voting && e.winner && (result || e.mine) ? `<span class="ribbon">★ ${e.mine ? "Sua resposta" : escape(e.name)} · +1 ponto</span>` : ""}
      ${combination(e.prompt, e.answers)}
      <small>${voting ? voted === i ? "Seu voto" : canVote ? "Escolher →" : "" :
        judge ? (e.winner ? "★ " : "") + escape(e.name) :
        (e.winner ? "Resposta vencedora" : escape(e.name)) + " · " + e.votes + (e.votes === 1 ? " voto" : " votos")}</small>
    </${screenMode ? "div" : "button"}>`).join("")}</div>
    ${shortage}
    ${phase === "result" ? host ? `<div class="round-actions">
      ${state.unlimited ? '<button data-action="finish">Encerrar partida</button>' : ""}
      <button class="primary" data-action="next" ${missing > 0 ? "disabled" : ""}>Próxima rodada →</button>
    </div>` : "Aguardando a próxima rodada…" : ""}`
}

function finale() {
  const { name, standings, history } = state
  const champions = standings.filter(p => p.points === standings[0].points)
  const won = champions.some(p => p.name === name)
  const names = new Intl.ListFormat("pt-BR").format([
    ...(won ? ["Você"] : []),
    ...champions.filter(p => p.name !== name).map(p => escape(p.name)),
  ])
  const total = history.reduce((n, r) => n + r.entries.length, 0)
  const leave = screenMode ? "" : '<button data-action="leave">Voltar ao início</button>'
  return `<section class="finale">
    <div class="row finish-bar"><strong>Fim de partida · ${state.code}</strong>
      ${leave}</div>
    <div class="celebration">
      <div>
        <svg viewBox="0 0 240 150" aria-hidden="true" fill="#ffdc55" stroke="#19171c" stroke-width="5" stroke-linejoin="round">
          <path d="M90 33H49Q50 79 98 77M150 33H191Q190 79 142 77" fill="none" stroke="#ffdc55" stroke-width="10"/>
          <path d="M111 85h18v30h-18zM82 133l9-20h58l9 20z"/>
          <path d="M74 18h92q-2 79-46 79T74 18Z"/>
          <path d="m120 32 7 14 16 3-12 11 3 16-14-8-14 8 3-16-12-11 16-3Z" fill="#19171c" stroke="none"/>
          <path d="m24 73 5 13 13 5-13 5-5 13-5-13-13-5 13-5zM207 8l4 10 10 4-10 4-4 10-4-10-10-4 10-4z" stroke="none"/>
          <path d="m23 21 11 12m168 65 15-10M60 113l-8 14" stroke="#ffaecb" stroke-width="8"/>
        </svg>
        <h1>${names} ${champions.length > 1 ? "venceram" : "venceu"}<br><em>a partida!</em></h1>
        <p>${history.length} rodadas · ${total} frases publicadas</p>
        ${screenMode ? "" : '<button data-action="restart" hidden>Jogar novamente ↻</button>'}
      </div>
      <div class="panel scoreboard"><h2>Placar final</h2>
        ${standings.map(p => {
          const rank = standings.findIndex(other => other.points === p.points) + 1
          return `<div class="row rank${rank === 1 ? " champion" : ""}"><strong>${rank}º</strong>
            <span>${escape(p.name)}${p.name === name ? " (você)" : ""}</span>
            <b>${p.points} ${p.points === 1 ? "ponto" : "pontos"}</b></div>`
        }).join("")}
      </div>
    </div>
    <section class="recap winners-only">
      <div class="row"><h2>Frases da partida</h2>
        ${screenMode ? "" : `<div class="tabs">
          <button data-filter="winners" aria-pressed="true">★ Vencedoras</button>
          <button data-filter="all" aria-pressed="false">Todas</button>
        </div>`}
      </div>
      ${history.map(r => `<section class="round">
        <h3>Rodada ${r.round}${r.judge ? " · Juiz: " + escape(r.judge) : ""}${r.entries.some(e => e.winner) ? "" : " · Sem resultado"}</h3>
        <div class="entries">${r.entries.toSorted((a,b) => Number(b.winner) - Number(a.winner)).map(e => `
          <div class="black ${e.winner ? "winner" : ""}">
            <div class="byline">${e.winner ? "★ Vencedora · " : ""}${escape(e.name)}${e.name === name ? " (você)" : ""}
            ${!r.judge && e.votes !== undefined ? " · " + e.votes + (e.votes === 1 ? " voto" : " votos") : ""}</div>
            ${combination(e.prompt, e.answers)}
          </div>`).join("")}</div>
      </section>`).join("")}
    </section>
    ${leave}
  </section>`
}

async function showInvite(container) {
  try {
    const { renderSVG } = await import("/uqr.js")
    if (!container.isConnected) return
    qr = renderSVG(inviteUrl.href, { border: 4 })
    container.innerHTML = qr
  } catch {
    container.textContent = "QR Code indisponível. Use o código da sala."
  }
}

let tvPage = 0
let tvTimer

function fitTV() {
  const board = app.firstElementChild
  if (!board) return
  const scale = Math.min(1, (app.clientWidth - 18) / board.scrollWidth, (app.clientHeight - 18) / board.scrollHeight)
  board.style.transform = `translate(-50%, -50%) scale(${scale})`
}

function paginateTV() {
  const board = app.firstElementChild
  board.querySelector(".page-count")?.remove()
  const recap = board.querySelector(".recap")
  const groups = recap ? [...recap.querySelectorAll(".round")] : [board]
  const pages = []
  const size = window.innerWidth >= window.innerHeight ? 6 : 3
  for (const group of groups) {
    const cards = [...group.querySelectorAll(".entries .black")]
    const visible = recap?.classList.contains("winners-only") ? cards.filter(card => card.classList.contains("winner")) : cards
    for (let i = 0; i < visible.length; i += size) {
      pages.push({ group, cards: visible.slice(i, i + size) })
    }
  }
  if (recap) pages.unshift({ group: board.querySelector(".celebration"), cards: [] })
  if (pages.length < 2) {
    clearTimeout(tvTimer)
    tvTimer = undefined
  }
  if (!pages.length) return fitTV()

  const counter = document.createElement("span")
  counter.className = "page-count"
  if (pages.length > 1) board.querySelector(".finish-bar, article").append(counter)
  const cards = board.querySelectorAll(".entries .black")
  tvPage %= pages.length
  const page = pages[tvPage]
  if (recap) {
    board.querySelector(".celebration").hidden = tvPage !== 0
    recap.hidden = tvPage === 0
    for (const group of groups) group.hidden = page.group !== group
  }
  for (const card of cards) card.hidden = !page.cards.includes(card)
  counter.textContent = `${tvPage + 1} / ${pages.length}`
  fitTV()
  if (pages.length > 1 && !tvTimer) {
    tvTimer = setTimeout(() => {
      tvTimer = undefined
      tvPage++
      paginateTV()
    }, 9000)
  }
}

function render() {
  if (state.phase === "end") {
    if (!app.querySelector(".finale")) {
      app.innerHTML = finale()
      if (screenMode) paginateTV()
    }
    if (!screenMode) app.querySelector('[data-action="restart"]').hidden = !state.host
    return
  }
  app.innerHTML = `<section class="room">
    <aside class="panel">
      <div class="row"><b>Sala ${state.code}</b>${screenMode ? "" : '<button class="plain" data-action="leave">Sair</button>'}</div>
      <h3>${!state.mode ? "Modo a definir" : state.mode === "vote" ? "Voto popular" : "Juiz da rodada"}</h3>
      <p>${state.round ? "Rodada " + state.round + (state.unlimited ? " · Sem limite" : " · 5 pontos") : state.players.length + " de 12 pessoas"}</p>
      ${state.dev ? `<fieldset><legend>Desenvolvimento</legend>
        ${state.phase === "lobby" ? `<button data-action="addBot" ${state.players.length >= 12 ? "disabled" : ""}>+ Adicionar bot</button>` : ""}
        <button data-action="favorHost" aria-pressed="${state.dev.favorHost}">${state.dev.favorHost ? "✓ " : ""}Votar em mim</button>
      </fieldset>` : ""}
      ${state.players.map(p => `<div class="row person"><span>${escape(p.name)}${p.bot ? " (bot)" : p.name === state.name ? " (você)" : ""}
        <small>${!p.online ? p.away ? "Ausente" : "Reconectando…" : p.name === state.judge ? "Juiz" : p.ready ? "✓ Pronto" : p.host ? "Anfitrião" : ""}</small></span><b>${p.points}</b></div>`).join("")}
      ${state.phase === "lobby" ? "" : `<div class="corner">
        <div id="qr" role="img" aria-label="QR Code para entrar na sala ${state.code}">${qr || ""}</div>
        <div><strong>${state.code}</strong><small>Entre ou volte à partida</small></div>
      </div>`}
    </aside>
    <article class="panel ${state.phase}">${table()}</article>
  </section>`
  if (screenMode) paginateTV()
  if (!qr) showInvite(app.querySelector("#qr"))
}

app.onchange = event => {
  if (state?.host && event.target.name === "unlimited") {
    send({ type: "limit", unlimited: event.target.checked })
  }
}

app.onclick = async event => {
  const button = event.target.closest("button")
  if (!button) return
  const { tab, action, card, choice, filter, mode } = button.dataset
  if (mode) send({ type: "mode", mode })
  else if (filter) {
    app.querySelector(".recap").classList.toggle("winners-only", filter === "winners")
    for (const option of app.querySelectorAll("[data-filter]")) {
      option.setAttribute("aria-pressed", String(option === button))
    }
  } else if (tab) {
    status.textContent = ""
    joining = tab === "join"
    home(app.querySelector("input").value)
  } else if (card) {
    if (selected.includes(card)) selected = selected.filter(id => id !== card)
    else if (selected.length < state.count) selected.push(card)
    else selected[selected.length - 1] = card
    render()
  } else if (choice !== undefined) send({ type: "vote", choice: Number(choice) })
  else if (action === "share") {
    const url = inviteUrl.href
    if (navigator.share) {
      try {
        await navigator.share({ title: "Cartas Contra a Humanidade", url })
        return
      } catch (error) {
        if (error.name === "AbortError") return
      }
    }
    try {
      await navigator.clipboard.writeText(url)
      button.textContent = "Link copiado!"
      setTimeout(() => { button.textContent = "Compartilhar link" }, 2000)
    } catch {
      window.prompt("Copie o link da sala", url)
    }
  } else if (action === "copy") {
    try {
      await navigator.clipboard.writeText(state.code)
      button.querySelector("small").textContent = "Copiado!"
    } catch {
      status.textContent = "Copie o código da sala: " + state.code
    }
  } else if (action) send({ type: action, cards: selected })
}

if (screenMode) {
  document.body.classList.add("party")
  for (const link of document.querySelectorAll("footer a")) link.removeAttribute("href")
  window.addEventListener("resize", () => {
    if (state) paginateTV()
  })
  app.textContent = "Conectando a TV…"
} else home()
connect()
document.addEventListener("visibilitychange", checkConnection)
window.addEventListener("pageshow", event => {
  if (event.persisted) checkConnection()
})
window.addEventListener("online", checkConnection)
setInterval(() => {
  if (socket.readyState === WebSocket.OPEN) checkConnection()
}, 20000)
