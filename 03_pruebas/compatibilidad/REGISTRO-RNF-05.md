# Registro de compatibilidad — RNF-05

Protocolo: [CHECKLIST-RNF-05.md](CHECKLIST-RNF-05.md).

| | |
|---|---|
| Fecha | 11 de noviembre de 2026 |
| URL probada | https://solarquote-hextructure.vercel.app (producción) |
| Commit / versión | `develop` en `95e4df1` (PR #70), el desplegado ese día |
| Quién probó | Joseph Flores |
| Datos | Cliente y proyectos de prueba (`RNF05 <navegador>`, terreno de 50 × 30 m), sin datos de clientes reales |

Versiones de los navegadores:

| Navegador | Versión |
|---|---|
| Google Chrome | 157.0.8103.40 (64 bits) |
| Mozilla Firefox | 159.0.1 (64 bits) |
| Microsoft Edge | 157.0.4341.46 (64 bits) |
| Celular | Navegador del celular, en lugar de Safari |

## Resultado por navegador

✅ igual que en Chrome · ⚠️ diferencia menor (ver observaciones) · ❌ no funciona · — no probado

| Flujo | Chrome | Firefox | Edge | Safari / celular | Observaciones |
|---|---|---|---|---|---|
| 1. Login | ✅ | ✅ | ✅ | ⚠️ | Con credenciales incorrectas los tres muestran "Correo o contraseña incorrectos" |
| 2. Generar el layout (RF-03) | ✅ | ✅ | ✅ | ⚠️ | Terreno de 50 × 30 m: 4 bloques de 4 × 24, 384 paneles, 222,7 kWp en los tres |
| 3. Cotización (RF-06) | ✅ | ✅ | ✅ | ⚠️ | |
| 4. Descargar proforma Word/Excel (RF-07) | ✅ | ✅ | ✅ | ⚠️ | |
| 5. Validación de materiales (RF-14 a RF-16) | ✅ | ✅ | ✅ | ⚠️ | Despacho y recepción registrados; la propuesta pasa a Despachada y Recibida. Se registró sin foto, así que no se ejercitó el conteo por IA (queda para SQ-201, con fotos reales) |

**Celular.** La aplicación funciona, pero las pantallas se ven
apretadas y algunos elementos no se alcanzan a ver. El diseño de
layouts, la confirmación de bocetos y las tablas de materiales están
pensados para computador. El despacho y la recepción (RF-14 y RF-15) son
otra cosa: el Personal de Producción los registra en planta y en
terreno, y ahí lo normal es el celular. Esas dos pantallas sí tienen que
funcionar bien en el navegador del celular, y en esta revisión no se
miraron por separado.

**Safari.** No se probó: el equipo no tiene un Mac ni un iPhone a mano. El
celular se usó en su lugar, como prevé la checklist.

## Conclusión

RNF-05 **cumple en Chrome, Firefox y Edge de escritorio**: los cinco
flujos se completaron igual en los tres.

Queda pendiente:

- Probar **Safari en un Mac**, por ejemplo en un equipo de la UDLA o de
  un compañero, con el mismo recorrido.
- Recorrer en el **celular** el flujo 5 (despacho con foto y recepción
  con su checklist), que es el que el Personal de Producción hace fuera
  de la oficina. Si algo no se alcanza a ver o no se puede tocar, se
  registra aquí como defecto. El modo sin conexión queda como trabajo
  futuro (informe, capítulo 9, Trabajo futuro).
