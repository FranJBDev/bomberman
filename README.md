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

La cabecera muestra en todo momento tus **bombas simultáneas**, el **alcance del fuego** y tu **velocidad** (en casillas por segundo), y se actualiza al instante al recoger power-ups. En modo 2 jugadores aparece también la fila del Jugador 2.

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

- **Tú vs IA** (por defecto): la IA planifica en tiempo real (ver *Notas técnicas*), persigue, rompe bloques, recoge power-ups y coloca bombas solo si tiene una ruta de escape segura. Dificultad **Fácil / Normal / Difícil** en el desplegable 🤖 de la cabecera.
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
- IA con **mapa de amenazas en tiempo**: cada bomba aporta un intervalo letal `[mecha, mecha + 0,55 s]` a las casillas de su radio (incluidas cadenas). Sobre ese mapa un planificador BFS tiempo-expandido busca rutas que llegan antes de que arda o esperan a que se apague.
- Antes de plantar, la IA puntúa cada casilla: daño al rival, trampa (dejarlo sin salida), bloques rotos y cercanía. Solo coloca la bomba si existe una **ruta de escape completa** hasta una casilla que no vuelva a arder, con tiempo de sobra antes de la mecha; luego sigue esa ruta sin replanificar a mitad de camino.
- La huida evita pasar por la casilla del rival y, si hay varias salidas, prefiere la que no se le acerque. Además se comprueba que la salida siga existiendo aunque el rival plante una bomba en su casilla o en las de al lado: si solo hay un pasillo, no se planta ahí.
- Si una ruta comprometida se corta (el rival pone una bomba en la salida), la IA vuelve a huir en el acto aunque la mecha aún quede lejos; antes se ponía a cazar dentro del radio de su propia bomba.
- Cada paso se termina hasta el **centro de la casilla destino** antes de replanificar. Así no oscila izquierda/derecha en el borde de dos casillas (el `gx` de la casilla cambiaba cada frame) y, si la casilla aún arde, espera quieta a que se despeje.
- Tres niveles de dificultad ajustan tiempo de reacción, margen de seguridad, horizonte de búsqueda y tasa de errores.
- Sin imágenes ni audio externos: todo procedural.
# bomberman
