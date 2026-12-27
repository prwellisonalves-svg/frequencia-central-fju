#!/usr/bin/env python3
"""Junta o servidor com as regras do site num arquivo só, para colar no painel do Supabase.
Rode de novo sempre que mudar servidor.ts, avisos.js, conquistas.js ou as datas do index.html."""
import re
from pathlib import Path

aqui = Path(__file__).parent
site = aqui.parents[2]
pagina = (site / 'index.html').read_text()


def trecho(inicio):
    """Copia do index.html da linha de início até a linha que fecha o bloco."""
    achado = re.search(rf'^    {re.escape(inicio)}.*?(?:;\n|^    [}}\]];?\n)', pagina, re.S | re.M)
    if not inicio.startswith('const APP'):
        achado = re.search(rf'^    {re.escape(inicio)}.*?^    [}}\]];?\n', pagina, re.S | re.M)
    return re.sub(r'^    ', '', achado.group(0), flags=re.M)


funcoes = ['getTodayISOInTZ', 'parseISODateUTC', 'formatUTCDateToISO', 'addDaysISO', 'getSundayOfWeek', 'formatDateBR',
           'getCurrentDayCodeInTZ', 'parseTimeMinutes', 'formatClassTime', 'normalizeWhatsappDigits', 'getStudentsAtRisk']
partes = [
    '// @ts-nocheck\n// ARQUIVO GERADO por gerar.py. Não edite aqui.\n',
    (aqui / 'servidor.ts').read_text(),
    '\n// ---------- Regras copiadas do site ----------\nlet state = {};\n',
    trecho('const APP_TIMEZONE'), trecho('const DAYS_META'),
    *[trecho(f'function {f}(') for f in funcoes],
    (site / 'conquistas.js').read_text(), (site / 'avisos.js').read_text(),
]
(aqui / 'index.ts').write_text('\n'.join(partes))
