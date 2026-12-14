# 💣 Bomberman — Tú vs IA

Un clon jugable de Bomberman en el navegador, en **un solo archivo** (`index.html`), sin dependencias ni build. Tú contra una IA… o dos jugadores en el mismo teclado.

![Sin dependencias](https://img.shields.io/badge/dependencias-0-brightgreen) ![HTML5 Canvas](https://img.shields.io/badge/HTML5-Canvas-orange)

## Cómo jugar

Abre `index.html` en cualquier navegador moderno (o sírvelo con cualquier servidor estático, ver abajo). Pulsa **¡A jugar!**

| | Jugador 1 (azul 🔵) | Jugador 2 (rojo 🔴) |
|---|---|---|
| Moverse | Flechas `↑↓←→` | `W` `A` `S` `D` |
| Poner bomba | `Espacio` | `F` |

En móvil/táctil hay botones en pantalla para el Jugador 1.

🔊 Sonidos generados por código (WebAudio, sin archivos): colocar bomba, explosión, power-up al aparecer/al recogerlo, muerte y victoria. Botón 🔊/🔇 para silenciar.

## Reglas

- La arena es de **13×11** con paredes fijas, bloques rompibles marrones y esquinas de spawn despejadas.
- Cada bomba tarda **2,2 s** en explotar y su fuego crece con los power-ups.
- Las explosiones **detonan otras bombas en cadena**.
- Gana quien se lleve **3 rondas** (el primero que explote pierde la ronda; si nadie explota en 180 s, gana el Jugador 1).
- Los bloques marrones pueden esconder power-ups:
  - **F** — más alcance de explosión (hasta 6)
  - **B** — más bombas simultáneas (hasta 5)
  - **V** — más velocidad (hasta 4,6)
- Al empezar cada ronda tienes **1,2 s de escudo** en tu esquina.

## Modos

- **Tú vs IA** (por defecto): la IA huye del peligro con BFS, persigue si puede, rompe bloques y pone bombas cerca de ti. A veces se pone nerviosa y se queda atascada — como todo rival honesto.
- **2 jugadores local**: dos personas, un teclado. Botón «Modo» en la pantalla.

## Publicar en GitHub Pages

```bash
cd bomberman
# Opción A: servidor local para probar
python3 -m http.server 8000   # abre http://localhost:8000
```

Para GitHub:

1. Crea un repositorio (p. ej. `bomberman`) en github.com.
2. Sube esta carpeta: `git init && git add . && git commit -m "Bomberman jugable" && git push`.
3. En el repo: **Settings → Pages → Source: `main`**, carpeta raíz. Tu juego quedará en `https://<tu-usuario>.github.io/bomberman/`.

## Estructura

```
bomberman/
├── index.html   # todo el juego: HTML + CSS + JS (canvas 2D)
└── README.md    # este archivo
```

## Notas técnicas

- Render en Canvas 2D con tiles de 48 px (lienzo 616×528), píxel-art dibujado por código.
- IA con búsqueda en anchura (BFS): mapa de peligro (bombas a punto de explotar + explosiones activas), escape, persecución, recogida de power-ups y recolocación tras plantar una bomba.
- Sin imágenes ni audio externos: todo procedural.
# bomberman
