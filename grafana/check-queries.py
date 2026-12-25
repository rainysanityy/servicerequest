#!/usr/bin/env python3
"""Prüft die SQL-Abfragen der mitgelieferten Dashboards (CI).

Ersetzt die Grafana-Makros durch gleichwertiges SQL und gibt je Abfrage eine Anweisung aus,
die mit der Rolle portal_grafana ausgeführt wird:
    python3 grafana/check-queries.py | psql -U portal_grafana -d portal -v ON_ERROR_STOP=1
Variablen: $site/$category/$priority/$item wie "Alle" ('*') und zusätzlich mit konkreten Werten.
"""
import json
import pathlib
import re
import sys

root = pathlib.Path(__file__).resolve().parent / 'dashboards'


def expand(sql: str, site: str, cat: str, prio: str, item: str) -> str:
    sql = re.sub(r"\$__timeFilter\(([^)]+)\)", r"(\1 BETWEEN now() - interval '90 days' AND now())", sql)
    sql = sql.replace('$__timeFrom()', "(now() - interval '90 days')").replace('$__timeTo()', 'now()')
    sql = re.sub(r"\$__timeGroupAlias\(([^,]+),\s*'1d'(?:,\s*0)?\)", r"date_trunc('day', \1) AS time", sql)
    sql = re.sub(r"\$__timeGroupAlias\(([^,]+),\s*'1w'(?:,\s*0)?\)", r"date_trunc('week', \1) AS time", sql)
    sql = sql.replace('$site', site).replace('$category', cat).replace('$priority', prio).replace('$item', item)
    if '$' in sql.replace("'$", ''):
        left = re.findall(r"\$\w+", sql)
        if left:
            sys.exit(f'Unbekanntes Makro/Variable: {left}')
    return sql


n = 0
for f in sorted(root.glob('*.json')):
    dash = json.loads(f.read_text(encoding='utf-8'))
    queries = [v.get('query') for v in dash.get('templating', {}).get('list', []) if v.get('type') == 'query']
    for p in dash['panels']:
        for t in p.get('targets', []):
            queries.append(t['rawSql'])
    for sql in filter(None, queries):
        for site, cat, prio, item in (("'*'", "'*'", "'*'", "'*'"), ("'Hauptstandort','Ohne Dienststelle'", "'hardware','software'", "'high','low'", "'(ohne Antrag)','Notebook'")):
            print(f"-- {f.name}\nSELECT count(*) FROM ({expand(sql, site, cat, prio, item)}) q;")
            n += 1
print(f"-- {n} Abfragen", file=sys.stderr)
