# Especificação da extensão — WebPrint Aba Ativa

## 1. Finalidade

Esta extensão captura **somente a aba que está ativa no momento do clique** no ícone. Ela percorre essa única página tela a tela e salva PNGs sequenciais na pasta de saída, sem gravar arquivos de índice.

É útil quando a comprovação precisa cobrir uma página que já está aberta (por exemplo, após preencher um formulário, logar ou aplicar um filtro), sem declarar rotas previamente.

## 2. Visão geral

| Aspecto | Comportamento |
|---|---|
| Alvo | Aba ativa no clique no ícone |
| Meio | Abre só a aba painel; não abre janela do site |
| Permissão de site | `<all_urls>` (necessário para capturar de forma estável) |
| Viewport | Real da aba do navegador |
| Nome do arquivo | Slug do `pathname` da URL |
| Saída | Somente imagens, sem arquivo de índice |

> Capturas repetidas da mesma página usam o mesmo padrão `slug_NNN.png`; use `conflictAction: "uniquify"` se precisar manter versões anteriores.

## 3. Arquitetura

```
extension/
├── manifest.json   # MV3, permissões + <all_urls>
├── config.json     # saída, formato, sequência, pré-carga, restauração de scroll
├── popup.html      # formulário de ajustes e botão para abrir o painel
├── popup.js        # lê o formulário, localiza a aba e abre o painel com o tabId
├── capture.html    # aba persistente com o log de progresso
├── capture.js      # orquestra toda a captura
└── shared.js       # validação e nomenclatura
```

Não há service worker nem offscreen document. O popup apenas identifica a aba clicada e abre `capture.html?tabId=<id>`; o laço roda nessa aba, que **não fecha quando um download começa**. O painel chama diretamente:

- `chrome.tabs.query({ active: true, currentWindow: true })` para localizar a aba;
- `chrome.scripting.executeScript` para medir a página e rolar;
- `chrome.tabs.captureVisibleTab(tab.windowId)` para capturar;
- `chrome.downloads.download` para salvar;
- `chrome.storage.local` para persistir a configuração.

### Permissões

| Permissão | Motivo |
|---|---|
| `activeTab` | mantido por compatibilidade; o clique no ícone continua sendo o gatilho |
| `downloads` | salvar as imagens |
| `scripting` | métricas e rolagem |
| `storage` | configuração editada no popup |
| `tabs` | localizar a aba de origem e ler `windowId`/`url` |
| `host_permissions: <all_urls>` | exigido por `captureVisibleTab` e necessário para agir sobre a aba de origem a partir da aba do painel |

> **Por que `<all_urls>`?** Com `activeTab` puro, o laço precisaria rodar dentro do popup — que o Chrome fecha assim que um download é iniciado, interrompendo a captura após a primeira imagem. Ao mover o laço para uma aba persistente, a permissão concedida pelo clique não cobre mais a aba de origem, então o manifest declara `<all_urls>` (mesma exigência da extensão por rotas). O Chrome mostrará o aviso de acesso a todos os sites na instalação.

## 4. Configuração

Os ajustes são feitos em campos no popup (pasta, formato, sequência, conflito, esperas e opções de rolagem), sem editar JSON. `config.json` continua no pacote apenas como origem dos valores padrão; **Restaurar padrões** recarrega o formulário e **Salvar ajustes** persiste as escolhas no `chrome.storage.local`. Configurações salvas por versões anteriores são lidas normalmente; campos antigos, como os do índice, são descartados.

```json
{
  "output": {
    "folder": "webprint-capturas",
    "format": "png",
    "sequenceDigits": 3,
    "startAt": 1,
    "conflictAction": "overwrite"
  },
  "capture": {
    "settleMs": 300,
    "preloadPass": true,
    "preloadStepMs": 120,
    "restoreScroll": true
  }
}
```

| Campo do formulário | Chave interna | Descrição |
|---|---|---|
| Pasta dentro de Downloads | `output.folder` | Subpasta dentro de Downloads. Padrão: `webprint-capturas`. |
| Formato | `output.format` | `png` (padrão) ou `jpeg`. |
| Dígitos do sequencial | `output.sequenceDigits` | Dígitos do sequencial. Padrão: `3`. |
| Número inicial | `output.startAt` | Primeiro número. Padrão: `1`. |
| Arquivos repetidos | `output.conflictAction` | `overwrite` — Substituir (padrão), ou `uniquify` — Manter ambos. |
| Espera após a rolagem (ms) | `capture.settleMs` | Espera após cada rolagem. Padrão: `300`. |
| Pré-carregar imagens (lazy-load) | `capture.preloadPass` | Passada prévia até o fim para carregar imagens lazy. Padrão: ativo. |
| Espera entre passos (ms) | `capture.preloadStepMs` | Espera entre passos da pré-carga. Padrão: `120`. |
| Restaurar a rolagem original ao final | `capture.restoreScroll` | Volta à posição original de rolagem ao final. Padrão: ativo. |

## 5. Nomenclatura

1. Extrai o `pathname` da URL da aba, separa os segmentos por `/` e junta com `-`.
2. Normaliza o texto: sem acentos, minúsculas, apenas `[a-z0-9]` com `-` no lugar do resto.
3. Raiz (`/`) vira `home`. Path vazio ou inválido vira `pagina`.
4. Arquivo: `<pasta>/<slug>_<sequencial>.png`, começando em `001`.

Exemplos:

| URL | Arquivos |
|---|---|
| `https://congressocff.com.br/` | `webprint-capturas/home_001.png`, … |
| `https://congressocff.com.br/palestrantes` | `webprint-capturas/palestrantes_001.png`, … |
| `https://site.com/produtos/tenis-azure` | `webprint-capturas/produtos-tenis-azure_001.png`, … |

## 6. Algoritmo

1. Usuário abre a página desejada e clica no ícone da extensão.
2. O popup valida a configuração, localiza a aba ativa (`currentWindow`, com fallback para `lastFocusedWindow`) e abre `capture.html` passando o `tabId` da aba de origem.
3. A aba do painel reativa a aba de origem (`tabs.update({ active: true })`), para que `captureVisibleTab(windowId)` capture a aba correta. Se a URL não for `http://`/`https://`, aborta com mensagem clara.
4. Mede a aba e identifica o **maior elemento rolável**: o documento (`document.scrollingElement`) ou um container interno com `overflow-y: auto/scroll` (comum em layouts `100vh` e SPAs). Guarda `scrollTop`/`scrollY` original, `scrollHeight`, `clientHeight`, `devicePixelRatio`, `href` e `title`.
5. Se `preloadPass`, rola essa área até o fundo em passos de `clientHeight` e volta ao topo.
6. Mede novamente e calcula `total = max(1, ceil(scrollHeight / clientHeight))`. O log mostra a área detectada, por exemplo `Área rolável: div#app — 4200px / 768px = 6 tela(s)`.
7. Para cada tela: define `scrollTop`/`window.scrollTo` com `scroll-behavior: auto`, espera `settleMs`, captura com `captureVisibleTab(tab.windowId)`, salva com `saveAs: false` e **aguarda o término do download** antes do próximo.
8. Se o download for cancelado pelo Chrome (`USER_CANCELED`), exibe instrução para desativar a confirmação de salvamento.
9. Ao final, restaura o scroll original (se `restoreScroll`). Nenhum arquivo de índice é gravado: a pasta de saída contém somente as imagens.

## 7. Limitações

- **Aba do painel precisa ficar aberta:** o popup pode ser fechado sem problemas, mas fechar `WebPrint — captura da aba` interrompe o laço. O painel fica em segundo plano quando a aba capturada é reativada; em execuções muito longas o Chrome pode estrangular timers de abas ocultas.
- **Uma aba por execução:** não há lista de rotas; para capturar outra página, clique no ícone novamente sobre ela.
- **Páginas `chrome://`, `file://` ou `about:blank` não são aceitas** — apenas `http://` e `https://`.
- **Escala do sistema:** a imagem sai em `viewport × devicePixelRatio`. Use 100% de escala no Windows/macOS para obter as dimensões exatas da janela.
- **Confirmação de download:** desative "Perguntar onde salvar cada arquivo antes de baixar" em `chrome://settings/downloads`. O código usa `saveAs: false` e detecta cancelamentos, mas não consegue alterar essa preferência.
- **Elementos fixos** aparecem repetidos nas telas; imagens lazy são carregadas pela pré-carga.
- **Conteúdo em iframe com CORS** pode não ser rolado internamente; a captura visual do iframe ainda aparece.
- **Área rolável detectada:** se a página tiver vários containers com `overflow: auto`, o componente usa o de maior `scrollHeight`. O log sempre informa qual foi usado; se a contagem de telas ficar errada, essa linha mostra o motivo.

## 8. Critérios de aceite

1. Com uma aba http/https ativa, um clique em **Capturar aba ativa** gera `ceil(altura / viewport)` imagens.
2. Os arquivos seguem `<pasta>/<slug>_NNN.png`, com `NNN` iniciando em `001`.
3. O slug é derivado do caminho da URL da aba capturada.
4. A posição de rolagem original da aba é restaurada ao final.
5. Nenhum JSON de índice é salvo na pasta de saída.
6. Nenhuma caixa de diálogo de salvamento aparece quando a preferência do Chrome está desativada.
7. A captura continua integralmente mesmo se o popup for fechado durante os downloads.

## 9. Instalação e uso

1. `chrome://extensions` → **Modo do desenvolvedor** → **Carregar sem compactação** → selecione `extension/`.
2. Navegue até a página que deve virar evidência (logada, filtrada, etc.).
3. Clique no ícone **WebPrint — Aba Ativa**.
4. Ajuste os campos no popup se necessário e clique em **Capturar aba ativa**.
5. Acompanhe o log na aba **WebPrint — captura da aba** que será aberta (o popup pode ser fechado). Ao final, verifique `~/Downloads/webprint-capturas/`.
