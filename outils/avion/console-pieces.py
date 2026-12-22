"""Ciel d'Azur : les petites pièces du tableau de commandes (leviers, molettes, caches, poignées),
modélisées par nous et photographiées au lancer de rayons, ombre comprise, sur fond transparent.

  <blender/env>/bin/python console-pieces.py sortie [echantillons] [filtre]

Unités : 1 unité Blender = 10 px de l'écran. Le tableau est le plan z = 0 ; l'œil est au-dessus et un peu en bas
(66° au-dessus du plan) : ce qui dépasse remonte dans l'image. Lumière : verrière en haut à gauche.
Chaque pose est rendue dans sa case ; console-planche.py détoure et range le tout.
"""
import sys, math, os, json
import bpy
from mathutils import Vector

SORTIE = sys.argv[1]
ECH = int(sys.argv[2]) if len(sys.argv) > 2 else 48
FILTRE = sys.argv[3] if len(sys.argv) > 3 else ''
X = 3                      # pixels rendus par px d'écran
EL = math.radians(66)
os.makedirs(SORTIE, exist_ok=True)

bpy.ops.wm.read_factory_settings(use_empty=True)
sc = bpy.context.scene
sc.render.engine = 'CYCLES'
sc.cycles.device = 'CPU'
sc.cycles.samples = ECH
sc.cycles.use_denoising = True
sc.cycles.max_bounces = 6
sc.render.film_transparent = True
sc.render.image_settings.file_format = 'PNG'
sc.render.image_settings.color_mode = 'RGBA'
sc.view_settings.view_transform = 'Standard'
sc.render.resolution_percentage = 100

# ---------- lumière ----------
monde = bpy.data.worlds.new('m'); sc.world = monde
monde.use_nodes = True
nt = monde.node_tree
fond = nt.nodes['Background']
tc = nt.nodes.new('ShaderNodeTexCoord'); sep = nt.nodes.new('ShaderNodeSeparateXYZ'); ramp = nt.nodes.new('ShaderNodeValToRGB')
nt.links.new(tc.outputs['Generated'], sep.inputs[0])
nt.links.new(sep.outputs['Y'], ramp.inputs[0])
nt.links.new(ramp.outputs[0], fond.inputs[0])
e = ramp.color_ramp.elements
e[0].position = 0.0; e[0].color = (0.012, 0.013, 0.016, 1)
e[1].position = 1.0; e[1].color = (0.9, 1.0, 1.15, 1)
m1 = ramp.color_ramp.elements.new(0.42); m1.color = (0.05, 0.055, 0.065, 1)
m2 = ramp.color_ramp.elements.new(0.62); m2.color = (0.55, 0.62, 0.74, 1)
fond.inputs[1].default_value = 0.6


def lampe(nom, loc, vers, taille, watts, couleur, haut=None):
    l = bpy.data.lights.new(nom, 'AREA'); l.energy = watts; l.color = couleur; l.shape = 'RECTANGLE'; l.size = taille; l.size_y = haut or taille
    o = bpy.data.objects.new(nom, l); sc.collection.objects.link(o)
    o.location = loc
    o.rotation_euler = (Vector(vers) - Vector(loc)).to_track_quat('-Z', 'Y').to_euler()
    return o


LUM = [lampe('verriere', (-11, 17, 30), (0, 0, 0), 11, 8600, (1.0, 0.955, 0.88), 7),
       lampe('ciel', (18, 16, 20), (0, 0, 0), 18, 2300, (0.72, 0.84, 1.0)),
       lampe('bas', (0, -26, 12), (0, 0, 0), 16, 520, (1.0, 0.92, 0.82))]


# ---------- matières ----------
def matiere(nom, base, metal=0.0, rug=0.4, vernis=0.0, grain=0.0, emis=None, alpha=None, echelle=9.0, usure=0.0):
    m = bpy.data.materials.new(nom); m.use_nodes = True
    n = m.node_tree.nodes; L = m.node_tree.links; b = n['Principled BSDF']
    b.inputs['Base Color'].default_value = (*base, 1)
    b.inputs['Metallic'].default_value = metal
    b.inputs['Roughness'].default_value = rug
    b.inputs['Coat Weight'].default_value = vernis
    b.inputs['Coat Roughness'].default_value = 0.12
    if emis:
        b.inputs['Emission Color'].default_value = (*emis, 1); b.inputs[1].default_value = 0; b.inputs[2].default_value = 0
    if alpha is not None:
        b.inputs['Transmission Weight'].default_value = 1 - alpha
    if grain:
        t = n.new('ShaderNodeTexNoise'); t.inputs['Scale'].default_value = echelle; t.inputs['Detail'].default_value = 5
        co = n.new('ShaderNodeTexCoord'); L.new(co.outputs['Object'], t.inputs['Vector'])
        bp = n.new('ShaderNodeBump'); bp.inputs['Strength'].default_value = grain; bp.inputs['Distance'].default_value = 0.03
        L.new(t.outputs['Fac'], bp.inputs['Height']); L.new(bp.outputs['Normal'], b.inputs['Normal'])
        r = n.new('ShaderNodeMapRange'); r.inputs['To Min'].default_value = max(0.05, rug - 0.13); r.inputs['To Max'].default_value = rug + 0.16
        L.new(t.outputs['Fac'], r.inputs['Value']); L.new(r.outputs[0], b.inputs['Roughness'])
    if usure:  # arêtes polies par les doigts
        g = n.new('ShaderNodeNewGeometry'); cr = n.new('ShaderNodeValToRGB'); mx = n.new('ShaderNodeMix'); mx.data_type = 'RGBA'
        cr.color_ramp.elements[0].position = 0.52; cr.color_ramp.elements[1].position = 0.60
        L.new(g.outputs['Pointiness'], cr.inputs[0]); L.new(cr.outputs[0], mx.inputs['Factor'])
        mx.inputs['A'].default_value = (*base, 1); mx.inputs['B'].default_value = tuple(min(1, c * (1 + usure) + 0.05 * usure) for c in base) + (1,)
        L.new(mx.outputs['Result'], b.inputs['Base Color'])
    return m


GRIS = matiere('gris', (0.135, 0.140, 0.148), rug=0.42, grain=0.35, usure=1.0)
GRISM = matiere('grismoyen', (0.27, 0.275, 0.28), rug=0.40, grain=0.3, usure=0.6)
GRISC = matiere('grisclair', (0.42, 0.43, 0.43), rug=0.40, grain=0.3, usure=0.4)
NOIR = matiere('noir', (0.014, 0.014, 0.016), rug=0.30, grain=0.15, usure=1.2)
NOIRM = matiere('noirmat', (0.012, 0.012, 0.013), rug=0.72, grain=0.3)
ALU = matiere('alu', (0.80, 0.80, 0.79), metal=1, rug=0.27, grain=0.12, echelle=14)
ACIER = matiere('acier', (0.62, 0.62, 0.63), metal=1, rug=0.20, grain=0.08)
ROUGE = matiere('rouge', (0.62, 0.018, 0.012), rug=0.30, vernis=0.5, grain=0.12, usure=0.35)
BLANC = matiere('blanc', (0.86, 0.86, 0.82), rug=0.5)
LUEUR = matiere('lueur', (0.55, 0.03, 0.02), rug=0.22, vernis=0.6, emis=(1.0, 0.075, 0.02))
_n = LUEUR.node_tree.nodes; _L = LUEUR.node_tree.links
_c = _n.new('ShaderNodeTexCoord'); _g = _n.new('ShaderNodeTexGradient'); _g.gradient_type = 'SPHERICAL'
_m = _n.new('ShaderNodeMapping'); _m.inputs['Scale'].default_value = (0.26, 0.5, 0.5)
_f = _n.new('ShaderNodeMath'); _f.operation = 'MULTIPLY_ADD'; _f.name = 'force'; _f.inputs[1].default_value = 0; _f.inputs[2].default_value = 0
_L.new(_c.outputs['Object'], _m.inputs['Vector']); _L.new(_m.outputs[0], _g.inputs[0]); _L.new(_g.outputs['Fac'], _f.inputs[0]); _L.new(_f.outputs[0], _n['Principled BSDF'].inputs['Emission Strength'])


# ---------- formes ----------
def objet(o, mat):
    o.data.materials.clear(); o.data.materials.append(mat); return o


def finir(o, mat, biseau=0.0, seg=3, angle=35):
    if biseau:
        m = o.modifiers.new('b', 'BEVEL'); m.width = biseau; m.segments = seg; m.limit_method = 'ANGLE'; m.angle_limit = math.radians(angle); m.harden_normals = False
    for p in o.data.polygons: p.use_smooth = True
    m2 = o.modifiers.new('w', 'WEIGHTED_NORMAL'); m2.keep_sharp = True
    return objet(o, mat)


def boite(x, y, z, l, h, e, mat, biseau=0.08, rot=(0, 0, 0), seg=3):
    bpy.ops.mesh.primitive_cube_add(size=1, location=(x, y, z), rotation=rot)
    o = bpy.context.object; o.scale = (l, h, e); bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    return finir(o, mat, biseau, seg)


def cyl(x, y, z, r, e, mat, biseau=0.06, cotes=64, rot=(0, 0, 0), r2=None):
    if r2 is None: bpy.ops.mesh.primitive_cylinder_add(vertices=cotes, radius=r, depth=e, location=(x, y, z), rotation=rot)
    else: bpy.ops.mesh.primitive_cone_add(vertices=cotes, radius1=r, radius2=r2, depth=e, location=(x, y, z), rotation=rot)
    return finir(bpy.context.object, mat, biseau)


def boule(x, y, z, r, mat, ech=(1, 1, 1)):
    bpy.ops.mesh.primitive_uv_sphere_add(segments=48, ring_count=24, radius=r, location=(x, y, z)); o = bpy.context.object; o.scale = ech
    for p in o.data.polygons: p.use_smooth = True
    return objet(o, mat)


def profil(pts, e, mat, biseau=0.06, z=0.0):
    """Contour (x, y) extrudé vers z."""
    n = len(pts)
    v = [(p[0], p[1], z) for p in pts] + [(p[0], p[1], z + e) for p in pts]
    f = [list(range(n))[::-1], list(range(n, 2 * n))] + [[i, (i + 1) % n, n + (i + 1) % n, n + i] for i in range(n)]
    me = bpy.data.meshes.new('p'); me.from_pydata(v, [], f); me.update()
    o = bpy.data.objects.new('p', me); sc.collection.objects.link(o)
    return finir(o, mat, biseau)


def groupe(objs, loc=(0, 0, 0), rot=(0, 0, 0)):
    p = bpy.data.objects.new('g', None); sc.collection.objects.link(p)
    for o in objs: o.parent = p
    p.location = loc; p.rotation_euler = rot
    return p


# ---------- prise de vue ----------
cam_d = bpy.data.cameras.new('c'); cam_d.type = 'ORTHO'; cam = bpy.data.objects.new('c', cam_d); sc.collection.objects.link(cam); sc.camera = cam
bpy.ops.mesh.primitive_plane_add(size=60); SOL = bpy.context.object; SOL.is_shadow_catcher = True
INVENTAIRE = {}
if os.path.exists(SORTIE + '/inventaire.json'): INVENTAIRE = json.load(open(SORTIE + '/inventaire.json'))


def vide():
    for o in list(sc.objects):
        if o.type in ('MESH', 'EMPTY') and o is not SOL: bpy.data.objects.remove(o, do_unlink=True)


def photo(nom, l, h, cx=0.0, cy=0.0, lueur=False):
    """Case de l × h px ; le point (0, 0, 0) du tableau tombe au point (cx, cy) de la case, mesuré depuis son centre (y vers le bas)."""
    sc.render.resolution_x = l * X; sc.render.resolution_y = h * X
    cam_d.sensor_fit = 'HORIZONTAL' if l >= h else 'VERTICAL'
    cam_d.ortho_scale = max(l, h) / 10
    a = Vector((0, -math.cos(EL), math.sin(EL)))
    droite = Vector((1, 0, 0)); haut = Vector((0, math.sin(EL), math.cos(EL)))
    c = droite * (-cx / 10) + haut * (cy / 10)
    cam.location = c + a * 60; cam_d.clip_end = 200
    cam.rotation_euler = (-a).to_track_quat('-Z', 'Y').to_euler()
    b = LUEUR.node_tree.nodes['force']
    if lueur:
        for o in LUM: o.hide_render = True
        fond.inputs[1].default_value = 0; b.inputs[1].default_value = 2.6; b.inputs[2].default_value = 0.55
        SOL.is_shadow_catcher = False; SOL.data.materials.clear(); SOL.data.materials.append(PLAQUE)
        sc.render.film_transparent = False
    sc.render.filepath = '%s/%s.png' % (SORTIE, nom)
    bpy.ops.render.render(write_still=True)
    if lueur:
        for o in LUM: o.hide_render = False
        fond.inputs[1].default_value = 0.6; b.inputs[1].default_value = 0; b.inputs[2].default_value = 0
        SOL.data.materials.clear(); SOL.is_shadow_catcher = True
        sc.render.film_transparent = True
    INVENTAIRE[nom] = {'l': l, 'h': h, 'ox': l / 2 + cx, 'oy': h / 2 + cy, 'lueur': lueur}
    json.dump(INVENTAIRE, open(SORTIE + '/inventaire.json', 'w'), indent=0)
    print('PIECE', nom, flush=True)


PLAQUE = matiere('plaque', (0.10, 0.105, 0.11), rug=0.5)


# ================= les pièces =================
def dentelee(r, dents, creux):
    p = []
    for i in range(dents * 4):
        a = 2 * math.pi * i / (dents * 4); k = r if i % 4 in (0, 1) else r - creux
        p.append((math.cos(a) * k, math.sin(a) * k))
    return p


def molette():
    """Grosse molette crantée : 6 poses pour un pas de denture (360/24 = 15°)."""
    for i in range(6):
        vide()
        o = [profil(dentelee(1.95, 24, 0.13), 1.25, GRIS, 0.05, 0.28), cyl(0, 0, 0.16, 2.25, 0.32, NOIR, 0.08),
             cyl(0, 0, 1.55, 1.66, 0.16, ALU, 0.07), cyl(0, 0, 1.60, 1.28, 0.14, GRIS, 0.05)]
        groupe(o, rot=(0, 0, math.radians(-15 * i / 6)))
        photo('molette%d' % i, 66, 64, 0, 1)


def selecteur():
    """Sélecteur à aile et trait blanc : 13 poses, de −90° à +90° (0 = vers le haut)."""
    for i in range(13):
        vide()
        a = -90 + 15 * i
        o = [cyl(0, 0, 0.18, 1.75, 0.36, GRIS, 0.10), cyl(0, 0, 0.42, 1.45, 0.2, GRIS, 0.08),
             profil([(-0.52, -1.62), (0.52, -1.62), (0.52, 1.15), (0.30, 1.72), (-0.30, 1.72), (-0.52, 1.15)], 1.15, GRIS, 0.11, 0.45),
             boite(0, 0.92, 1.605, 0.17, 1.35, 0.03, BLANC, 0.0)]
        groupe(o, rot=(0, 0, math.radians(-a)))
        photo('select%02d' % i, 52, 54, 0, 2)


def interrupteur():
    """Interrupteur à bascule : bas (0), milieu (1), haut (2)."""
    for i, a in enumerate((26, 0, -26)):
        vide()
        cyl(0, 0, 0.13, 1.02, 0.26, ACIER, 0.05, 6); cyl(0, 0, 0.34, 0.74, 0.3, ACIER, 0.08); cyl(0, 0, 0.5, 0.5, 0.04, NOIRM, 0)
        o = [cyl(0, 0, 0.75, 0.24, 1.5, ALU, 0.0, 32, r2=0.33), cyl(0, 0, 1.75, 0.33, 0.6, ALU, 0.0, 32, r2=0.45), boule(0, 0, 2.05, 0.45, ALU, (1, 1, 0.8))]
        groupe(o, (0, 0, 0.35), (math.radians(a), 0, 0))
        photo('inter%d' % i, 46, 62, 0, 5)


def robinet():
    """Levier de robinet carburant, à relever : bas = coupé (0), milieu (1), haut = marche (2)."""
    for i, a in enumerate((30, 0, -30)):
        vide()
        boite(0, 0, 0.12, 2.5, 3.5, 0.24, NOIR, 0.09); boite(0, 0, 0.245, 0.9, 2.7, 0.03, NOIRM, 0)
        o = [boite(0, 0, 0.95, 0.42, 0.42, 1.9, ALU, 0.06), boite(0, 0, 2.15, 2.0, 1.1, 1.05, GRISC, 0.24, seg=4), boite(0, 0, 2.69, 1.35, 0.2, 0.05, ROUGE, 0.02)]
        groupe(o, (0, 0, 0.1), (math.radians(a), 0, 0))
        photo('robinet%d' % i, 52, 78, 0, 5)


def levier():
    """Manette de poussée : 13 poses sur sa course (de −36° à +36°)."""
    for i in range(13):
        vide()
        a = -36 + 72 * i / 12          # + : poussé vers l'avant (haut de l'image)
        R = 7.4
        o = [boite(0, 0, R * 0.5 + 0.2, 0.5, 1.15, R + 0.2, ALU, 0.07),
             boite(0, 0, R + 0.35, 3.55, 2.15, 1.3, GRISM, 0.42, seg=5),
             boite(0, 0.0, R + 1.0, 2.3, 1.25, 0.06, NOIR, 0.03),
             cyl(-1.9, 0, R + 0.3, 0.42, 0.34, ACIER, 0.08, 32, (0, math.pi / 2, 0))]
        g = groupe(o, (0, 0, -5.6), (math.radians(-a), 0, 0))
        # le bras sous le tableau ne se voit pas : on le coupe
        bpy.ops.mesh.primitive_cube_add(size=30, location=(0, 0, -15.0)); k = bpy.context.object; k.hide_render = True
        m = o[0].modifiers.new('k', 'BOOLEAN'); m.operation = 'DIFFERENCE'; m.object = k; m.solver = 'EXACT'
        photo('levier%02d' % i, 72, 160, 0, 8)


def boule_gaz():
    """Tirette de gaz d'avion léger : gros bouton noir sur sa tige, 9 poses (tirée → enfoncée)."""
    for i in range(9):
        vide()
        d = 5.2 * (1 - i / 8)
        cyl(0, 0, 0.12, 1.25, 0.24, ACIER, 0.06, 6); cyl(0, 0, 0.32, 0.85, 0.3, ACIER, 0.07)
        cyl(0, 0, 0.4 + d / 2, 0.36, d + 0.5, ALU, 0, 32)
        cyl(0, 0, d + 0.95, 1.05, 0.6, NOIR, 0.2, r2=1.6); cyl(0, 0, d + 1.55, 1.75, 0.75, NOIR, 0.3)
        photo('tirette%d' % i, 68, 84, 0, 12)


def touche():
    """Touche lumineuse carrée : sortie (0), enfoncée (1). La face noire reçoit la légende."""
    for i in range(2):
        vide()
        for s in (-1, 1):
            boite(s * 2.31, 0, 0.14, 0.24, 4.50, 0.28, GRIS, 0.06); boite(0, s * 2.13, 0.135, 4.44, 0.24, 0.26, GRIS, 0.06)
        boite(0, 0, 0.02, 4.4, 4.05, 0.04, NOIRM, 0)
        boite(0, 0, (0.40 if i == 0 else 0.16), 4.16, 3.84, 0.5, NOIR, 0.13, seg=4)
        photo('touche%d' % i, 54, 52, 0, 1)


def poussoir():
    """Gros poussoir rond à bague métallique (démarreur) : sorti, enfoncé."""
    for i in range(2):
        vide()
        bpy.ops.mesh.primitive_torus_add(major_radius=2.0, minor_radius=0.24, location=(0, 0, 0.2), major_segments=72, minor_segments=20)
        t = bpy.context.object; [setattr(p, 'use_smooth', True) for p in t.data.polygons]; objet(t, ALU)
        cyl(0, 0, 0.05, 2.0, 0.1, NOIRM, 0)
        cyl(0, 0, 0.42 if i == 0 else 0.16, 1.68, 0.55, NOIR, 0.16)
        photo('poussoir%d' % i, 50, 50, 0, 1)


def cache():
    """Cache rouge à charnière : 4 poses, fermé → relevé. Il coiffe une touche carrée."""
    for i, a in enumerate((0, 42, 84, 112)):
        vide()
        for s in (-1, 1): boite(s * 1.55, 2.62, 0.3, 0.7, 0.5, 0.6, GRIS, 0.08)
        cyl(0, 2.62, 0.5, 0.17, 4.4, ACIER, 0, 24, (0, math.pi / 2, 0))
        o = [boite(0, -2.35, 1.05, 4.9, 4.75, 0.16, ROUGE, 0.07)]
        for s in (-1, 1): o.append(boite(s * 2.37, -2.35, 0.52, 0.16, 4.75, 1.1, ROUGE, 0.06))
        o.append(boite(0, -4.66, 0.62, 4.9, 0.16, 0.95, ROUGE, 0.06))
        o.append(boite(0, -4.95, 1.02, 1.9, 0.6, 0.18, ROUGE, 0.07))
        for k in (-1.2, 0, 1.2): o.append(boite(0, -2.4 + k, 1.15, 3.1, 0.22, 0.10, ROUGE, 0.05))
        o.append(cyl(0, -0.05, 0.5, 0.36, 3.0, ROUGE, 0.05, 32, (0, math.pi / 2, 0)))
        groupe(o, (0, 2.55, 0.05), (math.radians(-a), 0, 0))
        photo('cache%d' % i, 60, 98, 0, 20)


def poignee():
    """Poignée coupe-feu : rentrée (0) → tirée (3). Deux vues : éclairée par le jour, et sa seule lueur."""
    for i in range(4):
        for lum in (False, True):
            vide()
            d = 2.6 * i / 3
            boite(0, 0, 0.10, 6.4, 4.4, 0.2, NOIR, 0.08); boite(0, 0, 0.205, 5.4, 3.3, 0.02, NOIRM, 0)
            for s in (-1, 1): cyl(s * 1.7, 0, (d + 0.3) / 2, 0.3, d + 0.5, ACIER, 0, 32)
            boite(0, 0, d + 0.85, 5.7, 2.55, 1.15, LUEUR, 0.34, seg=5)
            for s in (-1, 1): boite(s * 2.25, 0, d + 0.9, 0.95, 3.25, 1.35, ROUGE, 0.36, seg=5)
            photo('poignee%d%s' % (i, 'l' if lum else ''), 78, 84, 0, 16, lum)


def vis():
    """Vis de fixation quart de tour."""
    for i, a in enumerate((20, 75, 130)):
        vide()
        cyl(0, 0, 0.05, 0.56, 0.1, ACIER, 0.03, 40)
        o = boite(0, 0, 0.10, 0.92, 0.15, 0.05, NOIRM, 0, (0, 0, math.radians(a)))
        photo('vis%d' % i, 16, 16)


def bague():
    """Lunette d'instrument rond, avec le reflet de sa vitre."""
    vide()
    bpy.ops.mesh.primitive_torus_add(major_radius=4.55, minor_radius=0.33, location=(0, 0, 0.12), major_segments=128, minor_segments=24)
    t = bpy.context.object; [setattr(p, 'use_smooth', True) for p in t.data.polygons]; objet(t, NOIR); t.scale = (1, 1 / math.sin(EL), 1.3)
    photo('bague', 108, 108)


def fente():
    """Fente de la manette, avec ses balais."""
    vide()
    boite(-0.62, 0, 0.09, 0.42, 11.2, 0.18, GRIS, 0.07); boite(0.62, 0, 0.09, 0.42, 11.2, 0.18, GRIS, 0.07)
    boite(0, 5.39, 0.085, 0.9, 0.42, 0.17, GRIS, 0.05); boite(0, -5.39, 0.085, 0.9, 0.42, 0.17, GRIS, 0.05)
    boite(0, 0, 0.01, 0.9, 10.8, 0.02, NOIRM, 0)
    photo('fente', 24, 116)


for f in (molette, selecteur, interrupteur, robinet, levier, boule_gaz, touche, poussoir, cache, poignee, vis, bague, fente):
    if not FILTRE or f.__name__ in FILTRE.split(','): f()
print('FINI', flush=True)
