# CriaVídeo IA

Aplicativo Android (Capacitor 6) que cria um vídeo a partir de um prompt ou texto
falado/digitado, com legendas e narração. Tudo em pt-BR, tema escuro, vídeo
vertical 9:16 exportado em WebM.

Exemplo: "Vídeo sobre como é feita a gasolina" → roteiro de 5 cenas, imagens
geradas por IA, narração em pt-BR e vídeo montado com efeito Ken Burns,
legendas grandes, barra de progresso e título.

## Como funciona

1. O usuário digita o tema ou fala no microfone (Web Speech API, pt-BR).
2. O app pede um roteiro em JSON para `https://text.pollinations.ai/` (grátis).
3. Para cada cena, gera uma imagem 9:16 em `https://image.pollinations.ai/prompt/...`.
4. Gera a narração de cada cena no TTS gratuito do Google Translate.
5. Monta o vídeo num canvas (Ken Burns + legendas + barra de progresso) e grava
   com `canvas.captureStream` + `MediaRecorder`, misturando o áudio da narração.
6. Salva o WebM com `@capacitor/filesystem` e compartilha com `@capacitor/share`.
   Aba "Meus vídeos" lista os vídeos criados (miniatura, título, data) com
   assistir, compartilhar e excluir.

## APIs validadas (05/12/2026, com curl)

| Serviço | Resultado |
|---|---|
| `text.pollinations.ai` (roteiro) | HTTP 402 — limite grátis de 100 respostas/dia por IP atingido (reseta 00:00 UTC). O endpoint existe e responde; o app tenta ele primeiro e, se falhar, monta um **roteiro básico local** e avisa o usuário. Também extrai JSON de dentro de markdown, se vier assim. |
| `image.pollinations.ai` (imagens) | Funciona (HTTP 200, JPEG 576x1024, 9:16). A 1ª chamada deu 503 "Classic API is at its limit, retry after 10s" e o retry funcionou. O app tenta até 4 vezes com espera de 11s. Obs.: o plano grátis devolve 576x1024 mesmo pedindo 1080x1920 — o canvas desenha em 1080x1920 do mesmo jeito. |
| Google Translate TTS (narração) | Funciona (HTTP 200, MP3 64 kbps/24 kHz mono). Testado com texto curto e longo. O app divide a narração em pedaços de até 180 caracteres. |

## Testes locais feitos

- `node --check www/app.js` — sintaxe OK.
- Simulação da quebra do roteiro: JSON limpo, JSON dentro de markdown e texto
  sem JSON (retorna null → cai no fallback); roteiro local gera 5 cenas com
  durações estimadas de 6–10 s.
- Divisão do TTS: texto longo vira 2 partes (máx. 163 chars); frase única de
  500 chars vira 3 partes (máx. 180 chars).
- Smoke test com DOM simulado: `app.js` carrega sem erro e todas as funções
  principais existem (`criarVideo`, `gerarRoteiroIA`, `montarVideo`, etc.).

## Limitações reais

- O roteiro por IA depende do limite grátis do Pollinations (100/dia por IP,
  compartilhado com outros apps que usam o mesmo serviço). Sem chave, em
  horário de pico o app usa o roteiro básico local — o vídeo sai, mas com
  explicações genéricas. Para roteiro por IA sempre, dá para colocar uma
  chave gratuita do Pollinations no app depois.
- As imagens também têm limite momentâneo (503); o app tenta de novo, mas em
  pico pode demorar ou alguma cena ficar só com fundo preto e legenda.
- A narração usa um endpoint não-oficial do Google; se o Google bloquear,
  o vídeo sai sem áudio embutido e o app oferece "Ouvir narração" (voz do
  aparelho) na prévia.
- O vídeo sai em WebM (padrão do MediaRecorder no Android). A maioria dos
  players e o WhatsApp aceitam; se precisar de MP4, é outro passo.
- O microfone (Web Speech API) pode não funcionar dentro do WebView em
  alguns aparelhos — o texto digitado sempre funciona.
- Não foi testado num aparelho real: a montagem do vídeo (canvas +
  MediaRecorder + mistura de áudio) foi implementada seguindo as APIs
  padrão, mas só o teste no APK vai confirmar.

## Build do APK (pendente — etapa de GitHub)

1. Criar o repositório (ex.: `dani3l690/CriaVideo-IA`) e subir o projeto
   (não subir `node_modules/` nem `android/` — o workflow gera).
2. O workflow `.github/workflows/build-apk.yml` já está pronto: roda
   `npm ci`, `npx cap add android` (se faltar), `npx cap sync android`,
   `./gradlew assembleDebug` e publica o artifact `criavideo-ia-apk`.
3. Baixar o artifact, instalar o APK e testar: criar o vídeo da gasolina,
   conferir legendas, narração e compartilhamento.
