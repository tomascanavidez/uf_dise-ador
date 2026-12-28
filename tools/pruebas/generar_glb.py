#!/usr/bin/env python3
"""Genera modelos .glb de prueba (solo desarrollo).

  python3 generar_glb.py CARPETA

  maquina.glb        válido: cuerpo de 0,80 (x) × 1,60 (y) × 1,40 (z) m y una placa roja "frente" en la cara +Z
  maquina_cm.glb     válido pero en centímetros (80 × 160 × 140 "metros"): el diseñador lo achica
  externo.glb        inválido: el buffer está en un archivo aparte
  draco.glb          inválido: exige KHR_draco_mesh_compression
  no_glb.glb         inválido: no es un glb
  roto.glb           inválido: largo de cabecera distinto del archivo
"""
import json, struct, sys, os


def caja(w, h, d):
    """24 vértices (posición y normal) y 36 índices de una caja centrada."""
    x, y, z = w / 2, h / 2, d / 2
    caras = [
        ((0, 0, 1), [(-x, -y, z), (x, -y, z), (x, y, z), (-x, y, z)]),
        ((0, 0, -1), [(x, -y, -z), (-x, -y, -z), (-x, y, -z), (x, y, -z)]),
        ((1, 0, 0), [(x, -y, z), (x, -y, -z), (x, y, -z), (x, y, z)]),
        ((-1, 0, 0), [(-x, -y, -z), (-x, -y, z), (-x, y, z), (-x, y, -z)]),
        ((0, 1, 0), [(-x, y, z), (x, y, z), (x, y, -z), (-x, y, -z)]),
        ((0, -1, 0), [(-x, -y, -z), (x, -y, -z), (x, -y, z), (-x, -y, z)]),
    ]
    pos, nor, idx = [], [], []
    for n, vs in caras:
        b = len(pos)
        pos += vs
        nor += [n] * 4
        idx += [b, b + 1, b + 2, b, b + 2, b + 3]
    return pos, nor, idx


def glb(w, h, d, extra=None, json_extra=None):
    """Máquina = cuerpo gris (w × h × d) + placa roja "frente" pegada a la cara +Z."""
    g = {
        'asset': {'version': '2.0', 'generator': 'ufg pruebas'},
        'scene': 0, 'scenes': [{'nodes': [0, 1]}], 'nodes': [], 'meshes': [],
        'materials': [
            {'name': 'cuerpo', 'pbrMetallicRoughness': {'baseColorFactor': [0.25, 0.27, 0.3, 1], 'metallicFactor': 0.6, 'roughnessFactor': 0.4}},
            {'name': 'frente', 'pbrMetallicRoughness': {'baseColorFactor': [0.86, 0.1, 0.1, 1], 'metallicFactor': 0, 'roughnessFactor': 0.6}},
        ],
        'buffers': [], 'bufferViews': [], 'accessors': [],
    }
    datos = bytearray()
    def vista(b, target):
        while len(datos) % 4: datos.append(0)
        g['bufferViews'].append({'buffer': 0, 'byteOffset': len(datos), 'byteLength': len(b), 'target': target})
        datos.extend(b)
        return len(g['bufferViews']) - 1
    def malla(nombre, bw, bh, bd, material, traslado):
        pos, nor, idx = caja(bw, bh, bd)
        a = len(g['accessors'])
        g['accessors'] += [
            {'bufferView': vista(b''.join(struct.pack('<3f', *p) for p in pos), 34962), 'componentType': 5126, 'count': len(pos), 'type': 'VEC3',
             'min': [-bw / 2, -bh / 2, -bd / 2], 'max': [bw / 2, bh / 2, bd / 2]},
            {'bufferView': vista(b''.join(struct.pack('<3f', *n) for n in nor), 34962), 'componentType': 5126, 'count': len(nor), 'type': 'VEC3'},
            {'bufferView': vista(b''.join(struct.pack('<H', i) for i in idx), 34963), 'componentType': 5123, 'count': len(idx), 'type': 'SCALAR'},
        ]
        g['meshes'].append({'name': nombre, 'primitives': [{'attributes': {'POSITION': a, 'NORMAL': a + 1}, 'indices': a + 2, 'material': material}]})
        g['nodes'].append({'mesh': len(g['meshes']) - 1, 'name': nombre, 'translation': traslado})
    malla('cuerpo', w, h, d, 0, [0, 0, 0])
    e = d * 0.02
    malla('frente', w * 0.8, h * 0.6, e, 1, [0, 0, d / 2 + e / 2])
    while len(datos) % 4: datos.append(0)
    g['buffers'].append({'byteLength': len(datos)})
    if json_extra:
        json_extra(g)
    j = json.dumps(g).encode()
    j += b' ' * (-len(j) % 4)
    cuerpo = struct.pack('<II', len(j), 0x4E4F534A) + j
    if not (extra and extra.get('sin_bin')):
        cuerpo += struct.pack('<II', len(datos), 0x004E4942) + bytes(datos)
    largo = 12 + len(cuerpo) + (extra or {}).get('largo_mal', 0)
    return struct.pack('<III', 0x46546C67, 2, largo) + cuerpo


def main():
    d = sys.argv[1] if len(sys.argv) > 1 else '.'
    os.makedirs(d, exist_ok=True)
    def esc(n, b):
        with open(os.path.join(d, n), 'wb') as f:
            f.write(b)
    esc('maquina.glb', glb(0.8, 1.6, 1.4))
    esc('maquina_cm.glb', glb(80, 160, 140))
    esc('externo.glb', glb(0.8, 1.6, 1.4, {'sin_bin': True}, lambda g: g['buffers'][0].update(uri='maquina.bin')))
    esc('draco.glb', glb(0.8, 1.6, 1.4, None, lambda g: g.update(extensionsUsed=['KHR_draco_mesh_compression'], extensionsRequired=['KHR_draco_mesh_compression'])))
    esc('no_glb.glb', b'esto no es un modelo 3D\n' * 10)
    esc('roto.glb', glb(0.8, 1.6, 1.4, {'largo_mal': 100}))
    print('Modelos de prueba en', d)


if __name__ == '__main__':
    main()
