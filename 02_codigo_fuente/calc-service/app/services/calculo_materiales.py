"""
Cálculo de materiales a partir de la configuración de un bloque (RF-06).

L: paneles en el largo (número par). A: paneles en el ancho.
B: número de bloques iguales.

`LOG` (logística) no entra aquí: es un valor fijo sin fórmula, se agrega
como línea aparte al armar la cotización, no depende de L/A/B.
"""


def calcular_materiales(L: int, A: int, B: int) -> dict[str, int]:
    """Calcula la cantidad de cada material para un ítem de cotización."""
    _validar_lab(L, A, B)

    var1650 = (L // 2) * (A + 1) * B
    var1350 = ((L // 2) + 1) * (A + 1) * B
    sop_v_e = (A + 1) * 2 * B
    ant_b = L * (A + 1) * B
    clamp_f = (L * 2) * 2 * B

    return {
        "VAR1650": var1650,
        "VAR1350": var1350,
        "HEX_V18MM": var1650 + var1350,
        "SOP_A": var1650,
        "SOP_V": var1350 - sop_v_e,
        "SOP_V_E": sop_v_e,
        "ANT_B": ant_b,
        "ANT_VAR": ant_b,
        "CLAMP_F": clamp_f,
        "CLAMP_I": (L * 2) * (A - 1) * B,
    }


def materiales_por_lineas(lineas: list[int], columnas: list[int]) -> dict[str, int]:
    """
    Los mismos 10 materiales contados por línea de soporte, para un bloque
    escalonado que va como una sola estructura (sesión con Santi del 24 de
    diciembre). `lineas`: paneles de cada línea de soporte (cada una es un
    tramo seguido, con sus dos puntas); `columnas`: paneles de cada tramo
    de columna. Para un rectángulo L × A da lo mismo que
    `calcular_materiales(L, A, 1)`: A + 1 líneas de L y L columnas de A.
    """
    var1650 = sum(largo // 2 for largo in lineas)
    var1350 = sum(largo // 2 + 1 for largo in lineas)
    sop_v_e = 2 * len(lineas)
    ant_b = sum(lineas)
    return {
        "VAR1650": var1650,
        "VAR1350": var1350,
        "HEX_V18MM": var1650 + var1350,
        "SOP_A": var1650,
        "SOP_V": var1350 - sop_v_e,
        "SOP_V_E": sop_v_e,
        "ANT_B": ant_b,
        "ANT_VAR": ant_b,
        "CLAMP_F": 4 * len(columnas),
        "CLAMP_I": sum(2 * (ancho - 1) for ancho in columnas),
    }


def ajuste_escalonado(lineas: list[int], columnas: list[int], partes: list[tuple[int, int]]) -> dict[str, int]:
    """
    Cuánto cambia cada material al cotizar el escalonado como una sola
    estructura en vez de sumar sus partes rectangulares (que ya vienen en
    los ítems de la cotización). Suele restar puntas de línea de soporte.
    """
    entero = materiales_por_lineas(lineas, columnas)
    por_partes: dict[str, int] = {}
    for L, A in partes:
        for codigo, cantidad in materiales_por_lineas([L] * (A + 1), [A] * L).items():
            por_partes[codigo] = por_partes.get(codigo, 0) + cantidad
    return {codigo: entero[codigo] - por_partes.get(codigo, 0) for codigo in entero}


def _validar_lab(L: int, A: int, B: int) -> None:
    if L <= 0 or L % 2 != 0:
        raise ValueError(f"L debe ser un número par mayor a 0 (recibido: {L})")
    if A <= 0:
        raise ValueError(f"A debe ser mayor a 0 (recibido: {A})")
    if B <= 0:
        raise ValueError(f"B debe ser mayor a 0 (recibido: {B})")
