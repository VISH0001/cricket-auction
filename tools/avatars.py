# Original illustrated cricketer portraits (no real people), 200x200 SVG, flat style with soft studio light.
import os
OUT = '/home/claude/cricket-auction/img/players/'
def shade(hexc, f):
    h = hexc.lstrip('#'); r, g, b = int(h[0:2], 16), int(h[2:4], 16), int(h[4:6], 16)
    if f < 1: r, g, b = int(r * f), int(g * f), int(b * f)
    else: r, g, b = int(r + (255 - r) * (f - 1)), int(g + (255 - g) * (f - 1)), int(b + (255 - b) * (f - 1))
    return '#%02x%02x%02x' % (r, g, b)

def avatar(i, skin, hair, jersey, style, extra=(), bg=('#e6ecf5', '#b8c6da'), trim='#ffffff'):
    sd = shade(skin, .84); sl = shade(skin, 1.08); hd = shade(hair, 1.25)
    jd = shade(jersey, .78); jl = shade(jersey, 1.12)
    p = [f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="24 16 152 152">',
         f'<defs><radialGradient id="bg{i}" cx="50%" cy="38%" r="70%"><stop offset="0" stop-color="{bg[0]}"/><stop offset="1" stop-color="{bg[1]}"/></radialGradient>',
         f'<linearGradient id="jr{i}" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="{jl}"/><stop offset=".55" stop-color="{jersey}"/><stop offset="1" stop-color="{jd}"/></linearGradient>',
         f'<clipPath id="hc{i}"><ellipse cx="100" cy="92" rx="33" ry="39"/></clipPath></defs>',
         f'<rect width="200" height="200" fill="url(#bg{i})"/>']
    # shoulders and jersey
    p.append(f'<path d="M18 200 C22 168 48 150 78 144 L122 144 C152 150 178 168 182 200 Z" fill="url(#jr{i})"/>')
    p.append(f'<path d="M30 168 C44 156 60 150 74 147 L70 156 C56 160 44 166 34 176 Z M170 168 C156 156 140 150 126 147 L130 156 C144 160 156 166 166 176 Z" fill="{trim}" opacity=".85"/>')
    # neck and collar
    p.append(f'<path d="M86 122 L114 122 L116 150 L84 150 Z" fill="{sd}"/>')
    p.append(f'<path d="M78 144 L100 170 L122 144 L114 142 L100 158 L86 142 Z" fill="{trim}"/>')
    p.append(f'<path d="M86 142 L100 158 L114 142 L111 150 L100 162 L89 150 Z" fill="{jd}" opacity=".5"/>')
    # back hair (long styles)
    if style in ('long',):
        p.append(f'<path d="M64 84 C60 120 70 138 84 140 L116 140 C130 138 140 120 136 84 Z" fill="{hair}"/>')
    # ears
    p.append(f'<ellipse cx="66" cy="96" rx="7" ry="10" fill="{sd}"/><ellipse cx="134" cy="96" rx="7" ry="10" fill="{sd}"/>')
    # head with soft side shadow
    p.append(f'<ellipse cx="100" cy="92" rx="33" ry="39" fill="{skin}"/>')
    p.append(f'<g clip-path="url(#hc{i})"><ellipse cx="128" cy="98" rx="22" ry="44" fill="{sd}" opacity=".45"/><ellipse cx="84" cy="70" rx="16" ry="10" fill="{sl}" opacity=".5"/></g>')
    # beard / stubble under features
    if 'beard' in extra:
        p.append(f'<path d="M68 96 C68 124 84 134 100 134 C116 134 132 124 132 96 C128 112 118 118 100 118 C82 118 72 112 68 96 Z" fill="{hair}"/>')
    if 'stubble' in extra:
        p.append(f'<path d="M70 100 C72 124 86 132 100 132 C114 132 128 124 130 100 C124 114 114 120 100 120 C86 120 76 114 70 100 Z" fill="{hair}" opacity=".28"/>')
    # eyes, brows, nose, mouth
    p.append(f'<g fill="#1b1410"><ellipse cx="87" cy="92" rx="3.6" ry="4.2"/><ellipse cx="113" cy="92" rx="3.6" ry="4.2"/></g>')
    p.append('<g fill="#fff" opacity=".85"><circle cx="88.2" cy="90.6" r="1.1"/><circle cx="114.2" cy="90.6" r="1.1"/></g>')
    bw = 2.6 if 'thickbrow' in extra else 2.1
    p.append(f'<g fill="none" stroke="{hair}" stroke-width="{bw*1.6}" stroke-linecap="round"><path d="M80 82 Q87 78 94 81"/><path d="M106 81 Q113 78 120 82"/></g>')
    p.append(f'<path d="M100 96 Q97 106 99 108 Q101 109 103 107" fill="none" stroke="{shade(skin,.66)}" stroke-width="2.2" stroke-linecap="round"/>')
    if 'mustache' in extra or 'beard' in extra:
        p.append(f'<path d="M86 114 Q93 108 100 111 Q107 108 114 114 Q107 113 100 115 Q93 113 86 114 Z" fill="{hair}"/>')
    smile = 'M90 117 Q100 124 110 117' if 'grin' not in extra else 'M88 115 Q100 128 112 115 Z'
    if 'grin' in extra:
        p.append(f'<path d="{smile}" fill="#fff" stroke="{shade(skin,.5)}" stroke-width="1.6" stroke-linejoin="round"/>')
    else:
        p.append(f'<path d="{smile}" fill="none" stroke="{shade(skin,.5)}" stroke-width="2.4" stroke-linecap="round"/>')
    # hair / headwear on top
    if style == 'crop':
        p.append(f'<path d="M66 88 C62 56 82 46 100 46 C122 46 140 58 134 88 C130 72 122 66 100 66 C80 66 70 72 66 88 Z" fill="{hair}"/>')
    elif style == 'side':
        p.append(f'<path d="M65 90 C58 54 84 42 104 44 C128 46 142 62 135 90 C132 76 126 70 118 66 C108 70 88 70 76 64 C70 70 67 78 65 90 Z" fill="{hair}"/><path d="M84 52 C96 48 116 50 126 58" fill="none" stroke="{hd}" stroke-width="2" opacity=".6"/>')
    elif style == 'curly':
        circles = [(72,74,10),(78,60,11),(90,51,12),(104,48,12),(118,53,11),(128,64,10),(132,78,9),(68,86,8),(84,62,9),(100,58,10),(116,63,9)]
        p.append('<g fill="%s">' % hair + ''.join(f'<circle cx="{x}" cy="{y}" r="{r}"/>' for x, y, r in circles) + '</g>')
    elif style == 'buzz':
        p.append(f'<path d="M67 86 C64 58 82 50 100 50 C120 50 137 58 133 86 C128 70 118 64 100 64 C82 64 72 70 67 86 Z" fill="{hair}" opacity=".85"/>')
    elif style == 'long':
        p.append(f'<path d="M64 92 C58 54 84 42 102 44 C126 46 142 60 136 92 C130 74 120 66 100 64 C82 66 70 74 64 92 Z" fill="{hair}"/>')
    elif style == 'cap':
        cap, capd = extra_color(extra, '#163d8f')
        p.append(f'<path d="M66 86 C64 70 66 64 70 62 L130 62 C134 64 136 70 134 86 Z" fill="{hair}"/>')
        p.append(f'<path d="M64 78 C62 50 82 40 100 40 C120 40 138 50 136 78 Z" fill="{cap}"/>')
        p.append(f'<path d="M60 76 C80 70 120 70 140 76 C152 80 156 86 150 88 C130 82 70 82 52 88 C48 84 52 79 60 76 Z" fill="{capd}"/>')
        p.append(f'<circle cx="100" cy="41" r="3" fill="{capd}"/><path d="M100 41 L100 76" stroke="{capd}" stroke-width="1.4" opacity=".6"/>')
    elif style == 'patka':
        cap, capd = extra_color(extra, '#e0312f')
        p.append(f'<path d="M64 84 C60 52 82 38 100 38 C118 38 140 52 136 84 C126 70 114 66 100 66 C86 66 74 70 64 84 Z" fill="{cap}"/>')
        p.append(f'<path d="M100 38 C110 38 120 44 126 52 C114 48 102 50 92 58 C96 48 98 42 100 38 Z" fill="{capd}" opacity=".7"/><circle cx="100" cy="36" r="8" fill="{cap}"/><circle cx="100" cy="36" r="8" fill="{capd}" opacity=".25"/>')
    elif style == 'helmet':
        cap, capd = extra_color(extra, '#1f2a44')
        p.append(f'<path d="M58 96 C54 50 80 34 100 34 C122 34 146 50 142 96 L130 96 C130 74 120 66 100 66 C80 66 70 74 70 96 Z" fill="{cap}"/>')
        p.append(f'<path d="M58 70 C70 62 130 62 142 70 L146 80 C128 72 72 72 54 80 Z" fill="{capd}"/>')
        p.append(f'<circle cx="100" cy="50" r="5" fill="#e9b949"/>')
        grill = '#c7ccd6'
        p.append(f'<g fill="none" stroke="{grill}" stroke-width="3.2" stroke-linecap="round"><path d="M64 98 C70 128 88 140 100 140 C112 140 130 128 136 98"/><path d="M66 112 L134 112"/><path d="M72 126 L128 126"/><path d="M100 100 L100 140"/><path d="M84 100 L82 136"/><path d="M116 100 L118 136"/></g>')
    p.append('</svg>')
    return ''.join(p)

def extra_color(extra, default):
    for e in extra:
        if isinstance(e, str) and e.startswith('#'): return e, shade(e, .72)
    return default, shade(default, .72)

PLAYERS = [
  # file, skin, hair, jersey, style, extras, backdrop
  ('p01', '#c68642', '#1b1410', '#8b5cf6', 'cap', ('#8b5cf6', 'stubble'), ('#ece7fb', '#c3b6ea')),     # Aarav Kulkarni
  ('p02', '#e0ac69', '#2a1d14', '#19a7a1', 'side', ('stubble', 'grin'), ('#e3f4f3', '#b2d9d6')),         # Ishaan Rao
  ('p03', '#8d5524', '#111111', '#ef6c35', 'curly', ('grin',), ('#fbeae2', '#e8b9a2')),                   # Kabir Menon
  ('p04', '#d29a6c', '#1b1410', '#e9b949', 'patka', ('#1f4fb8', 'beard'), ('#fbf3dc', '#e8d08f')),       # Dev Bhatia
  ('p05', '#c68642', '#1b1410', '#e9b949', 'helmet', ('#1f2a44',), ('#e6ecf5', '#b8c6da')),               # Rohan Iyer
  ('p06', '#e0ac69', '#2a1d14', '#e9b949', 'side', ('beard', 'thickbrow'), ('#f6f0e2', '#dccba4')),      # Manav Shah
  ('p07', '#a86a42', '#111111', '#19a7a1', 'buzz', ('mustache', 'grin'), ('#e3f4f3', '#a9d5d1')),        # Neel Joshi
  ('p08', '#f1c27d', '#3b2a1e', '#ef6c35', 'cap', ('#ef6c35',), ('#fdf0e8', '#f0c3a8')),                  # Yash Pillai
  ('p09', '#7a4b2a', '#111111', '#ef6c35', 'crop', ('beard',), ('#f4e6de', '#d9b39c')),                  # Arjun Das
  ('p10', '#d29a6c', '#1b1410', '#8b5cf6', 'helmet', ('#5b2bb5',), ('#ece7fb', '#bfb1e8')),               # Sahil Gupta
  ('p11', '#a86a42', '#1b1410', '#2b6cb0', 'crop', ('mustache',), ('#e4edf8', '#b3c8e3')),                # Pranav Nair
  ('p12', '#e0ac69', '#111111', '#2f855a', 'curly', ('stubble',), ('#e5f3ea', '#b2d6bf')),                # Vihaan Sethi
  ('p13', '#f1c27d', '#2a1d14', '#c53030', 'long', ('grin',), ('#fbe8e8', '#e8b3b3')),                    # Ananya Kapoor
  ('p14', '#c68642', '#111111', '#2b6cb0', 'buzz', ('beard', 'thickbrow'), ('#e4edf8', '#aac0de')),      # Rehan Qureshi
  ('p15', '#8d5524', '#111111', '#2f855a', 'cap', ('#2f855a', 'grin'), ('#e5f3ea', '#a9d1b6')),          # Tanmay Bose
  ('p16', '#e0ac69', '#1b1410', '#c53030', 'patka', ('#f2a900', 'stubble'), ('#fbe8e8', '#e6b0b0')),     # Omkar Patil
]
for f, skin, hair, jersey, style, extra, bg in PLAYERS:
    open(OUT + f + '.svg', 'w').write(avatar(f, skin, hair, jersey, style, extra, bg))
print(len(PLAYERS), 'portraits')
