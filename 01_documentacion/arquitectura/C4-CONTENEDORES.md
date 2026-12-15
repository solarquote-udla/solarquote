# Diagrama de contenedores (C4 nivel 2), Figura 8 del informe

Fuente de la Figura 8 corregida (SQ-189). En IcePanel hay que cambiar dos
cosas respecto a la versión del informe:

1. **calc-service no tiene base de datos.** Recibe L, A y B del backend y
   devuelve las cantidades de la fórmula f(L, A, B). Los precios, los
   materiales y las cotizaciones los guarda el backend en PostgreSQL. En
   el diagrama se quita la flecha de calc-service a la base.
2. **La IA lee los bocetos por geometría cuando puede.** Los DXF y DWG se
   leen con ezdxf (el DWG pasa antes a DXF con LibreDWG) y los PDF hechos
   en CAD por sus vectores, sin llamar a la API de Claude. La API se usa
   solo para imágenes (PNG, JPG), PDF escaneados y el conteo de varillas
   en las fotos de despacho.

```mermaid
flowchart LR
    gerente["Gerente General<br/>[Persona]<br/>Diseña, cotiza y administra"]
    produccion["Personal de Producción<br/>[Persona]<br/>Despacha y recibe material"]

    subgraph solarquote["SolarQuote"]
        frontend["Aplicación web<br/>[React 19 + TypeScript, Vercel]<br/>Pantallas de los 5 módulos"]
        backend["API principal<br/>[FastAPI + SQLAlchemy, Railway]<br/>Usuarios y permisos, clientes, layout,<br/>cotizaciones, proforma Word y Excel, validación"]
        calc["calc-service<br/>[FastAPI, Railway]<br/>Cantidades de la fórmula f(L, A, B).<br/>Sin base de datos"]
        ia["ia-service<br/>[FastAPI, Railway]<br/>Lectura de bocetos y conteo de varillas"]
        db[("Base de datos<br/>[PostgreSQL, Neon]<br/>Usuarios, catálogo, proyectos,<br/>cotizaciones y validación")]
    end

    claude["API de Claude<br/>[Anthropic]<br/>Solo imágenes, PDF escaneados<br/>y fotos de varillas"]

    gerente -- "Usa [HTTPS]" --> frontend
    produccion -- "Usa desde el celular [HTTPS]" --> frontend
    frontend -- "JSON con JWT [HTTPS]" --> backend
    backend -- "Lee y escribe [SQL/TLS]" --> db
    backend -- "L, A, B con secreto compartido [HTTPS]" --> calc
    backend -- "Boceto o foto con secreto compartido [HTTPS]" --> ia
    ia -- "Imagen o PDF escaneado, foto del lote [HTTPS]" --> claude
```

## Texto para la figura en el informe

**Figura 8.** Diagrama de contenedores (C4 nivel 2) de SolarQuote.

El usuario entra a la aplicación web desde el navegador o el celular. La
aplicación habla solo con la API principal, que valida el token y los
permisos del perfil, guarda todo en PostgreSQL y llama a los dos
servicios internos con un secreto compartido. calc-service no guarda
datos: recibe L, A y B y devuelve las cantidades de cada material.
ia-service lee primero la geometría del boceto (DXF, DWG o PDF de CAD) y
solo envía a la API de Claude las imágenes, los PDF escaneados y las
fotos de los lotes para contar varillas.

## Dónde está en el código

| Contenedor | Carpeta | Datos |
|---|---|---|
| Aplicación web | `02_codigo_fuente/frontend` | Ninguno; el token va en el navegador |
| API principal | `02_codigo_fuente/backend` | PostgreSQL en Neon (Alembic) |
| calc-service | `02_codigo_fuente/calc-service` | Ninguno |
| ia-service | `02_codigo_fuente/ia-service` | Ninguno; `app/services/lectura.py` elige el lector por formato |
