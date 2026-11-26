# WebPrint — documentação

Documentação da extensão Chrome para gerar imagens de comprovação do site.

## Documentos

- [Especificação da extensão aba ativa](./especificacao-extensao-aba-ativa.md) — ajustes, algoritmo, nomenclatura, permissões, limitações e critérios de aceite.

## Componente

| Extensão | Pasta | O que captura |
|---|---|---|
| WebPrint — Aba Ativa | [`extension/`](../extension/) | Somente a aba ativa no clique no ícone |

As capturas são salvas somente como imagens:

```
Downloads/webprint-capturas/
├── home_001.png
├── home_002.png
├── sobre_001.png
└── contato_001.png
```

## Início rápido

1. `chrome://extensions` → **Modo do desenvolvedor** → **Carregar sem compactação** → selecione `extension/`.
2. Abra a página desejada no navegador (logada, filtrada, etc.).
3. Clique no ícone **WebPrint — Aba Ativa**, ajuste os campos se necessário e clique em **Capturar aba ativa**.
4. Acompanhe o log na aba **WebPrint — captura da aba** (o popup pode ser fechado).

Detalhes completos na [especificação](./especificacao-extensao-aba-ativa.md).
