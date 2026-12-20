# Base de producción nueva (SQ-198)

Pasos para arrancar la aceptación con HEXtructure en una base limpia, con
el catálogo, los precios y los usuarios reales. Es la opción recomendada
en [DATOS-DE-PRUEBA.md](DATOS-DE-PRUEBA.md): la base actual tiene los
datos de las pruebas y la numeración de proformas ya avanzó.

Los pasos 1, 4 y 5 tocan Neon y Railway: los hacen Esteban o Joseph, con
el visto bueno del otro.

## 1. Crear la base en Neon

En el proyecto de Neon, crear una base nueva (o una rama limpia). Copiar
su cadena de conexión solo a la terminal local; no se guarda en el
repositorio ni en el chat.

## 2. Crear las tablas

Desde `02_codigo_fuente/backend/`, con el venv activado:

```bash
DATABASE_URL='<cadena de la base nueva>' alembic upgrade head
```

Las migraciones crean los dos perfiles, los materiales de la fórmula con
precios de referencia y un catálogo de paneles e inversores de
referencia.

## 3. Cargar los datos reales

1. Copiar `scripts/datos_produccion.ejemplo.json` a
   `datos_produccion.json` (está en `.gitignore`, no se sube).
2. Llenar con lo que mande Santiago todo lo que dice `COMPLETAR`: paneles
   e inversores que usa HEXtructure y los usuarios (nombre, correo y
   perfil `gerente` o `produccion`). Los materiales ya traen los nombres y
   precios de la proforma real de referencia (revisión de Joseph del
   14/12): Santiago confirma que siguen vigentes. Así las pantallas ya no
   dicen "Antena base" ni "Antena varilla", que vienen de la migración
   inicial. Con
   `"desactivar_otros": true`, los paneles e inversores de referencia que
   no estén en el archivo quedan inactivos (no se borran).
3. Antes de correrlo, confirmar con la ficha técnica o con Lenin los datos
   eléctricos de cada equipo. Los del ejemplo todavía no están revisados:
   Trina 720 Wp (Voc 49,4 V, Vmp 41,3 V) y Huawei SUN2000-330KTL-H1
   (6 MPPT, 4 strings por MPPT, 500 a 1500 V).
4. Revisar qué haría el script y luego aplicarlo:

```bash
DATABASE_URL='<cadena de la base nueva>' python -m scripts.cargar_datos_produccion datos_produccion.json
DATABASE_URL='<cadena de la base nueva>' python -m scripts.cargar_datos_produccion datos_produccion.json --aplicar
```

El script muestra la contraseña temporal de cada usuario nuevo una sola
vez. Se manda a cada persona en un correo aparte, a su propio correo,
como pidió Santiago el 15/12 (nunca por WhatsApp, en un grupo, en Jira ni
en el repositorio), y la cambian en el primer acceso. Correrlo otra vez
no duplica nada.

El archivo `datos_produccion.json` con los correos reales no se sube: el
repositorio es público.

## 4. Datos de la empresa para la proforma

Razón social, RUC, dirección, representante y cuenta bancaria van en las
variables `HEXTRUCTURE_*` del backend en Railway (ver
`backend/.env.example`), no en la base ni en el repositorio (SQ-199).

## 5. Cambiar la base del backend

En Railway, cambiar `DATABASE_URL` del servicio `backend` a la base nueva
y redesplegar. Comprobar `/health/db` y entrar con un usuario real. La
base anterior se deja como respaldo, sin borrarla.

## Pendiente de Santiago

- Catálogo de paneles e inversores que usa HEXtructure, con los datos
  eléctricos confirmados (ficha técnica o Lenin).
- Que los precios del ejemplo (los de la proforma real de referencia)
  siguen vigentes. Se asignaron por código en el orden de la migración
  inicial: VAR1650 7,60; VAR1350 6,60; HEX_V18MM 2,50; SOP_A 4,75; SOP_V
  4,75; SOP_V_E 3,40; ANT_B 2,20; ANT_VAR 3,40; CLAMP_F 1,05; CLAMP_I 1,05.
- Razón social, RUC y datos de la proforma (SQ-199).
