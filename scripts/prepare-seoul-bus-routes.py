"""Build src/data/seoul-bus-routes.json from the official OA-1095 routes-per-stop XLSX (no third-party Excel dependency)."""
from pathlib import Path
from zipfile import ZipFile
from xml.etree import ElementTree as ET
from collections import Counter
import json

ns = {'s': 'http://schemas.openxmlformats.org/spreadsheetml/2006/main'}
provenance = json.loads(Path('data/transit/seoul-bus-routes-provenance.json').read_text(encoding='utf-8'))
source = next(p for p in provenance if p['infId'] == 'OA-1095')
with ZipFile('data/transit/seoul-route-stops.xlsx') as archive:
    shared = [''.join(node.itertext()) for node in ET.fromstring(archive.read('xl/sharedStrings.xml')).findall('s:si', ns)]
    rows = ET.fromstring(archive.read('xl/worksheets/sheet1.xml')).findall('s:sheetData/s:row', ns)
    header = None
    names, index, stops, excluded = [], {}, {}, Counter()
    for row in rows:
        cells = {}
        for cell in row.findall('s:c', ns):
            value = cell.find('s:v', ns)
            text = value.text if value is not None else ''
            if cell.get('t') == 's':
                text = shared[int(text)]
            elif cell.get('t') == 'inlineStr':
                text = ''.join(cell.find('s:is', ns).itertext())
            cells[''.join(c for c in cell.get('r', '') if c.isalpha())] = (text or '').strip()
        if header is None:
            header = cells
            assert header.get('B') == '노선명' and header.get('E') == 'ARS_ID', 'unexpected official column layout'
            continue
        name, ars = cells.get('B', ''), cells.get('E', '')
        if ars.endswith('.0'):
            ars = ars[:-2]
        if not name or not ars.isdigit() or ars == '0' or len(ars) > 5:
            excluded['no_ars_or_route'] += 1  # e.g. virtual/turn points without a passenger stop number
            continue
        ars = ars.zfill(5)
        if name not in index:
            index[name] = len(names)
            names.append(name)
        stops.setdefault(ars, set()).add(index[name])

out = {
    'source': {k: source[k] for k in ('infId', 'sourceUrl', 'provider', 'fileName', 'asOf', 'sha256', 'license')},
    'rawRows': len(rows) - 1,
    'excluded': dict(excluded),
    'routes': names,
    'stops': {ars: sorted(ids) for ars, ids in sorted(stops.items())},
}
Path('src/data/seoul-bus-routes.json').write_text(json.dumps(out, ensure_ascii=False, separators=(',', ':')), encoding='utf-8')
print(json.dumps({'routes': len(names), 'stops': len(stops), 'excluded': dict(excluded), 'asOf': source['asOf']}))
