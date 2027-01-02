from decimal import Decimal

from fastapi.testclient import TestClient

from app.core.config import settings
from app.main import app

client = TestClient(app, headers={"X-Internal-Secret": settings.CALC_SERVICE_SECRET})

PRECIOS = {
    "VAR1650": "7.20",
    "VAR1350": "6.20",
    "HEX_V18MM": "2.40",
    "SOP_A": "4.75",
    "SOP_V": "4.75",
    "SOP_V_E": "3.25",
    "ANT_B": "2.10",
    "ANT_VAR": "3.20",
    "CLAMP_F": "1.00",
    "CLAMP_I": "1.00",
}


def test_calcula_total_de_un_item():
    respuesta = client.post(
        "/api/cotizacion/calcular",
        json={
            "items": [{"paneles_largo": 4, "paneles_ancho": 3, "bloques": 1}],
            "precios": PRECIOS,
            "iva_porcentaje": "15",
        },
    )

    assert respuesta.status_code == 200
    cuerpo = respuesta.json()

    cantidades = cuerpo["cantidades_totales"]
    assert cantidades == {
        "VAR1650": 8,
        "VAR1350": 12,
        "HEX_V18MM": 20,
        "SOP_A": 8,
        "SOP_V": 4,
        "SOP_V_E": 8,
        "ANT_B": 16,
        "ANT_VAR": 16,
        "CLAMP_F": 16,
        "CLAMP_I": 16,
    }

    subtotal_esperado = sum(Decimal(PRECIOS[c]) * q for c, q in cantidades.items())
    assert Decimal(cuerpo["subtotal"]) == subtotal_esperado.quantize(Decimal("0.01"))

    # El IVA (15%) se aplica directo sobre el subtotal.
    iva_esperado = (subtotal_esperado * Decimal("15") / Decimal("100")).quantize(Decimal("0.01"))
    assert Decimal(cuerpo["iva_monto"]) == iva_esperado
    assert Decimal(cuerpo["total"]) == (subtotal_esperado + iva_esperado).quantize(Decimal("0.01"))


def test_suma_cantidades_de_varios_items():
    respuesta = client.post(
        "/api/cotizacion/calcular",
        json={
            "items": [
                {"paneles_largo": 4, "paneles_ancho": 3, "bloques": 1},
                {"paneles_largo": 4, "paneles_ancho": 3, "bloques": 1},
            ],
            "precios": PRECIOS,
            "iva_porcentaje": "15",
        },
    )

    assert respuesta.status_code == 200
    cuerpo = respuesta.json()
    assert len(cuerpo["items"]) == 2
    assert cuerpo["cantidades_totales"]["VAR1650"] == 16  # 8 + 8


def test_el_total_es_subtotal_mas_iva():
    respuesta = client.post(
        "/api/cotizacion/calcular",
        json={
            "items": [{"paneles_largo": 2, "paneles_ancho": 1, "bloques": 1}],
            "precios": PRECIOS,
            "iva_porcentaje": "15",
        },
    )

    assert respuesta.status_code == 200
    cuerpo = respuesta.json()

    subtotal = Decimal(cuerpo["subtotal"])
    iva_monto = Decimal(cuerpo["iva_monto"])
    total = Decimal(cuerpo["total"])

    assert iva_monto == (subtotal * Decimal("15") / Decimal("100")).quantize(Decimal("0.01"))
    assert total == (subtotal + iva_monto).quantize(Decimal("0.01"))


def test_rechaza_l_impar():
    respuesta = client.post(
        "/api/cotizacion/calcular",
        json={
            "items": [{"paneles_largo": 3, "paneles_ancho": 2, "bloques": 1}],
            "precios": PRECIOS,
            "iva_porcentaje": "15",
        },
    )

    assert respuesta.status_code == 422


def test_rechaza_l_a_bloques_fuera_de_rango():
    """
    Sin tope, un L/A/B escrito a mano con un dígito de más multiplica la
    cantidad de cada material hasta reventar más adelante, en el backend
    (NumericValueOutOfRange al persistir subtotal/iva_monto/total).
    """
    casos = [
        {"paneles_largo": 1002, "paneles_ancho": 2, "bloques": 1},
        {"paneles_largo": 2, "paneles_ancho": 1001, "bloques": 1},
        {"paneles_largo": 2, "paneles_ancho": 2, "bloques": 10_001},
    ]
    for item in casos:
        respuesta = client.post(
            "/api/cotizacion/calcular",
            json={"items": [item], "precios": PRECIOS, "iva_porcentaje": "15"},
        )
        assert respuesta.status_code == 422


def test_rechaza_lista_de_items_vacia():
    respuesta = client.post(
        "/api/cotizacion/calcular",
        json={"items": [], "precios": PRECIOS, "iva_porcentaje": "15"},
    )

    assert respuesta.status_code == 422


def test_material_sin_precio_se_excluye_de_la_cotizacion():
    """Un material de fórmula sin precio (desactivado) no bloquea: se excluye del todo."""
    respuesta = client.post(
        "/api/cotizacion/calcular",
        json={
            "items": [{"paneles_largo": 4, "paneles_ancho": 3, "bloques": 1}],
            "precios": {"VAR1650": "7.20"},
            "iva_porcentaje": "15",
        },
    )

    assert respuesta.status_code == 200
    cuerpo = respuesta.json()
    assert cuerpo["cantidades_totales"] == {"VAR1650": 8}
    assert "VAR1350" not in cuerpo["items"][0]["cantidades"]
    assert Decimal(cuerpo["subtotal"]) == (Decimal("7.20") * 8).quantize(Decimal("0.01"))


def test_rechaza_si_falta_el_porcentaje_de_iva():
    respuesta = client.post(
        "/api/cotizacion/calcular",
        json={
            "items": [{"paneles_largo": 4, "paneles_ancho": 3, "bloques": 1}],
            "precios": PRECIOS,
        },
    )

    assert respuesta.status_code == 422


def test_rechaza_porcentaje_de_iva_fuera_de_rango():
    respuesta = client.post(
        "/api/cotizacion/calcular",
        json={
            "items": [{"paneles_largo": 4, "paneles_ancho": 3, "bloques": 1}],
            "precios": PRECIOS,
            "iva_porcentaje": "101",
        },
    )

    assert respuesta.status_code == 422


def test_aplica_un_iva_distinto_al_15_por_ciento():
    respuesta = client.post(
        "/api/cotizacion/calcular",
        json={
            "items": [{"paneles_largo": 2, "paneles_ancho": 1, "bloques": 1}],
            "precios": PRECIOS,
            "iva_porcentaje": "12",
        },
    )

    assert respuesta.status_code == 200
    cuerpo = respuesta.json()

    subtotal = Decimal(cuerpo["subtotal"])
    iva_esperado = (subtotal * Decimal("12") / Decimal("100")).quantize(Decimal("0.01"))
    assert Decimal(cuerpo["iva_porcentaje"]) == Decimal("12")
    assert Decimal(cuerpo["iva_monto"]) == iva_esperado


def test_suma_cargo_fijo_de_logistica_al_subtotal():
    precios_con_log = {**PRECIOS, "LOG": "35.00"}

    respuesta = client.post(
        "/api/cotizacion/calcular",
        json={
            "items": [{"paneles_largo": 4, "paneles_ancho": 3, "bloques": 1}],
            "precios": precios_con_log,
            "cargos_fijos": {"LOG": 1},
            "iva_porcentaje": "15",
        },
    )

    assert respuesta.status_code == 200
    cuerpo = respuesta.json()

    assert cuerpo["cantidades_totales"]["LOG"] == 1
    # LOG no depende de L/A/B: no aparece en las cantidades por ítem.
    assert "LOG" not in cuerpo["items"][0]["cantidades"]

    subtotal_esperado = sum(Decimal(precios_con_log[c]) * q for c, q in cuerpo["cantidades_totales"].items())
    assert Decimal(cuerpo["subtotal"]) == subtotal_esperado.quantize(Decimal("0.01"))


def test_cargo_fijo_sin_items_de_logistica_no_escala_con_bloques():
    respuesta = client.post(
        "/api/cotizacion/calcular",
        json={
            "items": [
                {"paneles_largo": 4, "paneles_ancho": 3, "bloques": 5},
                {"paneles_largo": 4, "paneles_ancho": 3, "bloques": 5},
            ],
            "precios": {**PRECIOS, "LOG": "35.00"},
            "cargos_fijos": {"LOG": 1},
            "iva_porcentaje": "15",
        },
    )

    assert respuesta.status_code == 200
    assert respuesta.json()["cantidades_totales"]["LOG"] == 1


def test_cargo_fijo_sin_precio_se_excluye_de_la_cotizacion():
    """Igual que un material de fórmula: sin precio vigente, se excluye en vez de bloquear."""
    respuesta = client.post(
        "/api/cotizacion/calcular",
        json={
            "items": [{"paneles_largo": 4, "paneles_ancho": 3, "bloques": 1}],
            "precios": PRECIOS,
            "cargos_fijos": {"LOG": 1},
            "iva_porcentaje": "15",
        },
    )

    assert respuesta.status_code == 200
    assert "LOG" not in respuesta.json()["cantidades_totales"]


def test_los_escalonados_corrigen_las_cantidades_de_sus_partes():
    """Sesión con Santi del 24 de diciembre: el escalonado se cotiza por línea de soporte."""
    cuerpo = {
        "items": [
            {"paneles_largo": 2, "paneles_ancho": 10, "bloques": 1},
            {"paneles_largo": 2, "paneles_ancho": 7, "bloques": 1},
        ],
        "precios": PRECIOS,
        "iva_porcentaje": "15",
    }
    sin = client.post("/api/cotizacion/calcular", json=cuerpo).json()
    con = client.post(
        "/api/cotizacion/calcular",
        json={**cuerpo, "escalonados": [{"lineas": [4] * 8 + [2] * 3, "columnas": [10, 10, 7, 7], "partes": [[2, 10], [2, 7]]}]},
    ).json()
    assert con["ajuste_escalonados"] == {"VAR1350": -8, "HEX_V18MM": -8, "SOP_V": 8, "SOP_V_E": -16}
    assert con["cantidades_totales"]["SOP_V_E"] == sin["cantidades_totales"]["SOP_V_E"] - 16
    assert con["cantidades_totales"]["VAR1650"] == sin["cantidades_totales"]["VAR1650"]
    assert Decimal(con["subtotal"]) < Decimal(sin["subtotal"])
    assert sin["ajuste_escalonados"] == {}
