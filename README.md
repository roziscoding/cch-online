<p align="center">
  <img src="docs/banner.svg" width="100%" alt="Cartas Contra a Humanidade">
</p>

<h3 align="center">Complete a frase. Perca os amigos.</h3>

<p align="center">
  <strong>3 a 12 pessoas</strong> · 600 cartas em português · 18+ · Sem cadastro
</p>

<p align="center">
  <a href="#como-jogar">Como jogar</a> ·
  <a href="#modo-party">Modo Party</a> ·
  <a href="#rodar-localmente">Rodar localmente</a> ·
  <a href="#deploy">Deploy</a> ·
  <a href="#baralho-e-créditos">Baralho e créditos</a>
</p>

Cada pessoa joga no próprio celular. Dá para reunir a turma em volta da TV ou mandar o link da sala para quem está longe. O jogo roda no navegador, sem instalar aplicativo.

## Como jogar

1. Crie uma sala, escolha o modo e compartilhe o link, o QR Code ou o código de cinco caracteres.
2. Com pelo menos três pessoas, o anfitrião pode começar. Cada jogador recebe **10 cartas brancas**.
3. Uma única **carta preta** vale para toda a rodada. Escolha as cartas brancas na ordem das lacunas e confira a frase antes de enviar.
4. As respostas aparecem embaralhadas e sem autoria. Depois da votação, o jogo revela quem jogou cada combinação.

| Modo | Quem responde | Quem escolhe |
| --- | --- | --- |
| **Voto popular** | Todos | Cada pessoa vota em uma resposta de outra pessoa. |
| **Juiz da rodada** | Todos, exceto o juiz | O juiz escolhe a favorita. A função passa para a próxima pessoa a cada rodada. |

Cada vitória vale **1 ponto**. Se houver empate, todos que ficaram em primeiro pontuam. Ganha quem chegar a **5 pontos**. Com **Sem limite de pontos**, o anfitrião encerra a partida entre rodadas e vence quem tiver a maior pontuação.

No fim, dá para rever as frases vencedoras, consultar todas as respostas por rodada e jogar novamente na mesma sala.

## Modo Party

**Abra `/party` na TV.** A tela cria uma sala e exibe o QR Code. A primeira pessoa que entrar pelo celular vira anfitriã, escolhe o modo e inicia a partida.

A TV mostra a carta preta, o placar e as combinações publicadas. Quando há muita coisa para mostrar, as páginas alternam automaticamente. As cartas da mão ficam só no celular.

Já tem uma sala? Na tela inicial, escolha **Entrar com código**, digite o código e toque em **Usar como tela**. A TV não ocupa uma das 12 vagas.

## Rodar localmente

O servidor usa TypeScript e [Bun](https://bun.sh/). A interface usa HTML, CSS e JavaScript e recebe as atualizações da sala por WebSocket.

Com Bun instalado, execute na raiz do projeto.

```sh
bun install --frozen-lockfile
bun server.ts
```

Abra [a página inicial](http://localhost:3000/) ou [a tela da TV](http://localhost:3000/party).

### Jogar pela rede local com Docker Compose

Troque o IP do exemplo pelo IP do computador que vai hospedar o jogo. Conecte a TV e os celulares à mesma rede.

```sh
PUBLIC_URL=http://192.168.1.42:3000 docker compose -f compose.dev.yaml up -d --build
```

Nesse exemplo, a TV abre `http://192.168.1.42:3000/party`. O QR Code aponta para o computador que hospeda a sala, mesmo quando o anfitrião abre o jogo por `localhost`.

Para parar o jogo, execute `docker compose -f compose.dev.yaml down`.

### Testar sem reunir a turma

```sh
bun test
DEV_MODE=true bun server.ts
```

Crie uma sala e clique duas vezes em **Adicionar bot**. Os bots escolhem cartas e votam aleatoriamente. Ative **Votar em mim** para que escolham a resposta do anfitrião sempre que possível.

## Deploy

O [Compose de produção](compose.yaml) expõe o serviço `game` apenas na rede do Docker. Configure o proxy reverso para encaminhar o domínio à porta interna `3000`, preservar o cabeçalho `Host` e aceitar conexões WebSocket em `/ws`.

```sh
PUBLIC_URL=https://jogo.example.com docker compose up -d --build
```

| Variável | Padrão | Uso |
| --- | --- | --- |
| `PUBLIC_URL` | Origem da página | Endereço base dos links e QR Codes de convite. |
| `PORT` | `3000` | Porta do servidor Bun. No [Compose de desenvolvimento](compose.dev.yaml), altera a porta publicada no computador. |
| `DEV_MODE` | `false` | Ativa os controles de bots para anfitriões com Bun ou Compose de desenvolvimento. |

> [!IMPORTANT]
> As salas ficam na memória de uma única instância. Reiniciar o servidor encerra as partidas. Se um jogador perder a conexão, a vaga, a mão e os pontos ficam guardados: a partida espera 45 segundos, segue sem ele e o aceita de volta a qualquer momento, na mesma aba ou entrando pelo código com o mesmo apelido. Uma partida sem ninguém conectado é descartada após 30 minutos.

## Baralho e créditos

Adaptação não oficial de [Cards Against Humanity](https://www.cardsagainsthumanity.com/), baseada no [PDF em português disponível no Scribd](https://www.scribd.com/doc/312132566/Cards-Against-Humanity-Portugues).

O baralho contém [120 cartas pretas](black.json) e [480 cartas brancas](white.json). As 30 cartas pretas e 20 brancas da expansão estão marcadas com `"expansion": true`. O material original e a adaptação do baralho seguem a licença [Creative Commons Atribuição – Não Comercial – Compartilha Igual 2.0](https://creativecommons.org/licenses/by-nc-sa/2.0/deed.pt-br).
