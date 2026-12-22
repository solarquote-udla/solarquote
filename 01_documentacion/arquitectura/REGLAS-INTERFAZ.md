# Reglas de interfaz del frontend

Acuerdo entre Joseph y Esteban (21 de diciembre de 2026) para los cambios
visuales de `02_codigo_fuente/frontend`. Cada uno puede usar este archivo como
guía para revisar o para pedir cambios. Si una pantalla necesita salirse de
una regla, se dice en el PR.

---

## Qué no se toca

- Lógica, estado, hooks, servicios, rutas, API, validaciones y cálculos.
- Textos visibles, placeholders, encabezados de tabla, `aria-label`, `title`,
  `alt`, roles, `id`, `htmlFor`, `name` y `data-testid`. Las pruebas dependen
  de ellos. Si un texto está mal, va en su propio PR.
- Los montos y fechas salen de `utils/dinero.ts` y `utils/fechas.ts`
  (`$ 6.264,00`). Nada de `toFixed` ni `toLocaleString` en componentes.
- Una tabla no se cambia por tarjetas ni un elemento por otro de distinto rol.
- El tema oscuro sigue siendo el de entrada, con `TemaProvider` y
  `<html data-tema>`.
- No se agregan librerías de componentes, íconos ni gráficos.
- Los comentarios que dicen de qué revisión salió un cambio se quedan.

## Colores

- Solo los tokens de `index.css`: escala `acero` (invertida en el tema
  oscuro: 50 es el fondo y 900 el título), `solar`, `superficie` y los
  colores de alerta ya ajustados. Nada de `neutral`, `white`, `black` ni
  colores fijos.
- El naranja (`solar`) es para la acción principal, lo seleccionado y el
  dato que importa. La marca no se pierde: la acción principal sigue siendo
  naranja.
- Sobre el naranja, el texto es oscuro en los dos temas: `texto-sobre-solar`.
  El blanco sobre `solar-500` no llega a 4,5:1.
- Bordes de campos y botones secundarios: `border-acero-400` con
  `claro:border-acero-500` (3:1 contra el fondo). Separadores y cajas:
  `border-acero-200`.
- Texto secundario: `text-acero-500`. `text-acero-400` solo para lo
  deshabilitado o vacío (`—`).
- Superficies planas con borde de 1 px. Sombra solo en lo que flota
  (avisos emergentes, menú del celular). Radios de 4 a 6 px: en
  `index.css`, `rounded-lg` mide 4 px y `rounded-xl` 6 px; `rounded-md` sigue
  en 6 px. Nada más redondo que eso, salvo los puntos de estado. Sin cajas
  dentro de cajas.

## Tamaños

Las medidas del celular se escriben una sola vez, con las utilidades de
`index.css`. No repetir `h-12 sm:h-10` ni `text-base sm:text-sm` a mano.

| Utilidad | Celular | Desde `sm` | Dónde |
|---|---|---|---|
| `control-tactil` | 48 px de alto | 40 px | Botones, campos, selects, botones de fila |
| `texto-control` | 16 px | 14 px | Campos y selects (con menos, el iPhone acerca la pantalla) |
| `texto-sobre-solar` | texto oscuro | igual | Todo botón o etiqueta con fondo `solar-500` |

- Letra base de 14 px en escritorio y 16 px en el celular. Nunca menos de
  12 px (`text-xs`).
- Cifras siempre con `tabular-nums`, alineadas a la derecha y con la unidad
  en el encabezado.
- Entre botones táctiles, 8 px de separación (`gap-2`).

## Estados

- Ningún estado se distingue solo por el color: lleva texto, borde o marca.
- Campo con error: `aria-invalid` y `aria-describedby` hacia el mensaje que
  ya existe, borde y anillo de 1 px (`ring-1`) del color del error.
- Avisos de error, advertencia, éxito o información: borde izquierdo de 4 px
  (`border-l-4`) del color del estado, ícono con `aria-hidden` y el mismo
  texto. Sin cambiar `role`.
- Deshabilitado: `disabled:opacity-50`.
- En procesos con IA (boceto, conteo de varillas) se dice en qué paso va; no
  un spinner solo.
- Foco: el de `index.css` (`:focus-visible`, 2 px de `solar-700`). Los campos
  conservan `focus:border-solar-500 focus:ring-1 focus:ring-solar-500`.

## Tablas y listas

- **Para consultar** (Clientes, Consultas, Precios, Usuarios): tabla. En el
  celular se desplaza solo a lo ancho dentro de su caja (`overflow-x-auto`,
  nunca `overflow-hidden` ni `max-h` con `overflow-auto`, que deja un scroll
  dentro de otro), con un ancho mínimo (`min-w-[40rem]` o el que pida la
  tabla) y la primera columna fija (`sticky left-0` con su fondo).
- **Para registrar** (Recepción, Despacho en el celular): una fila por
  material, con los botones de estado a todo el ancho y la acción principal
  fija abajo, al alcance del pulgar. Se usa con una mano.
- Encabezado con `bg-acero-100`, `text-xs uppercase` y la alineación de su
  columna. Filas de al menos 40 px en escritorio y 48 px en el celular.
- Totales en una última fila en `font-semibold` con borde superior, no en una
  tarjeta aparte.

## Formularios

- Etiqueta visible encima del campo; el placeholder no es etiqueta.
- Un campo por fila en el celular. En escritorio, columnas solo para datos
  que van juntos.
- Una sola acción principal: a la derecha en escritorio y a todo el ancho en
  el celular. El texto de carga ("Registrando…") no cambia el nombre de otro
  botón.

## Plano (SVG)

- No se tocan coordenadas, escalas, cálculos, eventos ni la estructura de
  grupos. Solo clases de relleno y trazo.
- Cada inversor se distingue por color y por trama (por ejemplo, rayado en el
  inversor 2), no solo por el color.
- Las cotas usan la notación del proyecto: L y A en paneles, B en bloques.
- Leyenda visible y controles de 48 px en el celular.

## Nunca

Degradados, neón sobre negro, vidrio esmerilado, sombras grandes, tarjetas
con números gigantes, tarjetas anidadas, emojis, ilustraciones decorativas,
texto blanco sobre naranja, gris claro sobre blanco, animaciones de entrada,
reescribir un archivo completo para cambiar estilos.

## Antes de subir una rama

1. `npm run lint`, `npx vitest run` y `npm run build`.
2. Revisar la pantalla en 1440 × 900 y en 390 × 844, en tema oscuro y claro,
   y con Tab.
3. Si falla una prueba, se corrige el estilo, no la prueba.
