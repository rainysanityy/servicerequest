#!/usr/bin/env python3
"""Erzeugt die Farbblöcke der Stile Omarchy, Nothing und Prism der Anmeldeseite aus frontend/src/theme/omarchy-palettes.json,
nothing-palette.json und prism-palette.json.

Schreibt zwischen die Marken PALETTEN:START/PALETTEN:END in
keycloak/themes/itportal/login/resources/css/omarchy.css – gleiche Ableitung wie applyOmarchy() im Portal.
Aufruf nach jeder Änderung der Paletten:  python3 scripts/gen-login-omarchy-css.py   (CI prüft den Stand)
"""
import json
import pathlib
import sys

root = pathlib.Path(__file__).resolve().parent.parent
pal = json.loads((root / 'frontend/src/theme/omarchy-palettes.json').read_text(encoding='utf-8'))
css_path = root / 'keycloak/themes/itportal/login/resources/css/omarchy.css'


def mix(a: str, b: str, w: float) -> str:
    pa = [int(a[i:i + 2], 16) for i in (1, 3, 5)]
    pb = [int(b[i:i + 2], 16) for i in (1, 3, 5)]
    return '#' + ''.join(f'{round(x * w + y * (1 - w)):02x}' for x, y in zip(pa, pb))


blocks = []
for p in pal:
    for mode in ('dark', 'light'):
        c = p[mode]
        dark = mode == 'dark'
        cont = lambda col: mix(col, c['bg'], 0.24 if dark else 0.18)
        on_cont = lambda col: mix(col, '#ffffff', 0.6) if dark else mix(col, '#000000', 0.6)
        blocks.append(
            f"html[data-look='omarchy'][data-mode='{mode}'][data-palette='{p['id']}'] {{ /* {c['label']} */\n"
            f"  --md-primary: {c['primary']}; --md-on-primary: {c['onPrimary']}; --md-primary-container: {cont(c['primary'])}; --md-on-primary-container: {on_cont(c['primary'])};\n"
            f"  --md-secondary-container: {cont(c['secondary'])}; --md-on-secondary-container: {on_cont(c['secondary'])}; --md-tertiary-container: {cont(c['tertiary'])};\n"
            f"  --md-error: {c['error']}; --md-error-container: {cont(c['error'])}; --md-on-error-container: {on_cont(c['error'])};\n"
            f"  --md-success-container: {cont(c['success'])}; --md-on-success-container: {on_cont(c['success'])};\n"
            f"  --md-warning-container: {cont(c['warning'])}; --md-on-warning-container: {on_cont(c['warning'])};\n"
            f"  --md-surface: {c['bg']}; --md-on-surface: {c['fg']}; --md-on-surface-variant: {c['fgVariant']};\n"
            f"  --md-surface-container-low: {c['low']}; --md-surface-container: {c['container']}; --md-surface-container-high: {c['high']};\n"
            f"  --md-outline: {c['outline']}; --md-outline-variant: {c['outlineVariant']}; --omarchy-bar: {c['lowest']}; color-scheme: {mode};\n}}")
# Stil „Nothing“: feste Palette, hell/dunkel
nothing = json.loads((root / 'frontend/src/theme/nothing-palette.json').read_text(encoding='utf-8'))
for mode in ('dark', 'light'):
    c = nothing[mode]
    dark = mode == 'dark'
    cont = lambda col: mix(col, c['bg'], 0.24 if dark else 0.18)
    on_cont = lambda col: mix(col, '#ffffff', 0.6) if dark else mix(col, '#000000', 0.6)
    blocks.append(
        f"html[data-look='nothing'][data-mode='{mode}'] {{ /* {c['label']} */\n"
        f"  --md-primary: {c['primary']}; --md-on-primary: {c['onPrimary']}; --md-primary-container: {cont(c['primary'])}; --md-on-primary-container: {on_cont(c['primary'])};\n"
        f"  --md-secondary-container: {cont(c['secondary'])}; --md-on-secondary-container: {on_cont(c['secondary'])}; --md-tertiary-container: {cont(c['tertiary'])};\n"
        f"  --md-error: {c['error']}; --md-error-container: {cont(c['error'])}; --md-on-error-container: {on_cont(c['error'])};\n"
        f"  --md-success-container: {cont(c['success'])}; --md-on-success-container: {on_cont(c['success'])};\n"
        f"  --md-warning-container: {cont(c['warning'])}; --md-on-warning-container: {on_cont(c['warning'])};\n"
        f"  --md-surface: {c['bg']}; --md-on-surface: {c['fg']}; --md-on-surface-variant: {c['fgVariant']};\n"
        f"  --md-surface-container-low: {c['low']}; --md-surface-container: {c['container']}; --md-surface-container-high: {c['high']};\n"
        f"  --md-outline: {c['outline']}; --md-outline-variant: {c['outlineVariant']}; --nothing-accent: {c['tertiary']}; color-scheme: {mode};\n}}")

# Stil „Prism“ (Standard): feste Palette, hell/dunkel
prism = json.loads((root / 'frontend/src/theme/prism-palette.json').read_text(encoding='utf-8'))
for mode in ('dark', 'light'):
    c = prism[mode]
    dark = mode == 'dark'
    cont = lambda col: mix(col, c['bg'], 0.24 if dark else 0.18)
    on_cont = lambda col: mix(col, '#ffffff', 0.6) if dark else mix(col, '#000000', 0.6)
    blocks.append(
        f"html[data-look='prism'][data-mode='{mode}'] {{ /* {c['label']} */\n"
        f"  --md-primary: {c['primary']}; --md-on-primary: {c['onPrimary']}; --md-primary-container: {cont(c['primary'])}; --md-on-primary-container: {on_cont(c['primary'])};\n"
        f"  --md-secondary-container: {cont(c['secondary'])}; --md-on-secondary-container: {on_cont(c['secondary'])}; --md-tertiary-container: {cont(c['tertiary'])};\n"
        f"  --md-error: {c['error']}; --md-error-container: {cont(c['error'])}; --md-on-error-container: {on_cont(c['error'])};\n"
        f"  --md-success-container: {cont(c['success'])}; --md-on-success-container: {on_cont(c['success'])};\n"
        f"  --md-warning-container: {cont(c['warning'])}; --md-on-warning-container: {on_cont(c['warning'])};\n"
        f"  --md-surface: {c['bg']}; --md-on-surface: {c['fg']}; --md-on-surface-variant: {c['fgVariant']};\n"
        f"  --md-surface-container-low: {c['low']}; --md-surface-container: {c['container']}; --md-surface-container-high: {c['high']};\n"
        f"  --md-outline: {c['outline']}; --md-outline-variant: {c['outlineVariant']}; --prism-card: {c['lowest'] if not dark else c['container']}; color-scheme: {mode};\n}}")

gen = '/* PALETTEN:START – erzeugt von scripts/gen-login-omarchy-css.py, nicht von Hand ändern */\n' + '\n'.join(blocks) + '\n/* PALETTEN:END */'
css = css_path.read_text(encoding='utf-8')
a, b = css.index('/* PALETTEN:START'), css.index('/* PALETTEN:END */') + len('/* PALETTEN:END */')
new = css[:a] + gen + css[b:]
if '--check' in sys.argv:
    sys.exit(0 if new == css else 'omarchy.css der Anmeldeseite ist veraltet – scripts/gen-login-omarchy-css.py ausführen')
css_path.write_text(new, encoding='utf-8')
print(f'✓ {len(blocks)} Paletten in {css_path.relative_to(root)}')
