import pytest

from app.services.calculo_materiales import calcular_materiales


def test_calcula_cantidades_para_l4_a3_b1():
    resultado = calcular_materiales(L=4, A=3, B=1)

    assert resultado == {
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


def test_calcula_cantidades_para_l6_a2_b2():
    resultado = calcular_materiales(L=6, A=2, B=2)

    assert resultado == {
        "VAR1650": 18,
        "VAR1350": 24,
        "HEX_V18MM": 42,
        "SOP_A": 18,
        "SOP_V": 12,
        "SOP_V_E": 12,
        "ANT_B": 36,
        "ANT_VAR": 36,
        "CLAMP_F": 48,
        "CLAMP_I": 24,
    }


def test_a_igual_a_uno_da_clamp_i_y_sop_v_en_cero():
    resultado = calcular_materiales(L=2, A=1, B=1)

    assert resultado["CLAMP_I"] == 0
    assert resultado["SOP_V"] == 0


def test_hex_v18mm_es_la_suma_de_var1650_y_var1350():
    resultado = calcular_materiales(L=8, A=4, B=3)

    assert resultado["HEX_V18MM"] == resultado["VAR1650"] + resultado["VAR1350"]


def test_ant_var_es_igual_a_ant_b():
    resultado = calcular_materiales(L=10, A=5, B=2)

    assert resultado["ANT_VAR"] == resultado["ANT_B"]


@pytest.mark.parametrize("L", [1, 3, 5, -2])
def test_rechaza_l_impar_o_no_positivo(L):
    with pytest.raises(ValueError):
        calcular_materiales(L=L, A=2, B=1)


@pytest.mark.parametrize("A", [0, -1])
def test_rechaza_a_no_positivo(A):
    with pytest.raises(ValueError):
        calcular_materiales(L=4, A=A, B=1)


@pytest.mark.parametrize("B", [0, -1])
def test_rechaza_b_no_positivo(B):
    with pytest.raises(ValueError):
        calcular_materiales(L=4, A=2, B=B)


# Bloques escalonados por línea de soporte (sesión con Santi del 24 de diciembre)

from app.services.calculo_materiales import ajuste_escalonado, materiales_por_lineas  # noqa: E402


@pytest.mark.parametrize(("L", "A"), [(4, 3), (6, 2), (18, 14), (2, 1)])
def test_por_lineas_un_rectangulo_da_lo_mismo_que_la_formula(L, A):
    assert materiales_por_lineas([L] * (A + 1), [A] * L) == calcular_materiales(L, A, 1)


def test_un_escalonado_resta_las_puntas_de_mas_de_sus_partes():
    """
    Un bloque de 4 columnas: dos de 10 filas y dos de 7, partido en 2 × 10 y
    2 × 7. Por partes hay 11 + 8 = 19 líneas de soporte; como una sola
    estructura, 11. Cada línea de menos es una punta: -8 VAR1350 y -16 SOP_V_E.
    """
    ajuste = ajuste_escalonado([4] * 8 + [2] * 3, [10, 10, 7, 7], [(2, 10), (2, 7)])
    assert ajuste["SOP_V_E"] == -16
    assert ajuste["VAR1350"] == -8
    assert ajuste["SOP_V"] == 8
    # Las varillas de 1650 y las columnas no cambian
    assert ajuste["VAR1650"] == 0 and ajuste["CLAMP_F"] == 0 and ajuste["CLAMP_I"] == 0
